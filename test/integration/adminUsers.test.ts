import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, afterEach, expect, test, vi } from "vitest";

import {
  listAdminGrants,
  listUsers,
  setAdminRole,
} from "../../app/admin/users/server/adminUsers";
import { loader as adminPage } from "../../app/routes/admin/layout";
import { PrismaClient } from "../../prisma/generated/client";

const uid = new AsyncLocalStorage<bigint>();
vi.mock("~/auth/server/sessions", () => ({
  getSession: () => ({
    get: () => (uid.getStore() ? { id: String(uid.getStore()) } : undefined),
  }),
}));
vi.mock("server-only", () => ({}));
vi.mock("~/db", () => ({
  get default() {
    return db;
  },
}));

const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL)
  throw Error("Dedicated test database required");
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
});
const ids: bigint[] = [];
const sessions: string[] = [];

async function account(
  role: "ADMIN" | "USER",
  username: string = randomUUID(),
) {
  const user = await db.user.create({
    data: {
      username,
      role,
      avatar: "test",
      money: 2000000n,
      initialMoney: 2000000n,
      codeforcesSub: BigInt("0x" + randomUUID().replaceAll("-", ""))
        .toString(2)
        .padStart(256, "0"),
    },
  });
  ids.push(user.id);
  return user;
}
type Account = Awaited<ReturnType<typeof account>>;
function promote(actor: Account, target: Account) {
  return uid.run(actor.id, () =>
    setAdminRole({
      id: String(target.id),
      username: target.username,
      role: "ADMIN",
    }),
  );
}

afterEach(async () => {
  const users = { in: ids };
  const market = { createById: users };
  await db.$transaction([
    db.session.deleteMany({ where: { id: { in: sessions } } }),
    db.adminGrant.deleteMany({ where: { actorId: users } }),
    db.order.deleteMany({ where: { userId: users } }),
    db.choice.deleteMany({ where: { market } }),
    db.market.deleteMany({ where: market }),
    db.user.deleteMany({ where: { id: users } }),
  ]);
  sessions.length = ids.length = 0;
});
afterAll(async () => {
  await db.$disconnect();
});

test("only an admin can open the page, search, read history or grant access", async () => {
  const user = await account("USER");
  async function denied(status: number) {
    await expect(adminPage()).rejects.toMatchObject({ status: 401 });
    await expect(listUsers()).rejects.toMatchObject({ status });
    await expect(listAdminGrants()).rejects.toMatchObject({ status });
    await expect(
      setAdminRole({
        id: String(user.id),
        username: user.username,
        role: "ADMIN",
      }),
    ).rejects.toMatchObject({ status });
    await expect(
      setAdminRole({
        id: String(user.id),
        username: user.username,
        role: "USER",
      }),
    ).rejects.toMatchObject({ status });
  }
  await denied(401);
  await uid.run(user.id, () => denied(403));
  expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual(
    user,
  );
});

