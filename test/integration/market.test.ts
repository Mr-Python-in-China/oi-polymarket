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
  ).toEqual({ name: admin.username, assets: 20000000, rate: 0, me: false });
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
    rate: 0.00525,
    me: true,
  });
  expect(settled.standings.find((row) => row.name === admin.username)).toEqual({
    name: admin.username,
    assets: 19998950,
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
