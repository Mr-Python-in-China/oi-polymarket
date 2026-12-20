import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import submitOrder from "../../app/market/server/submitOrder";
import { PrismaClient } from "../../prisma/generated/client";
import { submitOrder as query } from "../../prisma/generated/sql";

const context = vi.hoisted(() => ({
  actor: undefined as { id: bigint } | undefined,
}));
vi.mock("~/auth/server/getUser", () => ({
  getUser: async () => context.actor,
}));
vi.mock("~/db", () => ({
  get default() {
    return prisma;
  },
}));

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString === process.env.DATABASE_URL)
  throw new Error("A dedicated TEST_DATABASE_URL is required");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});
let actorId: bigint;
let sellerId: bigint;
const marketIds: bigint[] = [];

beforeAll(async () => {
  const user = await prisma.user.create({
    data: {
      username: `orders-${randomUUID()}`,
      avatar: "test",
      codeforcesSub: randomUUID()
        .replaceAll("-", "")
        .split("")
        .map((digit) => parseInt(digit, 16).toString(2).padStart(4, "0"))
        .join("")
        .padEnd(256, "0"),
      money: BigInt(1e7),
    },
  });
  actorId = user.id;
  const seller = await prisma.user.create({
    data: {
      username: "maker-" + randomUUID(),
      avatar: "test",
      codeforcesSub: user.codeforcesSub.slice(0, -1) + "1",
      money: 10000000n,
    },
  });
  sellerId = seller.id;
  context.actor = user;
});

afterAll(async () => {
  if (actorId !== undefined) {
    await prisma.trade.deleteMany({
      where: { takerOrder: { marketId: { in: marketIds } } },
    });
    await prisma.order.deleteMany({ where: { marketId: { in: marketIds } } });
    await prisma.market.updateMany({
      where: { id: { in: marketIds } },
      data: { settledAt: null, winnerId: null },
    });
    await prisma.choice.deleteMany({ where: { marketId: { in: marketIds } } });
    await prisma.market.deleteMany({ where: { id: { in: marketIds } } });
    await prisma.user.deleteMany({
      where: { id: { in: [actorId, sellerId] } },
    });
  }
  await prisma.$disconnect();
});

async function fixture() {
  const market = await prisma.market.create({
    data: {
      title: "Matching fixture",
      description: "test",
      createById: actorId,
      lockAt: new Date(Date.now() + 3600000),
      choices: { create: [{ title: "Yes" }, { title: "No" }] },
    },
    include: { choices: { orderBy: { id: "asc" } } },
  });
  marketIds.push(market.id);
  const choiceId = market.choices[0]!.id;
  await prisma.$executeRaw`SELECT exchange_set(${sellerId},${market.id},${100n},${randomUUID()})`;
  const order = async (
    side: "BUY" | "SELL",
    price: number,
    quantity: bigint,
    key = randomUUID(),
  ) => {
    const [result] = await prisma.$queryRawTyped(
      query(
        side === "SELL" ? sellerId : actorId,
        market.id,
        choiceId,
        side,
        price,
        quantity,
        key,
      ),
    );
    return result!;
  };
  return { market, choiceId, order };
}