test("search is case-insensitive, literal, paginated and excludes private account data", async () => {
  const prefix = randomUUID().slice(0, 8);
  const admin = await account("ADMIN", prefix + "AFox");
  const target = await account("USER", prefix + "_Fox");
  const additional: Account[] = [];
  for (let i = 0; i < 20; i++)
    additional.push(await account("USER", prefix + i));
  await uid.run(admin.id, async () => {
    const exact = await listUsers({ name: prefix + "_fox", role: "USER" });
    expect(exact.rows).toEqual([
      {
        id: String(target.id),
        username: target.username,
        avatar: "test",
        role: "USER",
        self: false,
        createdAt: target.createdAt.getTime(),
      },
    ]);
    expect((await listUsers({ name: prefix + "%" })).total).toBe(0);
    const firstPage = await listUsers({ name: prefix, role: "USER" });
    expect(firstPage.rows.map((row) => row.id)).toEqual(
      [target, ...additional.slice(0, 19)].map((user) => String(user.id)),
    );
    expect(
      await listUsers({ name: prefix, role: "USER", page: 9 }),
    ).toMatchObject({
      page: 2,
      pages: 2,
      total: 21,
      rows: [{ id: String(additional[19]!.id) }],
    });
    expect((await listUsers({ id: String(admin.id) })).rows).toMatchObject([
      { self: true, role: "ADMIN" },
    ]);
    expect(
      (await listUsers({ id: String(admin.id), role: "USER" })).total,
    ).toBe(0);
    await expect(
      listUsers({ id: "9223372036854775808" }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(listAdminGrants({ page: 0 })).rejects.toMatchObject({
      status: 400,
    });
  });
});

test("invalid role requests cannot change administrators", async () => {
  const admin = await account("ADMIN");
  const other = await account("ADMIN");
  for (const target of [admin, other]) {
    const request = {
      id: String(target.id),
      username: target.username,
      role: "INVALID",
    };
    await expect(
      uid.run(admin.id, () => setAdminRole(request)),
    ).rejects.toMatchObject({ status: 400 });
    expect(await promote(admin, target)).toEqual({ changed: false });
    expect(
      await db.user.findUniqueOrThrow({ where: { id: target.id } }),
    ).toEqual(target);
  }
  expect(await db.adminGrant.count({ where: { actorId: admin.id } })).toBe(0);
});

test("stale usernames, missing users and forged parameters cannot grant access", async () => {
  const admin = await account("ADMIN");
  const user = await account("USER");
  expect(
    (await promote(admin, { ...user, username: user.username + "x" })).error,
  ).toContain("用户名");
  expect(
    (await promote(admin, { ...user, id: 9223372036854775807n })).error,
  ).toContain("不存在");
  await uid.run(admin.id, async () => {
    const data = { id: String(user.id), username: user.username };
    for (const input of [
      { ...data, id: "0" },
      { ...data, actorId: String(admin.id) },
      { ...data, role: "INVALID" },
    ]) {
      await expect(setAdminRole(input)).rejects.toMatchObject({ status: 400 });
    }
  });
  expect(await db.adminGrant.count({ where: { actorId: admin.id } })).toBe(0);
  expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual(
    user,
  );
});

test("a new admin can grant access on the next request without changing finances or sessions", async () => {
  const admin = await account("ADMIN");
  const user = await account("USER");
  const other = await account("USER");
  const session = await db.session.create({
    data: { data: { user: { id: String(user.id) } } },
  });
  sessions.push(session.id);
  const market = await db.market.create({
    data: {
      title: "Fixture",
      description: "test",
      lockAt: new Date(Date.now() + 600000),
      createById: admin.id,
      choices: { create: [{ title: "Yes" }, { title: "No" }] },
    },
    include: { choices: true },
  });
  await db.$executeRaw`SELECT exchange_set(${user.id},${market.id},10,'mint')`;
  await db.$executeRaw`SELECT submit_order(${user.id},${market.id},${market.choices[0]!.id},'SELL',200,2,'ask')`;
  const snapshot = () =>
    db.user.findUniqueOrThrow({
      where: { id: user.id },
      include: { orders: true, positions: { orderBy: { choiceId: "asc" } } },
    });
  const before = await snapshot();
  expect(await promote(admin, user)).toEqual({ changed: true });
  expect(await snapshot()).toEqual({ ...before, role: "ADMIN" });
  await uid.run(user.id, adminPage);
  expect(await promote(user, other)).toEqual({ changed: true });
  expect(
    await db.session.findUniqueOrThrow({ where: { id: session.id } }),
  ).toEqual(session);
  const history = await uid.run(user.id, listAdminGrants);
  expect(history.rows.slice(0, 2)).toEqual([
    {
      id: expect.any(String),
      role: "ADMIN",
      actor: { id: String(user.id), username: user.username },
      target: { id: String(other.id), username: other.username },
      createdAt: expect.any(Number),
    },
    {
      id: expect.any(String),
      role: "ADMIN",
      actor: { id: String(admin.id), username: admin.username },
      target: { id: String(user.id), username: user.username },
      createdAt: expect.any(Number),
    },
  ]);
});

test("two concurrent grants and a retry produce just one record for the winner", async () => {
  const a = await account("ADMIN"),
    b = await account("ADMIN"),
    user = await account("USER");
  const results = await Promise.all([promote(a, user), promote(b, user)]);
  expect(results.filter((r) => r.changed)).toHaveLength(1);
  expect(results.filter((r) => r.changed === false)).toHaveLength(1);
  expect(await promote(a, user)).toEqual({ changed: false });
  const grants = await db.adminGrant.findMany({ where: { targetId: user.id } });
  expect(grants).toMatchObject([{ actorId: results[0].changed ? a.id : b.id }]);
  expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual({
    ...user,
    role: "ADMIN",
  });
});

test("concurrent mutual revocations leave one administrator", async () => {
  const first = await account("ADMIN");
  const second = await account("ADMIN");
  const revoke = (actor: Account, target: Account) =>
    uid.run(actor.id, () =>
      setAdminRole({
        id: String(target.id),
        username: target.username,
        role: "USER",
      }),
    );
  const results = await Promise.allSettled([
    revoke(first, second),
    revoke(second, first),
  ]);
  expect(results.filter((result) => result.status === "fulfilled")).toEqual([
    { status: "fulfilled", value: { changed: true } },
  ]);
  expect(
    results.filter((result) => result.status === "rejected"),
  ).toMatchObject([{ status: "rejected", reason: { status: 403 } }]);
  expect(
    await db.user.count({
      where: { id: { in: [first.id, second.id] }, role: "ADMIN" },
    }),
  ).toBe(1);
  expect(
    await db.adminGrant.count({
      where: { actorId: { in: [first.id, second.id] } },
    }),
  ).toBe(1);
});

test("history filters by user identity and inclusive datetime range", async () => {
  const admin = await account("ADMIN", `Actor_${randomUUID()}`);
  const target = await account("USER", `Target_${randomUUID()}`);
  const other = await account("USER", `Other_${randomUUID()}`);
  await db.adminGrant.createMany({
    data: [
      {
        actorId: admin.id,
        targetId: target.id,
        role: "ADMIN",
        createdAt: new Date("2026-01-01T15:59:59.999Z"),
      },
      {
        actorId: admin.id,
        targetId: target.id,
        role: "USER",
        createdAt: new Date("2026-01-01T16:00:00.000Z"),
      },
      {
        actorId: admin.id,
        targetId: other.id,
        role: "ADMIN",
        createdAt: new Date("2026-01-02T15:59:59.999Z"),
      },
      {
        actorId: admin.id,
        targetId: target.id,
        role: "ADMIN",
        createdAt: new Date("2026-01-02T16:00:00.000Z"),
      },
    ],
  });
  await uid.run(admin.id, async () => {
    const exact = await listAdminGrants({
      actor: String(admin.id),
      target: String(target.id),
      startAt: "2026-01-01T16:00:00.000Z",
      endAt: "2026-01-02T15:59:59.999Z",
    });
    expect(exact.total).toBe(1);
    expect(exact.rows[0]).toMatchObject({
      role: "USER",
      target: { id: String(target.id) },
    });
    const utc = await listAdminGrants({
      actor: String(admin.id),
      target: String(target.id),
      startAt: "2026-01-01T00:00:00.000Z",
      endAt: "2026-01-01T16:00:00.000Z",
    });
    expect(utc.total).toBe(2);
    const offsets = await listAdminGrants({
      actor: String(admin.id),
      target: String(target.id),
      startAt: "2026-01-02T00:00:00.000+08:00",
      endAt: "2026-01-01T08:00:00.000-08:00",
    });
    expect(offsets.total).toBe(1);
    expect(offsets.rows[0].role).toBe("USER");
    expect(
      (
        await listAdminGrants({
          target: String(target.id),
          startAt: "2026-01-02T16:00:00.000Z",
        })
      ).total,
    ).toBe(1);
    expect(
      (
        await listAdminGrants({
          actor: admin.username.toLowerCase(),
          target: target.username,
        })
      ).total,
    ).toBe(3);
    expect(
      (await listAdminGrants({ actor: "999999999999999999999999999999" }))
        .total,
    ).toBe(0);
    await expect(
      listAdminGrants({
        startAt: "2026-01-03T00:00:00.000Z",
        endAt: "2026-01-02T00:00:00.000Z",
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
});

test("admins record each role change but not unsuccessful or repeated requests", async () => {
  const admin = await account("ADMIN");
  const user = await account("USER");
  const request = {
    id: String(user.id),
    username: user.username,
    role: "USER",
  };
  expect(await promote(admin, user)).toEqual({ changed: true });
  await uid.run(admin.id, async () => {
    expect(
      (
        await setAdminRole({
          id: String(admin.id),
          username: admin.username,
          role: "USER",
        })
      ).error,
    ).toBeTruthy();
    expect(
      (await setAdminRole({ ...request, username: user.username + "x" })).error,
    ).toContain("用户名");
    expect(await setAdminRole(request)).toEqual({ changed: true });
    expect(await setAdminRole(request)).toEqual({ changed: false });
  });
  await expect(uid.run(user.id, listUsers)).rejects.toMatchObject({
    status: 403,
  });
  expect(await promote(admin, user)).toEqual({ changed: true });
  const records = await db.adminGrant.findMany({
    where: { targetId: user.id },
    orderBy: { id: "asc" },
  });
  expect(records.map(({ role }) => role)).toEqual(["ADMIN", "USER", "ADMIN"]);
  expect(records.every(({ actorId }) => actorId === admin.id)).toBe(true);
});
