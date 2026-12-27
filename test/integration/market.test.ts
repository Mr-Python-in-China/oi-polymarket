import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { test, afterAll, beforeEach, expect, vi } from "vitest";

import {
  createMarket,
  editMarket,
  resolveMarketValue,
  setMarketHidden,
  settleMarket,
} from "../../app/admin/markets/server/mutations";
import {
  getManagedMarkets,
  listMarkets as listAdminMarkets,
  loadEvents,
} from "../../app/admin/markets/server/queries";
import { readBook } from "../../app/market/postgres";
import listMarkets from "../../app/market/server/listMarkets";
import {
  getMarketBook,
  getMarketHistory,
  getMarketReceipt,
  getMarketStandings,
} from "../../app/market/server/queries";
import {
  cancelMarketOrder,
  cancelMarketOrders,
  exchangeMarketShares,
  placeMarketOrder,
  setMarketPreference,
} from "../../app/market/server/trading";
import type { Book, Order, Standing } from "../../app/market/types";
import { PrismaClient } from "../../prisma/generated/client";

type TestResponse = Partial<{
  book: Book;
  committed: true;
  uncertain: true;
  found: boolean;
  standings: Standing[];
  history: Order[];
  more: boolean;
  error: string;
  message: string;
  created: string;
}>;

const operations = new Map<
  string,
  (input: Record<string, unknown>) => Promise<TestResponse>
>([
  ["create", createMarket],
  ["edit", editMarket],
  ["setHidden", setMarketHidden],
  ["settle", settleMarket],
  ["resolveValue", resolveMarketValue],
  ["order", placeMarketOrder],
  ["cancel", cancelMarketOrder],
  ["cancelAll", cancelMarketOrders],
  ["set", exchangeMarketShares],
  ["preference", setMarketPreference],
  ["manage", getManagedMarkets],
  ["standings", getMarketStandings],
  ["history", getMarketHistory],
  ["receipt", ({ key }) => getMarketReceipt(key)],
]);

const marketAction = ({
  kind,
  ...input
}: { kind?: string } & Record<string, unknown> = {}): Promise<TestResponse> => {
  if (kind === undefined) return getMarketBook().then((book) => ({ book }));
  const call = operations.get(kind);
  if (!call) throw new Error(`Unknown test operation: ${kind}`);
  return call(input)
    .then(async (result) => {
      if (
        result.committed &&
        ["create", "edit", "setHidden", "settle", "resolveValue"].includes(kind)
      ) {
        return {
          ...result,
          book: await readBook(kind === "edit" || kind === "setHidden"),
        };
      }
      return result;
    })
    .catch((error: unknown) => {
      if (
        error instanceof Response &&
        (error.status === 401 || error.status === 403)
      )
        return { error: "Unauthorized" };
      throw error;
    });
};

