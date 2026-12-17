import { beforeEach, expect, test, vi } from "vitest";

import { marketAction } from "../../app/functions/market";

const { db, tx, getUser, readBook } = vi.hoisted(() => {
  const tx = {
    $executeRaw: async () => 1,
    marketRequest: {
      findUnique: async () => null,
      create: vi.fn<() => Promise<void>>(),
    },
    event: { create: vi.fn<() => Promise<{ id: bigint }>>() },
    choice: { createMany: async () => ({ count: 2 }) },
  };
  type Write = (client: typeof tx) => Promise<unknown>;
  return {
    db: {
      $transaction: vi.fn<(run: Write) => Promise<unknown>>((run) => run(tx)),
      $executeRaw: vi.fn<() => Promise<number>>(),
    },
    tx,
    getUser: vi.fn<() => Promise<{ id: bigint; role: string } | undefined>>(),
    readBook: vi.fn<() => Promise<never>>(),
  };
});
vi.mock("server-only", () => ({}));
vi.mock("~/db", () => ({ default: db }));
vi.mock("~/utils/getUser", () => ({ getUser }));
vi.mock("~/market/server/queries/book", () => ({ readBook }));

const create = {
  kind: "create",
  title: "Winner",
  description: "First place",
  category: "NOI",
  choices: ["A", "B"],
  deadline: Date.now() + 600000,
  key: "create-1",
};

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ id: 7n, role: "USER" });
});

test("authentication precedes command validation", async () => {
  const readId = vi.fn<() => string>(() => "0");
  const invalid = {
    kind: "cancel",
    get id() {
      return readId();
    },
  };
  getUser.mockResolvedValueOnce(undefined);
  expect(await marketAction(invalid)).toEqual({ error: "请先登录" });
  expect(readId).not.toHaveBeenCalled();
  expect(await marketAction(invalid)).toEqual({
    error: "请检查选项、价格和数量，选项不能重复",
  });
  expect(db.$executeRaw).not.toHaveBeenCalled();
  expect(readBook).not.toHaveBeenCalled();
});

const edit = {
  kind: "edit",
  event: "1",
  title: create.title,
  description: create.description,
  choices: create.choices.map((title, i) => ({ id: String(i + 1), title })),
};
const manageError = "仅管理员可以管理市场";
const settleError = "仅管理员可以结算";
test.each([
  { input: { kind: "manage" }, error: manageError },
  { input: edit, error: manageError },
  {
    input: { kind: "setHidden", event: "1", hidden: true },
    error: manageError,
  },
  { input: create, error: "仅管理员可以创建市场" },
  { input: { kind: "settle", event: "1", choice: "2" }, error: settleError },
  { input: { kind: "resolveValue", event: "1", value: 5 }, error: settleError },
])("denies $input.kind to regular users", async ({ input, error }) => {
  expect(await marketAction(input)).toEqual({ error });
  expect(db.$transaction).not.toHaveBeenCalled();
  expect(db.$executeRaw).not.toHaveBeenCalled();
  expect(readBook).not.toHaveBeenCalled();
});

test.each([
  ["ERROR: Insufficient balance", { error: "可用金牌不足" }],
  ["Idempotency key reused", { error: "请求已处理，请刷新后再试" }],
  [
    "connection reset",
    { uncertain: true, error: "未收到确认，请先核对操作结果" },
  ],
])("classifies %s without retrying", async (reason, expected) => {
  db.$executeRaw.mockRejectedValueOnce(new Error(reason));
  const result = await marketAction({
    kind: "set",
    event: "1",
    quantity: 1,
    key: "set-1",
  });
  expect(result).toEqual(expected);
  expect(db.$executeRaw).toHaveBeenCalledOnce();
  expect(readBook).not.toHaveBeenCalled();
});

test("a failed refresh preserves the committed market ID without recreating it", async () => {
  getUser.mockResolvedValue({ id: 7n, role: "ADMIN" });
  tx.event.create.mockResolvedValue({ id: 9007199254740993n });
  readBook.mockRejectedValueOnce(new Error("snapshot unavailable"));

  expect(await marketAction(create)).toEqual({
    created: "9007199254740993",
    message: "市场已创建",
    committed: true,
  });
  expect(db.$transaction).toHaveBeenCalledOnce();
  expect(tx.event.create).toHaveBeenCalledOnce();
  expect(tx.marketRequest.create).toHaveBeenCalledOnce();
  expect(tx.marketRequest.create).toHaveBeenCalledBefore(readBook);
  expect(readBook).toHaveBeenCalledOnce();
});
