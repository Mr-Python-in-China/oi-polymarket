import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { test, afterAll, beforeEach, expect, vi } from "vitest";

import listEvents from "../../app/functions/listEvents";
import { marketAction } from "../../app/functions/market";
import { readBook } from "../../app/market/server/queries/book";
import { PrismaClient } from "../../prisma/generated/client";
const auth = vi.hoisted(() => ({
  actor: undefined as undefined | { id: bigint; role: string },
}));
beforeEach(() => {
  auth.actor = undefined;
});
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
    data: { hidden: false, winnerId: null, valueResult: null, settledAt: null },
  });
  await db.$transaction([
    db.choice.deleteMany({ where }),
    db.event.deleteMany({ where: { createById: { in: ids } } }),
  ]);
  await db.user.deleteMany({ where: { id: { in: ids } } });
  await db.$disconnect();
});
const board = async () =>
  (await marketAction({ kind: "standings" })).standings!;
const history = async () => (await marketAction({ kind: "history" })).history!;
test("administrators edit and hide settled markets without changing accounting", async () => {
  const creator = await make("ADMIN"),
    manager = await make("ADMIN"),
    member = await make("USER");
  for (const structure of ["single", "numeric", "independent"] as const) {
    auth.actor = creator;
    const created = await marketAction({
      kind: "create",
      structure,
      key: randomUUID(),
      title: "Managed market",
      description: "Original rules",
      category: "NOI",
      deadline: Date.now() + 600000,
      choices: ["First", "Second"],
      ...(structure === "numeric"
        ? { bounds: { min: 0, max: 100, unit: "points" } }
        : {}),
    });
    const market = created.book!.markets.find(
      (item) => item.id === created.created,
    )!;
    const group = created.book!.markets.filter(
      (item) =>
        item.id === market.id ||
        (market.family && item.family?.id === market.family.id),
    );
    const edit = {
      kind: "edit",
      event: market.id,
      title: " Updated title ",
      description: " Updated rules ",
      ...(market.family ? { subject: "Updated subject" } : {}),
      choices: market.choices.map((choice, index) => ({
        id: choice.id,
        title: " Renamed " + index + " ",
      })),
    };
    auth.actor = undefined;
    expect((await marketAction(edit)).error).toBeTruthy();
    expect((await marketAction({ kind: "manage" })).error).toBeTruthy();
    await expect(readBook(true)).rejects.toThrow("Permission denied");
    auth.actor = member;
    await expect(readBook(true)).rejects.toThrow("Permission denied");
    expect((await marketAction(edit)).error).toBeTruthy();
    expect((await marketAction({ kind: "manage" })).error).toBeTruthy();
    expect(
      (
        await marketAction({
          kind: "setHidden",
          event: market.id,
          hidden: true,
        })
      ).error,
    ).toBeTruthy();
    auth.actor = manager;
    expect(
      (
        await marketAction({
          ...edit,
          choices: [edit.choices[0], edit.choices[0]],
        })
      ).error,
    ).toBeTruthy();
    expect(
      (
        await marketAction({
          ...edit,
          choices: edit.choices.map((choice) => ({
            ...choice,
            id: "9223372036854775807",
          })),
        })
      ).error,
    ).toBeTruthy();
    expect(
      (await marketAction({ ...edit, deadline: Date.now() })).error,
    ).toBeTruthy();
    const editable = structure === "single";
    const renamed = await marketAction(edit);
    expect(Boolean(renamed.error)).toBe(!editable);
    const validEdit = editable
      ? edit
      : {
          ...edit,
          choices: market.choices.map(({ id, title }) => ({ id, title })),
        };
    const saved = editable ? renamed : await marketAction(validEdit);
    expect(saved.committed).toBe(true);
    expect(
      saved.book!.markets.find((item) => item.id === market.id),
    ).toMatchObject({
      title: market.family
        ? "Updated title · Updated subject"
        : "Updated title",
      description: "Updated rules",
      deadline: market.deadline,
      choices: validEdit.choices.map((choice) => ({
        id: choice.id,
        title: choice.title.trim(),
      })),
    });
    for (const peer of group.filter((item) => item.id !== market.id)) {
      expect(
        saved.book!.markets.find((item) => item.id === peer.id),
      ).toMatchObject({
        family: { title: "Updated title" },
        description: "Updated rules",
      });
      expect(
        (await marketAction({ ...validEdit, subject: peer.family!.option }))
          .error,
      ).toBeTruthy();
    }
    const hide = { kind: "setHidden", event: market.id, hidden: true };
    expect((await marketAction(hide)).error).toBeTruthy();
    for (const item of group) {
      expect((await marketAction(hide)).error).toBeTruthy();
      expect(
        await db.event.count({
          where: {
            id: { in: group.map((row) => BigInt(row.id)) },
            hidden: true,
          },
        }),
      ).toBe(0);
      const result = await marketAction(
        item.numeric
          ? { kind: "resolveValue", event: item.id, value: 0 }
          : { kind: "settle", event: item.id, choice: item.choices[0].id },
      );
      expect(result.committed).toBe(true);
    }
    const before = await db.event.findUniqueOrThrow({
      where: { id: BigInt(market.id) },
      include: { choices: true },
    });
    const balance = (await marketAction()).book!.viewer!.balance;
    const standings = await board();
    const transaction = db.$transaction.bind(db);
    const refreshFailure = vi
      .spyOn(db, "$transaction")
      .mockImplementationOnce(transaction)
      .mockRejectedValueOnce(new Error("snapshot unavailable"));
    try {
      expect(
        await marketAction({
          ...validEdit,
          description: "Post settlement rules",
        }),
      ).toMatchObject({ committed: true, message: "市场文字已保存" });
    } finally {
      refreshFailure.mockRestore();
    }
    expect(
      (await db.event.findUniqueOrThrow({ where: { id: before.id } }))
        .description,
    ).toBe("Post settlement rules");
    const hidden = await marketAction(hide);
    expect(hidden.committed).toBe(true);
    for (const item of group)
      expect(
        hidden.book!.markets.find((row) => row.id === item.id)?.hidden,
      ).toBe(true);
    expect((await marketAction(hide)).committed).toBe(true);
    expect(
      (await marketAction({ kind: "manage" })).book!.markets.some(
        (item) => item.id === market.id,
      ),
    ).toBe(true);
    for (const actor of [undefined, member, manager]) {
      auth.actor = actor;
      expect(
        (await marketAction()).book!.markets.some(
          (item) => item.id === market.id,
        ),
      ).toBe(false);
      expect(
        (await listEvents(undefined)).events.some(
          (item) => String(item.id) === market.id,
        ),
      ).toBe(false);
    }
    expect((await marketAction()).book!.viewer!.balance).toBe(balance);
    expect(await board()).toEqual(standings);
    expect(
      await db.event.findUniqueOrThrow({ where: { id: BigInt(market.id) } }),
    ).toMatchObject({
      winnerId: before.winnerId,
      valueResult: before.valueResult,
      settledAt: before.settledAt,
      lockAt: before.lockAt,
    });
    expect(
      (
        await marketAction({
          kind: "setHidden",
          event: market.id,
          hidden: false,
        })
      ).committed,
    ).toBe(true);
    expect(
      (await marketAction()).book!.markets.find((item) => item.id === market.id)
        ?.hidden,
    ).toBe(false);
  }
  auth.actor = undefined;
});
test("a pre-refactor creation receipt matches a reordered and trimmed retry", async () => {
  const actor = await make("ADMIN");
  auth.actor = actor;
  // The stored spec uses the original schema's field order, not the caller's.
  const spec = {
    kind: "create",
    structure: "numeric",
    bounds: { min: -1.25, max: 30, unit: "分" },
    title: "Score",
    description: "Rules",
    category: "NOI",
    examAt: Date.now() + 60000,
    deadline: Date.now() + 600000,
    choices: ["看高", "看低"],
    key: randomUUID(),
  };
  const id = "9007199254740993";
  await db.marketRequest.create({
    data: {
      userId: actor.id,
      requestKey: spec.key,
      payload: { spec: JSON.stringify(spec), id },
    },
  });
  const { key, title, ...rest } = spec;
  const retry = { key, title: " " + title + " ", ...rest };
  expect(await marketAction(retry)).toMatchObject({
    committed: true,
    created: id,
  });
  expect(await db.event.count({ where: { createById: actor.id } })).toBe(0);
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
  expect((await board()).find((row) => row.me)).toEqual({
    name: admin.username,
    cash: 19994000,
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
  expect((await board()).find((row) => row.me)?.cash).toBe(20000000);
  await cmd("cancel", { id: bid.book!.orders[0].id });
  expect((await board()).find((row) => row.me)?.cash).toBe(20000000);
  const order = await cmd("order", {
    choice,
    side: "BUY",
    price: 680,
    quantity: 3,
  });
  expect(order.book!.viewer!.balance).toBe(19998050);
  expect(order.book!.orders).toHaveLength(0);
  expect(await history()).toHaveLength(2);
  expect((await board()).find((row) => row.name === admin.username)).toEqual({
    name: admin.username,
    cash: 19995950,
    profit: 0,
    rate: 0,
    me: false,
  });
  expect((await board()).find((row) => row.me)?.cash).toBe(19998050);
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
  expect((await board()).find((row) => row.me)).toEqual({
    name: member.username,
    cash: 20001050,
    profit: 1050,
    rate: 0.00525,
    me: true,
  });
  expect((await board()).find((row) => row.name === admin.username)).toEqual({
    name: admin.username,
    cash: 19998950,
    profit: -1050,
    rate: -0.00525,
    me: false,
  });
  auth.actor = undefined;
  const guest = (await marketAction()).book!;
  expect(guest.orders).toEqual([]);
  expect(guest.standings).toEqual([]);
  for (const kind of ["history", "standings", "receipt"])
    expect((await marketAction({ kind, key: "test" })).error).toBeTruthy();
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
  expect((await history())[0].examCancelled).toBe(true);
  expect(next.book!.viewer?.balance).toBe(19999350);
  expect(
    (await send({ kind: "preference", enabled: false })).error,
  ).toBeTruthy();
  auth.actor = a;
  const account = (await marketAction()).book!;
  expect(account.viewer?.balance).toBe(19993280);
  expect(account.markets.find((v) => v.id === event)!.choices[0].held).toBe(6);
  expect((await history()).filter((o) => o.examCancelled)).toHaveLength(2);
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
test("bounded outcomes settle complementary legs with refunds, auth and idempotency", async () => {
  const admin = await make("ADMIN"),
    trader = await make("USER");
  auth.actor = admin;
  const spec = {
    kind: "create",
    structure: "numeric",
    bounds: { min: 0, max: 600, unit: "分" },
    key: randomUUID(),
    category: "NOI",
    title: "金牌线",
    description: "官方线",
    choices: ["看高", "看低"],
    deadline: Date.now() + 60000,
  };
  expect(
    (await marketAction({ ...spec, bounds: { min: 10, max: 10, unit: "分" } }))
      .error,
  ).toBeTruthy();
  const { book, created: event } = await marketAction(spec);
  const m = book!.markets.find((v) => v.id === event)!;
  expect(m.numeric).toEqual({ min: 0, max: 600, result: null, unit: "分" });
  expect(m.choices.map((c) => c.title)).toEqual(["看高", "看低"]);
  const choice = m.choices[0].id;
  const doIt = (fields: object) =>
    marketAction({ event, key: randomUUID(), ...fields });
  const setKey = randomUUID();
  await doIt({ kind: "set", quantity: 3, key: setKey });
  await doIt({ kind: "order", choice, side: "SELL", quantity: 3, price: 600 });
  auth.actor = trader;
  await doIt({ kind: "order", choice, side: "BUY", quantity: 2, price: 600 });
  await doIt({ kind: "order", choice, side: "BUY", quantity: 3, price: 400 });
  const resolve = (value: number) => doIt({ kind: "resolveValue", value });
  expect((await resolve(480)).error).toBeTruthy();
  auth.actor = admin;
  expect((await resolve(601)).error).toBeTruthy();
  expect((await doIt({ kind: "settle", choice })).error).toBeTruthy();
  const result = await resolve(480);
  expect(result.error).toBeUndefined();
  expect(result.book!.viewer!.balance).toBe(19999600);
  expect(
    result
      .book!.markets.find((v) => v.id === event)!
      .choices.map((c) => c.price),
  ).toEqual([800, 200]);
  expect((await resolve(480)).book!.viewer!.balance).toBe(19999600);
  expect((await resolve(479)).error).toBeTruthy();
  expect(
    (await doIt({ kind: "set", quantity: 3, key: setKey })).error,
  ).toBeUndefined();
  expect((await doIt({ kind: "set", quantity: 1 })).error).toBeTruthy();
  expect(
    (
      await doIt({
        kind: "order",
        choice,
        side: "BUY",
        quantity: 1,
        price: 400,
      })
    ).error,
  ).toBeTruthy();
  auth.actor = trader;
  const player = (await marketAction()).book!;
  expect(player.viewer!.balance).toBe(20000400);
  expect((await history())[0].state).toBe("CANCELLED");
  expect((await board()).find((x) => x.me)?.profit).toBe(400);
  expect(
    player.markets.find((v) => v.id === event)!.choices.map((c) => c.held),
  ).toEqual([0, 0]);
  auth.actor = undefined;
});

test("an independent group creates separate binary books and allows multiple YES resolutions", async () => {
  auth.actor = await make("ADMIN");
  const spec = {
    kind: "create",
    structure: "independent",
    key: randomUUID(),
    title: "获奖选手",
    choices: ["甲", "乙", "丙"],
    description: "公布名单",
    category: "NOI",
    deadline: Date.now() + 60000,
  };
  const { created, book } = await marketAction(spec);
  const id = book!.markets.find((v) => v.id === created)!.family!.id;
  const second = await marketAction(spec);
  const group = second.book!.markets.filter((v) => v.family?.id === id);
  expect(group).toHaveLength(3);
  expect(second.created).toBe(created);
  for (const m of group) {
    expect(m.choices.map((c) => c.title)).toEqual(["是", "否"]);
    await marketAction({
      kind: "set",
      key: randomUUID(),
      event: m.id,
      quantity: 1,
    });
  }
  const firstId = BigInt(group[0].id);
  for (const data of [
    { lockAt: new Date(0) },
    { examAt: new Date(0) },
    { subject: group[1].family!.option },
  ]) {
    await expect(
      db.event.update({ where: { id: firstId }, data }),
    ).rejects.toThrow(/Conflicting series|unique constraint/i);
  }
  await expect(
    db.choice.create({ data: { eventId: firstId, title: "extra" } }),
  ).rejects.toThrow(/Expected YES and NO/);
  expect(
    (
      await marketAction({
        kind: "settle",
        event: group[0].id,
        choice: group[1].choices[0].id,
      })
    ).error,
  ).toBeTruthy();
  for (const [i, m] of group.entries()) {
    const choice = m.choices[i === 2 ? 1 : 0].id;
    const r = await marketAction({ kind: "settle", event: m.id, choice });
    expect(r.book!.markets.find((x) => x.id === m.id)!.winner).toBe(choice);
    expect(r.book!.viewer!.balance).toBe(20000000 - (2 - i) * 1000);
  }
  auth.actor = undefined;
});

async function newMarket() {
  const seller = await make("ADMIN"),
    trader = await make("USER");
  auth.actor = seller;
  const { created: event, book } = await marketAction({
    kind: "create",
    title: "Test",
    description: "test",
    category: "NOI",
    choices: ["A", "B"],
    deadline: Date.now() + 600000,
    key: randomUUID(),
  });
  const choice = book!.markets.find((m) => m.id === event)!.choices[0].id;
  const action = {
    kind: "order",
    event: event!,
    choice,
    side: "BUY",
    price: 500,
    quantity: 100,
    key: randomUUID(),
  };
  return { seller, trader, action };
}
test("exam cancellation commits before a repeatable-read snapshot even when the read fails", async () => {
  const { trader, action } = await newMarket();
  auth.actor = trader;
  const { book } = await marketAction(action);
  const orderId = BigInt(book!.orders[0].id);
  await db.$executeRaw`UPDATE "Order" SET "createdAt"=timezone('UTC',clock_timestamp())-interval '90 seconds' WHERE id=${orderId}`;
  await db.$executeRaw`UPDATE "Event" SET "examAt"=timezone('UTC',clock_timestamp())-interval '1 second' WHERE id=${BigInt(action.event)}`;

  const snapshot = vi
    .spyOn(db, "$transaction")
    .mockRejectedValueOnce(new Error("read outage"));
  try {
    await expect(readBook()).rejects.toThrow("read outage");
    expect(snapshot).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: "RepeatableRead" }),
    );
  } finally {
    snapshot.mockRestore();
  }
  expect(
    await db.order.findUniqueOrThrow({ where: { id: orderId } }),
  ).toMatchObject({ status: "CANCELLED", examCancelled: true });
  expect((await readBook()).viewer!.balance).toBe(Number(trader.money));
});

test("a non-order receipt is private to the actor who submitted the request", async () => {
  const { trader, seller, action } = await newMarket();
  auth.actor = trader;
  const key = randomUUID();
  const result = await marketAction({
    kind: "set",
    event: action.event,
    quantity: 1,
    key,
  });
  expect(result.committed).toBe(true);
  const request = { kind: "receipt", key };
  expect(await marketAction(request)).toMatchObject({ found: true });
  auth.actor = seller;
  expect(await marketAction(request)).toEqual({ found: false });
  auth.actor = undefined;
  expect(await marketAction(request)).toEqual({ error: "请先登录" });
});

test("an accepted order survives a failed snapshot, receipt lookup, cancellation and retry", async () => {
  const { trader, seller, action } = await newMarket();
  auth.actor = trader;
  const fail = vi
    .spyOn(db, "$transaction")
    .mockRejectedValueOnce(new Error("simulated read outage"));
  try {
    expect(await marketAction(action)).toMatchObject({
      committed: true,
      message: "挂单成功",
    });
  } finally {
    fail.mockRestore();
  }
  const key = action.key;
  const receipt = () => marketAction({ kind: "receipt", key });
  expect((await receipt()).found).toBe(true);
  auth.actor = seller;
  expect((await receipt()).found).toBe(false);
  auth.actor = trader;
  const restored = (await marketAction(action)).book!;
  expect(restored.orders).toHaveLength(1);
  expect(restored.viewer!.balance).toBe(19950000);
  const id = restored.orders[0].id;
  await marketAction({ kind: "cancel", id });
  expect((await marketAction(action)).message).toMatch(/已撤销/);
  expect((await receipt()).message).toMatch(/已撤销/);
  expect((await history())[0].id).toBe(id);
  expect(
    (await marketAction({ ...action, key: randomUUID() })).book!.orders,
  ).toHaveLength(1);
  auth.actor = undefined;
});
test("last trades never change idle holders' cash, profit or rate until the market settles", async () => {
  const { trader, seller, action } = await newMarket();
  const other = await make("USER");
  const { event } = action;
  await marketAction({ kind: "set", event, quantity: 110, key: randomUUID() });
  await marketAction({ kind: "set", event, quantity: -5, key: randomUUID() });
  const order = async (
    actor: typeof seller,
    side: string,
    price: number,
    quantity: number,
  ) => {
    auth.actor = actor;
    const result = await marketAction({
      ...action,
      side,
      price,
      quantity,
      key: randomUUID(),
    });
    expect(result.error).toBeUndefined();
  };
  await order(seller, "SELL", 400, 100);
  await order(trader, "BUY", 400, 100);
  const before = (await board()).find((v) => v.me)!;
  expect(before).toMatchObject({ cash: 19960000, profit: 0, rate: 0 });
  await order(seller, "SELL", 900, 1);
  await order(other, "BUY", 900, 1);
  auth.actor = trader;
  expect((await board()).find((v) => v.me)).toEqual(before);
  await db.event.update({
    where: { id: BigInt(event) },
    data: { lockAt: new Date(0) },
  });
  auth.actor = seller;
  for (let i = 0; i < 2; i++) {
    const result = await marketAction({
      kind: "settle",
      event,
      choice: action.choice,
    });
    expect(result.error).toBeUndefined();
    const rows = (await board()).filter((v) =>
      [trader.username, seller.username, other.username].includes(v.name),
    );
    expect(rows.find((v) => v.name === trader.username)?.profit).toBe(60000);
    expect(rows.find((v) => v.me)?.profit).toBe(-60100);
    expect(rows.reduce((n, r) => n + r.profit!, 0)).toBe(0);
  }
  auth.actor = undefined;
});
test("trade timestamps exactly match accepted UTC under UTC and Shanghai sessions", async () => {
  const { seller, trader, action } = await newMarket();
  const e = BigInt(action.event),
    c = BigInt(action.choice);
  await db.$executeRaw`SELECT exchange_set(${seller.id},${e},2,'mint')`;
  await db.$executeRaw`SELECT submit_order(${seller.id},${e},${c},'SELL',200,2,'ask')`;
  for (const zone of ["UTC", "Asia/Shanghai"]) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('TimeZone',${zone},true)`;
      await tx.$executeRaw`SELECT submit_order(${trader.id},${e},${c},'BUY',200,1,${zone})`;
      const rows = await tx.$queryRaw<
        { ok: boolean }[]
      >`SELECT t."createdAt"=o."createdAt" ok FROM "Trade" t JOIN "Order" o ON o.id=t."takerOrderId" WHERE o."userId"=${trader.id} AND o."idempotencyKey"=${zone}`;
      expect(rows).toEqual([{ ok: true }]);
    });
  }
  auth.actor = undefined;
});
test("large history keeps lifetime turnover, limits the chart and pages closed orders by id", async () => {
  const { seller, trader, action } = await newMarket();
  const e = BigInt(action.event),
    c = BigInt(action.choice);
  await db.$executeRaw`SELECT exchange_set(${seller.id},${e},250,'mint')`;
  await db.$executeRaw`SELECT submit_order(${seller.id},${e},${c},'SELL',230,250,'ask')`;
  await db.$executeRaw`SELECT submit_order(${trader.id},${e},${c},'BUY',230,1,n::text) FROM generate_series(1,250) n`;
  auth.actor = trader;
  const feed = (await marketAction()).book!;
  expect(feed.standings).toEqual([]);
  expect(feed.orders).toEqual([]);
  const market = feed.markets.find((x) => x.id === action.event)!;
  expect(market.volume).toBe(57500);
  expect(market.choices[0].history).toHaveLength(240);
  const first = await history();
  expect(first).toHaveLength(50);
  const second = await marketAction({
    kind: "history",
    event: action.event,
    before: first.at(-1)!.id,
  });
  expect(second.more).toBe(true);
  expect(new Set([...first, ...second.history!].map((r) => r.id)).size).toBe(
    100,
  );
  auth.actor = undefined;
});
test("holding the submit gate in one market does not block an unrelated market", async () => {
  const left = await newMarket(),
    right = await newMarket();
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT enter_market(${BigInt(left.action.event)})`;
    await db.$transaction(async (tx2) => {
      await tx2.$executeRaw`SET LOCAL lock_timeout='1s'`;
      await tx2.$executeRaw`SELECT submit_order(${right.trader.id},${BigInt(right.action.event)},${BigInt(right.action.choice)},'BUY',10,1,'independent')`;
    });
  });
  expect(await db.order.count({ where: { userId: right.trader.id } })).toBe(1);
  auth.actor = undefined;
});

