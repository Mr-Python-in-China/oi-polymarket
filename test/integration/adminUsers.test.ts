import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, afterEach, expect, test, vi } from "vitest";

import {
  listAdminGrants,
  listUsers,
  grantAdmin,
} from "../../app/admin/server/adminUsers";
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
    grantAdmin({ id: String(target.id), username: target.username }),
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
      grantAdmin({ id: String(user.id), username: user.username }),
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
  for (let i = 0; i < 20; i++) await account("USER", prefix + i);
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
    expect((await listUsers({ name: prefix, role: "USER" })).rows).toHaveLength(
      20,
    );
    expect(
      await listUsers({ name: prefix, role: "USER", page: 9 }),
    ).toMatchObject({ page: 2, pages: 2, total: 21, rows: exact.rows });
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

test("admins cannot demote themselves or one another, even with a forged role", async () => {
  const admin = await account("ADMIN");
  const other = await account("ADMIN");
  for (const target of [admin, other]) {
    const request = {
      id: String(target.id),
      username: target.username,
      role: "USER",
    };
    const result = await uid.run(admin.id, () => grantAdmin(request));
    expect(result.error).toBeTruthy();
    expect(await promote(admin, target)).toEqual({ granted: false });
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
      { ...data, role: "ADMIN" },
      { ...data, role: "USER" },
    ]) {
      expect((await grantAdmin(input)).error).toBeTruthy();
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
  expect(await promote(admin, user)).toEqual({ granted: true });
  expect(await snapshot()).toEqual({ ...before, role: "ADMIN" });
  await uid.run(user.id, adminPage);
  expect(await promote(user, other)).toEqual({ granted: true });
  expect(
    await db.session.findUniqueOrThrow({ where: { id: session.id } }),
  ).toEqual(session);
  const history = await uid.run(user.id, listAdminGrants);
  expect(history.rows.slice(0, 2)).toEqual([
    {
      actor: { id: String(user.id), username: user.username },
      target: { id: String(other.id), username: other.username },
      createdAt: expect.any(Number),
    },
    {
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
  expect(results.filter((r) => r.granted)).toHaveLength(1);
  expect(results.filter((r) => r.granted === false)).toHaveLength(1);
  expect(await promote(a, user)).toEqual({ granted: false });
  const grants = await db.adminGrant.findMany({ where: { targetId: user.id } });
  expect(grants).toMatchObject([{ actorId: results[0].granted ? a.id : b.id }]);
  expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual({
    ...user,
    role: "ADMIN",
  });
});

test("a failed audit insert rolls the promotion back", async () => {
  const admin = await account("ADMIN"),
    user = await account("USER");
  // Seed a conflicting record so the database rejects the next insert.
  await db.adminGrant.create({
    data: { actorId: admin.id, targetId: user.id },
  });
  await expect(promote(admin, user)).rejects.toMatchObject({ code: "P2002" });
  expect(await db.user.findUniqueOrThrow({ where: { id: user.id } })).toEqual(
    user,
  );
});
