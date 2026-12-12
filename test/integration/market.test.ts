import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { test, afterAll, expect, vi } from "vitest";

import listEvents from "../../app/functions/listEvents";
import { marketAction } from "../../app/functions/market";
import { PrismaClient } from "../../prisma/generated/client";
const auth = vi.hoisted(() => ({
  actor: undefined as undefined | { id: bigint; role: string },
}));
vi.mock("~/utils/getUser", () => ({ getUser: async () => auth.actor }));
vi.mock("~/db", () => ({
  get default() {
    return db;
  },
}));
vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL)
  throw Error("Dedicated test database required");
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ids: bigint[] = [];
const make = async (role: "USER" | "ADMIN") => {
  const u = await db.user.create({
    data: {
      username: randomUUID(),
      avatar: "test",
      codeforcesSub: [...randomUUID().replaceAll("-", "")]
        .map((s) => parseInt(s, 16).toString(2).padStart(4, "0"))
        .join("")
        .padEnd(256, "0"),
      role,
      money: 20000000n,
      initialMoney: 20000000n,
    },
  });
  ids.push(u.id);
  return u;
};
afterAll(async () => {
  const events = await db.event.findMany({
    where: { createById: { in: ids } },
    select: { id: true },
  });
  const where = { eventId: { in: events.map((e) => e.id) } };
  await db.trade.deleteMany({ where: { makerOrder: where } });
  await db.order.deleteMany({ where });
  await db.event.updateMany({
    where: { createById: { in: ids } },
    data: { winnerId: null, settledAt: null },
  });
  await db.choice.deleteMany({ where });
  await db.event.deleteMany({ where: { createById: { in: ids } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});
test("market transport uses real PostgreSQL for quotes, wallet, access and settlement", async () => {
  const admin = await make("ADMIN"),
    member = await make("USER");
  const spec = {
    kind: "create",
    title: "Rank test",
    description: "Results",
    category: "NOI",
    choices: ["Yes", "No"],
    deadline: Date.now() + 60000,
    key: randomUUID(),
  };
  expect((await marketAction(spec)).error).toBeTruthy();
  auth.actor = member;
  expect((await marketAction(spec)).error).toBeTruthy();
  auth.actor = admin;
  const { created: event, book } = await marketAction(spec);
  expect(event).toBeTruthy();
  expect((await marketAction(spec)).created).toBe(event);
  expect(
    (await marketAction({ ...spec, title: "Conflicting spec" })).error,
  ).toBeTruthy();
  const choice = book!.markets.find((m) => m.id === event)!.choices[0].id;
  const cmd = (kind: string, other: object) =>
    marketAction({ kind, event, key: randomUUID(), ...other });
  expect((await cmd("set", { quantity: 6 })).book!.viewer!.balance).toBe(
    19994000,
  );
  const sale = await cmd("order", {
    choice,
    side: "SELL",
    price: 650,
    quantity: 5,
  });
  expect(sale.book!.orders[0].state).toBe("OPEN");
  expect(sale.book!.standings.find((row) => row.me)).toEqual({
    name: admin.username,
    assets: 20000000,
    profit: 0,
    rate: 0,
    me: true,
  });
  auth.actor = member;
  const bid = await cmd("order", {
    choice,
    side: "BUY",
    price: 510,
    quantity: 2,
  });
  expect(bid.book!.viewer!.balance).toBe(19998980);
  expect(bid.book!.standings.find((row) => row.me)?.assets).toBe(20000000);
  const cancelled = await cmd("cancel", { id: bid.book!.orders[0].id });
  expect(cancelled.book!.standings.find((row) => row.me)?.assets).toBe(
    20000000,
  );
  const order = await cmd("order", {
    choice,
    side: "BUY",
    price: 680,
    quantity: 3,
  });
  expect(order.book!.viewer!.balance).toBe(19998050);
  expect(order.book!.orders).toHaveLength(2);
  expect(
    order.book!.standings.find((row) => row.name === admin.username),
  ).toEqual({
    name: admin.username,
    assets: 20000000,
    profit: 0,
    rate: 0,
    me: false,
  });
  expect(order.book!.standings.find((row) => row.me)?.assets).toBe(20000000);
  const m = order.book!.markets.find((m) => m.id === event)!;
  expect(m.choices[0]).toMatchObject({
    price: 650,
    held: 3,
    levels: [["SELL", 650, 2]],
  });
  expect(m.volume).toBe(1950);
  expect(
    (await listEvents(undefined)).events.find((e) => String(e.id) === event)
      ?.choices[0].lastPrice,
  ).toBe(650);
  expect(
    (await cmd("cancel", { id: sale.book!.orders[0].id })).error,
  ).toBeTruthy();
  await db.event.update({
    where: { id: BigInt(event!) },
    data: { lockAt: new Date(0) },
  });
  expect((await cmd("settle", { choice })).error).toBeTruthy();
  auth.actor = admin;
  expect(
    (await cmd("settle", { choice })).book!.markets.find((m) => m.id === event)
      ?.winner,
  ).toBe(choice);
  auth.actor = member;
  const settled = (await marketAction()).book!;
  expect(settled.viewer!.balance).toBe(20001050);
  expect(settled.standings.find((row) => row.me)).toEqual({
    name: member.username,
    assets: 20001050,
    profit: 1050,
    rate: 0.00525,
    me: true,
  });
  expect(settled.standings.find((row) => row.name === admin.username)).toEqual({
    name: admin.username,
    assets: 19998950,
    profit: -1050,
    rate: -0.00525,
    me: false,
  });
  auth.actor = undefined;
  const guest = (await marketAction()).book!;
  expect(guest.orders).toEqual([]);
  expect(guest.standings).toEqual([]);
  expect(guest.viewer).toBeNull();
  expect(JSON.stringify(guest)).not.toContain(member.username);
});
test("exam boundary cancels before matching, honours overrides and isolates bulk cancellation", async () => {
  const admin = await make("ADMIN"),
    a = await make("USER"),
    b = await make("USER");
  auth.actor = admin;
  const create = (extra = {}) =>
    marketAction({
      kind: "create",
      key: randomUUID(),
      title: "开考",
      description: "按名次",
      category: "NOI",
      choices: ["甲", "乙"],
      deadline: Date.now() + 3600000,
      examAt: Date.now() + 600000,
      ...extra,
    });
  expect((await create({ examAt: Date.now() - 1000 })).error).toBeTruthy();
  const { created: event, book } = await create();
  const choice = book!.markets.find((v) => v.id === event)!.choices[0].id;
  const send = (p: object) => marketAction({ event, key: randomUUID(), ...p });
  const order = (side: string, price: number, quantity: number) =>
    send({ kind: "order", choice, side, price, quantity });
  auth.actor = a;
  expect(
    (await send({ kind: "set", quantity: 8 })).book?.viewer?.autoCancel,
  ).toBe(true);
  await order("SELL", 640, 5);
  await order("BUY", 100, 4);
  auth.actor = b;
  {
    const res = await marketAction({ kind: "preference", enabled: false });
    expect(res.error).toBeUndefined();
    expect(res.book?.viewer?.autoCancel).toBe(false);
  }
  const part = await order("BUY", 640, 2);
  expect(part.book!.viewer?.balance).toBe(19998720);
  await order("BUY", 70, 1);
  auth.actor = admin;
  {
    const res = await marketAction({ kind: "preference", enabled: false });
    expect(res.error).toBeUndefined();
    expect(res.book?.viewer?.autoCancel).toBe(false);
  }
  expect(
    (await send({ kind: "preference", enabled: true })).error,
  ).toBeUndefined();
  await order("BUY", 80, 1);
  await db.$executeRaw`UPDATE "Order" SET "createdAt"=timezone('UTC',clock_timestamp())-interval '90 seconds' WHERE "eventId"=${BigInt(event!)}`;
  await db.$executeRaw`UPDATE "Event" SET "examAt"=timezone('UTC',clock_timestamp())-interval '1 second' WHERE id=${BigInt(event!)}`;
  const next = await order("BUY", 650, 1);
  expect(next.book!.orders[0].state).toBe("OPEN");
  expect(next.book!.orders[1].examCancelled).toBe(true);
  expect(next.book!.viewer?.balance).toBe(19999350);
  expect(
    (await send({ kind: "preference", enabled: false })).error,
  ).toBeTruthy();
  auth.actor = a;
  const account = (await marketAction()).book!;
  expect(account.viewer?.balance).toBe(19993280);
  expect(account.markets.find((v) => v.id === event)!.choices[0].held).toBe(6);
  expect(account.orders.filter((o) => o.examCancelled)).toHaveLength(2);
  auth.actor = b;
  expect((await marketAction()).book!.orders[0].state).toBe("OPEN");
  const batch = { kind: "cancelAll", key: randomUUID() };
  const cancel = await send(batch);
  expect(cancel.book!.viewer?.balance).toBe(19998720);
  await order("BUY", 25, 2);
  expect((await send(batch)).book!.orders[0].state).toBe("OPEN");
  auth.actor = admin;
  expect((await marketAction()).book!.orders[0].state).toBe("OPEN");
  await send({ kind: "cancelAll" });
  auth.actor = undefined;
});