describe("SQL order matching", () => {
  it("loops in price/time priority, keeps a remainder, and resumes on a new order", async () => {
    const { order } = await fixture();
    const expensive = await order("SELL", 600, 2n);
    const first = await order("SELL", 400, 3n);
    const second = await order("SELL", 400, 4n);
    const buy = await order("BUY", 500, 10n);
    expect(buy).toMatchObject({
      status: "PARTIALLY_FILLED",
      remainingQuantity: 3n,
    });
    const trades = await prisma.trade.findMany({
      where: { takerOrderId: buy.id! },
      orderBy: { id: "asc" },
    });
    expect(
      trades.map((trade) => [trade.makerOrderId, trade.price, trade.quantity]),
    ).toEqual([
      [first.id, 400, 3n],
      [second.id, 400, 4n],
    ]);
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: expensive.id! } }),
    ).toMatchObject({ status: "OPEN" });
    await order("SELL", 450, 3n);
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: buy.id! } }),
    ).toMatchObject({ status: "FILLED", remainingQuantity: 0n });
  });

  it("prioritizes the highest bid for a sell", async () => {
    const { order } = await fixture();
    await order("BUY", 400, 2n);
    const best = await order("BUY", 600, 2n);
    const sell = await order("SELL", 300, 1n);
    expect(
      await prisma.trade.findFirstOrThrow({
        where: { takerOrderId: sell.id! },
      }),
    ).toMatchObject({ makerOrderId: best.id, price: 600, quantity: 1n });
  });

  it("serializes concurrent submissions without overselling and makes retries idempotent", async () => {
    const { order, choiceId } = await fixture();
    await order("SELL", 300, 10n);
    await Promise.all(Array.from({ length: 12 }, () => order("BUY", 400, 1n)));
    const trades = await prisma.trade.findMany({
      where: { takerOrder: { choiceId } },
    });
    expect(trades.reduce((total, trade) => total + trade.quantity, 0n)).toBe(
      10n,
    );
    expect(
      await prisma.order.count({ where: { choiceId, status: "OPEN" } }),
    ).toBe(2);
    const key = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 6 }, () => order("BUY", 200, 1n, key)),
    );
    expect(new Set(results.map((result) => result.id)).size).toBe(1);
    await expect(order("BUY", 201, 1n, key)).rejects.toThrow(
      "different parameters",
    );
  });

  it("rejects closed markets and invalid ownership, but allows an idempotent retry after close", async () => {
    const { market, choiceId, order } = await fixture();
    const key = randomUUID();
    const original = await order("BUY", 300, 1n, key);
    const other = await fixture();
    await expect(
      prisma.$queryRawTyped(
        query(actorId, other.market.id, choiceId, "BUY", 300, 1n, randomUUID()),
      ),
    ).rejects.toThrow("does not belong");
    await prisma.market.update({
      where: { id: market.id },
      data: { lockAt: new Date(0) },
    });
    await expect(order("BUY", 300, 1n)).rejects.toThrow("closed");
    expect((await order("BUY", 300, 1n, key)).id).toBe(original.id);
  });

  it("validates SQL parameters and service authentication", async () => {
    const { market, choiceId } = await fixture();
    await expect(
      prisma.$queryRawTyped(
        query(actorId, market.id, choiceId, "BUY", 1001, 1n, randomUUID()),
      ),
    ).rejects.toThrow("Invalid order");
    await expect(
      submitOrder({
        marketId: market.id,
        choiceId,
        side: "BUY",
        price: 500,
        quantity: 1n,
        idempotencyKey: randomUUID(),
      }),
    ).resolves.toMatchObject({ status: "OPEN" });
    context.actor = undefined;
    await expect(submitOrder({})).rejects.toThrow("Permission denied");
    context.actor = { id: actorId };
  });
});
describe("funded orders", () => {
  const money = async (id: bigint) =>
    (await prisma.user.findUniqueOrThrow({ where: { id } })).money;
  const count = async (userId: bigint, choiceId: bigint) =>
    (
      await prisma.position.findUnique({
        where: { userId_choiceId: { userId, choiceId } },
      })
    )?.quantity ?? 0n;
  it("reserves cash and shares, refunds improvement, cancels just the remainder once", async () => {
    const { order, choiceId } = await fixture();
    const cash = await money(actorId),
      before = await money(sellerId);
    const sell = await order("SELL", 600, 5n);
    expect(await count(sellerId, choiceId)).toBe(95n);
    await order("BUY", 650, 3n);
    expect(await money(actorId)).toBe(cash - 1800n);
    expect(await money(sellerId)).toBe(before + 1800n);
    expect(await count(actorId, choiceId)).toBe(3n);
    await expect(
      prisma.$executeRaw`SELECT cancel_order(${actorId},${sell.id})`,
    ).rejects.toThrow("Permission denied");
    for (let i = 0; i < 2; i++)
      await prisma.$executeRaw`SELECT cancel_order(${sellerId},${sell.id})`;
    expect(await count(sellerId, choiceId)).toBe(97n);
    const bid = await order("BUY", 680, 2n);
    expect(await money(actorId)).toBe(cash - 3160n);
    await prisma.$executeRaw`SELECT cancel_order(${actorId},${bid.id})`;
    expect(await money(actorId)).toBe(cash - 1800n);
    expect(await count(actorId, choiceId)).toBe(3n);
  });
  it("rejects overspending and naked selling but allows funded self fills", async () => {
    const { order, market, choiceId } = await fixture();
    await expect(order("BUY", 1000, 1000000n)).rejects.toThrow(
      "Insufficient balance",
    );
    await expect(order("SELL", 100, 101n)).rejects.toThrow(
      "Insufficient holdings",
    );
    const before = await money(sellerId);
    const sell = await order("SELL", 400, 3n);
    const key = randomUUID();
    const [same] = await prisma.$queryRawTyped(
      query(sellerId, market.id, choiceId, "BUY", 450, 2n, key),
    );
    expect(same?.status).toBe("FILLED");
    expect(await money(sellerId)).toBe(before);
    expect(await count(sellerId, choiceId)).toBe(99n);
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: sell.id! } }),
    ).toMatchObject({ status: "PARTIALLY_FILLED", remainingQuantity: 1n });
    await prisma.$queryRawTyped(
      query(sellerId, market.id, choiceId, "BUY", 450, 2n, key),
    );
    expect(
      await prisma.trade.count({ where: { makerOrderId: sell.id! } }),
    ).toBe(1);
    await prisma.$executeRaw`SELECT cancel_order(${sellerId},${sell.id})`;
    expect(await count(sellerId, choiceId)).toBe(100n);
    expect(await money(sellerId)).toBe(before);
  });
  it("conserves complete sets, including retried merges", async () => {
    const { market, choiceId } = await fixture();
    const key = randomUUID();
    const before = await money(sellerId);
    for (let i = 0; i < 2; i++)
      await prisma.$executeRaw`SELECT exchange_set(${sellerId},${market.id},${-80n},${key})`;
    expect(await money(sellerId)).toBe(before + 80000n);
    expect(await count(sellerId, choiceId)).toBe(20n);
    await expect(
      prisma.$executeRaw`SELECT exchange_set(${sellerId},${market.id},${-21n},${randomUUID()})`,
    ).rejects.toThrow("Insufficient holdings");
  });
  it("self sells follow price and time priority alongside other users", async () => {
    const { order, market, choiceId } = await fixture();
    const before = await money(sellerId);
    const cash = await money(actorId);
    const ownKey = randomUUID();
    const [own] = await prisma.$queryRawTyped(
      query(sellerId, market.id, choiceId, "BUY", 500, 2n, ownKey),
    );
    const better = await order("BUY", 600, 1n);
    const later = await order("BUY", 500, 1n);
    const sale = await order("SELL", 400, 3n);
    expect(sale.status).toBe("FILLED");
    expect(await money(sellerId)).toBe(before + 600n);
    expect(await count(sellerId, choiceId)).toBe(99n);
    expect(await money(actorId)).toBe(cash - 1100n);
    expect(await count(actorId, choiceId)).toBe(1n);
    expect(
      await prisma.order.findUniqueOrThrow({ where: { id: later.id! } }),
    ).toMatchObject({ status: "OPEN", remainingQuantity: 1n });
    expect(
      await prisma.trade.findMany({
        where: { takerOrderId: sale.id! },
        orderBy: { id: "asc" },
        select: { makerOrderId: true, quantity: true, price: true },
      }),
    ).toEqual([
      { makerOrderId: better.id, quantity: 1n, price: 600 },
      { makerOrderId: own!.id, quantity: 2n, price: 500 },
    ]);
  });
  it("settles before close, authorizes the administrator and pays winners once", async () => {
    const { order, market, choiceId } = await fixture();
    const before = await money(actorId);
    const resolve = () =>
      prisma.$executeRaw`SELECT settle_market(${actorId},${market.id},${choiceId})`;
    await order("SELL", 200, 4n);
    await order("BUY", 220, 3n);
    const pendingKey = randomUUID();
    const pending = await order("BUY", 100, 5n, pendingKey);
    await expect(resolve()).rejects.toThrow("Permission denied");
    await prisma.user.update({
      where: { id: actorId },
      data: { role: "ADMIN" },
    });
    await Promise.all([resolve(), resolve()]);
    expect(await money(actorId)).toBe(before - 600n + 3000n);
    expect(await count(actorId, choiceId)).toBe(0n);
    expect(
      await prisma.order.count({
        where: { marketId: market.id, status: "CANCELLED" },
      }),
    ).toBe(2);
    expect((await order("BUY", 100, 5n, pendingKey)).id).toBe(pending.id);
    await expect(order("BUY", 100, 1n)).rejects.toThrow("Event is closed");
    await expect(
      prisma.$executeRaw`SELECT exchange_set(${actorId},${market.id},${1n},${randomUUID()})`,
    ).rejects.toThrow("Event is closed");
    expect(
      (await prisma.market.findUniqueOrThrow({ where: { id: market.id } }))
        .lockAt,
    ).toEqual(market.lockAt);
  });
});