test("numeric roles are validated at commit and pay the correct direction with reversed IDs", async () => {
  const admin = await make("ADMIN"),
    buyer = await make("USER");
  const data = {
    title: "numeric",
    description: "test",
    createById: admin.id,
    valueMin: -100,
    valueMax: 100,
    valueUnit: "分",
    lockAt: new Date(Date.now() + 60000),
  };
  await expect(
    db.$transaction(async (tx) => {
      await tx.event.create({
        data: {
          ...data,
          choices: { create: [{ title: "看高", role: "HIGH" }] },
        },
      });
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    }),
  ).rejects.toThrow(/Expected HIGH and LOW/);
  const event = await db.event.create({
    data: {
      ...data,
      choices: {
        create: [
          { title: "看低", role: "LOW" },
          { title: "看高", role: "HIGH" },
        ],
      },
    },
    include: { choices: { orderBy: { id: "asc" } } },
  });
  const high = event.choices[1];
  expect(high.role).toBe("HIGH");
  await expect(
    db.choice.update({ where: { id: high.id }, data: { role: "NORMAL" } }),
  ).rejects.toThrow(/immutable|Expected HIGH and LOW/);
  auth.actor = admin;
  const action = {
    event: String(event.id),
    choice: String(high.id),
    price: 300,
    quantity: 1,
  };
  const book = (
    await marketAction({ kind: "set", ...action, key: randomUUID() })
  ).book!;
  expect(
    book.markets
      .find((market) => market.id === action.event)!
      .choices.find((choice) => choice.role === "HIGH")?.id,
  ).toBe(action.choice);
  await marketAction({
    kind: "order",
    ...action,
    side: "SELL",
    key: randomUUID(),
  });
  auth.actor = buyer;
  await marketAction({
    kind: "order",
    ...action,
    side: "BUY",
    key: randomUUID(),
  });
  auth.actor = admin;
  await db.event.update({
    where: { id: event.id },
    data: { lockAt: new Date(0) },
  });
  const result = await marketAction({
    kind: "resolveValue",
    event: action.event,
    value: 0.5,
  });
  expect(result.error).toBeUndefined();
  expect((await board()).find((r) => r.name === buyer.username)!.profit).toBe(
    450,
  );
  expect((await board()).find((r) => r.me)!.profit).toBe(-450);
  auth.actor = undefined;
});