const auth = vi.hoisted(() => ({
  actor: undefined as undefined | { id: bigint; role: string },
}));
beforeEach(() => {
  auth.actor = undefined;
});
vi.mock("~/auth/server/getUser", () => ({ getUser: async () => auth.actor }));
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
  const markets = await db.market.findMany({
    where: { createById: { in: ids } },
    select: { id: true },
  });
  const where = { marketId: { in: markets.map((e) => e.id) } };
  await db.trade.deleteMany({ where: { makerOrder: where } });
  await db.order.deleteMany({ where });
  await db.market.updateMany({
    where: { createById: { in: ids } },
    data: { hidden: false, winnerId: null, valueResult: null, settledAt: null },
  });
  await db.$transaction([
    db.choice.deleteMany({ where }),
    db.market.deleteMany({ where: { createById: { in: ids } } }),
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
      marketId: market.id,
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
          marketId: market.id,
          hidden: true,
        })
      ).error,
    ).toBeTruthy();
    auth.actor = manager;
    await expect(
      marketAction({
        ...edit,
        choices: [edit.choices[0], edit.choices[0]],
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      marketAction({
        ...edit,
        choices: edit.choices.map((choice) => ({
          ...choice,
          id: "9223372036854775807",
        })),
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      marketAction({ ...edit, deadline: Date.now() }),
    ).rejects.toMatchObject({ status: 400 });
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
    const hide = { kind: "setHidden", marketId: market.id, hidden: true };
    expect((await marketAction(hide)).error).toBeTruthy();
    for (const item of group) {
      expect((await marketAction(hide)).error).toBeTruthy();
      expect(
        await db.market.count({
          where: {
            id: { in: group.map((row) => BigInt(row.id)) },
            hidden: true,
          },
        }),
      ).toBe(0);
      const result = await marketAction(
        item.numeric
          ? { kind: "resolveValue", marketId: item.id, value: 0 }
          : { kind: "settle", marketId: item.id, choice: item.choices[0].id },
      );
      expect(result.committed).toBe(true);
    }
    const before = await db.market.findUniqueOrThrow({
      where: { id: BigInt(market.id) },
      include: { choices: true },
    });
    const balance = (await marketAction()).book!.viewer!.balance;
    const standings = await board();
    const transaction = vi.spyOn(db, "$transaction");
    try {
      const { kind: _kind, ...editInput } = validEdit;
      expect(
        await editMarket({
          ...editInput,
          description: "Post settlement rules",
        }),
      ).toMatchObject({ committed: true, message: "操作成功" });
      expect(transaction).toHaveBeenCalledTimes(1);
    } finally {
      transaction.mockRestore();
    }
    expect(
      (await db.market.findUniqueOrThrow({ where: { id: before.id } }))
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
        (await listMarkets(undefined)).markets.some(
          (item) => String(item.id) === market.id,
        ),
      ).toBe(false);
    }
    expect((await marketAction()).book!.viewer!.balance).toBe(balance);
    expect(await board()).toEqual(standings);
    expect(
      await db.market.findUniqueOrThrow({ where: { id: BigInt(market.id) } }),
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
          marketId: market.id,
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
  const { created: marketId, book } = await marketAction(spec);
  expect(marketId).toBeTruthy();
  expect((await marketAction(spec)).created).toBe(marketId);
  expect(
    (await marketAction({ ...spec, title: "Conflicting spec" })).error,
  ).toBeTruthy();
  const choice = book!.markets.find((m) => m.id === marketId)!.choices[0].id;
  const cmd = (kind: string, other: object) =>
    marketAction({ kind, marketId, key: randomUUID(), ...other });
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
  const m = order.book!.markets.find((m) => m.id === marketId)!;
  expect(m.choices[0]).toMatchObject({
    price: 650,
    held: 3,
    levels: [["SELL", 650, 2]],
  });
  expect(m.volume).toBe(1950);
  expect(
    (await listMarkets(undefined)).markets.find(
      (e) => String(e.id) === marketId,
    )?.choices[0].lastPrice,
  ).toBe(650);
  expect(
    (await cmd("cancel", { id: sale.book!.orders[0].id })).error,
  ).toBeTruthy();
  await db.market.update({
    where: { id: BigInt(marketId!) },
    data: { lockAt: new Date(0) },
  });
  expect((await cmd("settle", { choice })).error).toBeTruthy();
  auth.actor = admin;
  expect(
    (await cmd("settle", { choice })).book!.markets.find(
      (m) => m.id === marketId,
    )?.winner,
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
  const { created: marketId, book } = await create();
  const choice = book!.markets.find((v) => v.id === marketId)!.choices[0].id;
  const send = (p: object) =>
    marketAction({ marketId, key: randomUUID(), ...p });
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
  await db.$executeRaw`UPDATE "Order" SET "createdAt"=timezone('UTC',clock_timestamp())-interval '90 seconds' WHERE "marketId"=${BigInt(marketId!)}`;
  await db.$executeRaw`UPDATE "Market" SET "examAt"=timezone('UTC',clock_timestamp())-interval '1 second' WHERE id=${BigInt(marketId!)}`;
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
  expect(account.markets.find((v) => v.id === marketId)!.choices[0].held).toBe(
    6,
  );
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
  const { kind: _kind, ...createInput } = spec;
  for (const invalid of [
    { ...createInput, bounds: { min: 10, max: 10, unit: "分" } },
    { ...createInput, bounds: undefined },
    { ...createInput, structure: "single" },
    { ...createInput, examAt: createInput.deadline + 1 },
    { ...createInput, extra: true },
    { ...createInput, bounds: { ...createInput.bounds, extra: true } },
  ]) {
    await expect(createMarket(invalid)).rejects.toMatchObject({ status: 400 });
  }
  const { book, created: marketId } = await marketAction(spec);
  const m = book!.markets.find((v) => v.id === marketId)!;
  expect(m.numeric).toEqual({ min: 0, max: 600, result: null, unit: "分" });
  expect(m.choices.map((c) => c.title)).toEqual(["看高", "看低"]);
  const choice = m.choices[0].id;
  const doIt = (fields: object) =>
    marketAction({ marketId, key: randomUUID(), ...fields });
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
      .book!.markets.find((v) => v.id === marketId)!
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
    player.markets.find((v) => v.id === marketId)!.choices.map((c) => c.held),
  ).toEqual([0, 0]);
  auth.actor = undefined;
});

test("an independent group creates separate binary books and allows multiple YES resolutions", async () => {
  auth.actor = await make("ADMIN");
  const spec = {
    kind: "create",
    structure: "independent",
    key: randomUUID(),
    title: `获奖选手 ${randomUUID()}`,
    choices: ["甲", "乙", "丙"],
    description: "公布名单",
    category: "NOI",
    deadline: Date.now() + 60000,
  };
  const { kind: _kind, ...createInput } = spec;
  const creation = await createMarket(createInput);
  expect(creation.committed).toBe(true);
  if (!creation.committed) throw new Error(creation.error);
  expect(creation).not.toHaveProperty("book");
  const created = creation.created;
  const book = await readBook(true);
  const id = book.markets.find((v) => v.id === created)!.family!.id;
  const second = await createMarket(createInput);
  if (!second.committed) throw new Error(second.error);
  expect(second).not.toHaveProperty("book");
  const group = (await readBook(true)).markets.filter(
    (v) => v.family?.id === id,
  );
  expect(group).toHaveLength(3);
  expect(second.created).toBe(created);
  const directory = await listAdminMarkets({
    q: spec.title,
    type: "independent",
    status: "open",
    visibility: "public",
  });
  expect(directory.total).toBe(1);
  expect(directory.rows[0]).toMatchObject({
    count: 3,
    done: 0,
    title: spec.title,
  });
  expect(await loadEvents(group[1].id)).toHaveLength(3);
  for (const input of [{ page: "0" }, { type: "invalid" }, { extra: "x" }]) {
    await expect(listAdminMarkets(input)).rejects.toMatchObject({
      status: 400,
    });
  }
  await expect(loadEvents("9223372036854775808")).rejects.toMatchObject({
    status: 400,
  });
  const subjects = group.map((item, index) => ({
    id: item.id,
    title: `新判断${index}`,
  }));
  const edit = {
    marketId: group[0].id,
    title: spec.title,
    description: spec.description,
    subjects,
    choices: group[0].choices.map((choice) => ({
      id: choice.id,
      title: choice.title,
    })),
  };
  const failure = new Error("unexpected database failure");
  const transactionFailure = vi
    .spyOn(db, "$transaction")
    .mockRejectedValueOnce(failure);
  try {
    await expect(editMarket(edit)).rejects.toBe(failure);
  } finally {
    transactionFailure.mockRestore();
  }
  const executionFailure = vi
    .spyOn(db, "$executeRaw")
    .mockRejectedValueOnce(failure);
  try {
    await expect(
      settleMarket({ marketId: group[0].id, choice: group[0].choices[0].id }),
    ).rejects.toBe(failure);
  } finally {
    executionFailure.mockRestore();
  }
  expect((await editMarket(edit)).committed).toBe(true);
  expect(
    (await loadEvents(group[0].id)).map((item) => item.subject).sort(),
  ).toEqual(subjects.map((item) => item.title).sort());
  for (const invalid of [
    { ...edit, subject: "额外判断项" },
    { ...edit, subjects: subjects.map((item) => ({ ...item, title: "重复" })) },
    {
      ...edit,
      subjects: subjects.map((item) => ({ ...item, id: subjects[0].id })),
    },
  ]) {
    await expect(editMarket(invalid)).rejects.toMatchObject({ status: 400 });
  }
  expect(
    (await loadEvents(group[0].id)).map((item) => item.subject).sort(),
  ).toEqual(subjects.map((item) => item.title).sort());
  expect(
    (await listAdminMarkets({ q: spec.title, status: "settled" })).total,
  ).toBe(0);
  for (const m of group) {
    expect(m.choices.map((c) => c.title)).toEqual(["是", "否"]);
    await marketAction({
      kind: "set",
      key: randomUUID(),
      marketId: m.id,
      quantity: 1,
    });
  }
  const firstId = BigInt(group[0].id);
  for (const data of [
    { lockAt: new Date(0) },
    { examAt: new Date(0) },
    { subject: subjects[1].title },
  ]) {
    await expect(
      db.market.update({ where: { id: firstId }, data }),
    ).rejects.toThrow(/Conflicting series|unique constraint/i);
  }
  await expect(
    db.choice.create({ data: { marketId: firstId, title: "extra" } }),
  ).rejects.toThrow(/Expected YES and NO/);
  expect(
    (
      await marketAction({
        kind: "settle",
        marketId: group[0].id,
        choice: group[1].choices[0].id,
      })
    ).error,
  ).toBeTruthy();
  for (const [i, m] of group.entries()) {
    const choice = m.choices[i === 2 ? 1 : 0].id;
    const r = await settleMarket({ marketId: m.id, choice });
    expect(r.committed).toBe(true);
    expect(r).not.toHaveProperty("book");
    const updated = await readBook();
    expect(updated.markets.find((x) => x.id === m.id)!.winner).toBe(choice);
    expect(updated.viewer!.balance).toBe(20000000 - (2 - i) * 1000);
  }
  auth.actor = undefined;
});

async function newMarket() {
  const seller = await make("ADMIN"),
    trader = await make("USER");
  auth.actor = seller;
  const { created: marketId, book } = await marketAction({
    kind: "create",
    title: "Test",
    description: "test",
    category: "NOI",
    choices: ["A", "B"],
    deadline: Date.now() + 600000,
    key: randomUUID(),
  });
  const choice = book!.markets.find((m) => m.id === marketId)!.choices[0].id;
  const action = {
    kind: "order",
    marketId: marketId!,
    choice,
    side: "BUY",
    price: 500,
    quantity: 100,
    key: randomUUID(),
  };
  return { seller, trader, action };
}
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
  const { marketId } = action;
  await marketAction({
    kind: "set",
    marketId,
    quantity: 110,
    key: randomUUID(),
  });
  await marketAction({
    kind: "set",
    marketId,
    quantity: -5,
    key: randomUUID(),
  });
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
  await db.market.update({
    where: { id: BigInt(marketId) },
    data: { lockAt: new Date(0) },
  });
  auth.actor = seller;
  for (let i = 0; i < 2; i++) {
    const result = await marketAction({
      kind: "settle",
      marketId,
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
  const e = BigInt(action.marketId),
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
  const e = BigInt(action.marketId),
    c = BigInt(action.choice);
  await db.$executeRaw`SELECT exchange_set(${seller.id},${e},250,'mint')`;
  await db.$executeRaw`SELECT submit_order(${seller.id},${e},${c},'SELL',230,250,'ask')`;
  await db.$executeRaw`SELECT submit_order(${trader.id},${e},${c},'BUY',230,1,n::text) FROM generate_series(1,250) n`;
  auth.actor = trader;
  const feed = (await marketAction()).book!;
  expect(feed.standings).toEqual([]);
  expect(feed.orders).toEqual([]);
  const market = feed.markets.find((x) => x.id === action.marketId)!;
  expect(market.volume).toBe(57500);
  expect(market.choices[0].history).toHaveLength(240);
  const first = await history();
  expect(first).toHaveLength(50);
  const second = await marketAction({
    kind: "history",
    marketId: action.marketId,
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
    await tx.$executeRaw`SELECT enter_market(${BigInt(left.action.marketId)})`;
    await db.$transaction(async (tx2) => {
      await tx2.$executeRaw`SET LOCAL lock_timeout='1s'`;
      await tx2.$executeRaw`SELECT submit_order(${right.trader.id},${BigInt(right.action.marketId)},${BigInt(right.action.choice)},'BUY',10,1,'independent')`;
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
      await tx.market.create({
        data: {
          ...data,
          choices: { create: [{ title: "看高", role: "HIGH" }] },
        },
      });
      await tx.$executeRaw`SET CONSTRAINTS ALL IMMEDIATE`;
    }),
  ).rejects.toThrow(/Expected HIGH and LOW/);
  const marketId = await db.market.create({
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
  const high = marketId.choices[1];
  expect(high.role).toBe("HIGH");
  await expect(
    db.choice.update({ where: { id: high.id }, data: { role: "NORMAL" } }),
  ).rejects.toThrow(/immutable|Expected HIGH and LOW/);
  auth.actor = admin;
  const action = {
    marketId: String(marketId.id),
    choice: String(high.id),
    price: 300,
    quantity: 1,
  };
  const book = (
    await marketAction({ kind: "set", ...action, key: randomUUID() })
  ).book!;
  expect(
    book.markets
      .find((market) => market.id === action.marketId)!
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
  await db.market.update({
    where: { id: marketId.id },
    data: { lockAt: new Date(0) },
  });
  const result = await marketAction({
    kind: "resolveValue",
    marketId: action.marketId,
    value: 0.5,
  });
  expect(result.error).toBeUndefined();
  expect((await board()).find((r) => r.name === buyer.username)!.profit).toBe(
    450,
  );
  expect((await board()).find((r) => r.me)!.profit).toBe(-450);
  auth.actor = undefined;
});
