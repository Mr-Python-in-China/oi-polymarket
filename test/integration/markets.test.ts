import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, describe, expect, it, vi } from "vitest";

import createMarket from "../../app/market/server/createMarket";
import listMarkets from "../../app/market/server/listMarkets";
import { PrismaClient, type Prisma } from "../../prisma/generated/client";

const context = vi.hoisted(() => ({
  database: undefined as unknown as Prisma.TransactionClient,
  actor: undefined as { id: bigint; role: string } | undefined,
}));

vi.mock("~/db", () => ({
  get default() {
    return context.database;
  },
}));
vi.mock("~/auth/server/getUser", () => ({
  getUser: async () => context.actor,
}));

const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString)
  throw new Error(
    "TEST_DATABASE_URL must point to a migrated, dedicated test database",
  );
if (connectionString === process.env.DATABASE_URL)
  throw new Error("TEST_DATABASE_URL must differ from DATABASE_URL");

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});
const rollback = new Error("Rollback test transaction");

afterAll(async () => {
  await prisma.$disconnect();
});

describe("market persistence", () => {
  it("persists choices and paginates real PostgreSQL records without duplicates", async () => {
    await expect(
      prisma.$transaction(
        async (database) => {
          context.database = database;
          const actor = await database.user.create({
            data: {
              username: `vitest-${randomUUID()}`,
              avatar: "https://example.com/avatar.png",
              codeforcesSub: randomUUID()
                .replaceAll("-", "")
                .split("")
                .map((digit) =>
                  parseInt(digit, 16).toString(2).padStart(4, "0"),
                )
                .join("")
                .padEnd(256, "0"),
              money: BigInt(1e7),
              role: "ADMIN",
            },
          });
          context.actor = actor;
          const prefix = `vitest-${randomUUID()}`;
          for (const title of ["first", "second", "third"]) {
            await createMarket({
              title: `${prefix}-${title}`,
              description: "Integration fixture",
              lockAt: "2030-01-01T00:00:00Z",
              choices: [{ title: "Yes" }, { title: "No" }],
            });
          }
          const created = await database.market.findMany({
            where: { createById: actor.id },
            orderBy: { id: "desc" },
          });
          expect(created).toHaveLength(3);
          expect(created[0]).toMatchObject({
            title: `${prefix}-third`,
            lockAt: new Date("2030-01-01T00:00:00Z"),
            hidden: false,
          });
          const first = await listMarkets(undefined, 2);
          expect(first.markets.map((market) => market.id)).toEqual(
            created.slice(0, 2).map((market) => market.id),
          );
          expect(first.hasMore).toBe(true);
          expect(first.markets[0]?.choices).toEqual([
            { title: "Yes", lastPrice: null },
            { title: "No", lastPrice: null },
          ]);
          const next = await listMarkets(first.markets[1]!.id, 1);
          expect(next.markets[0]?.id).toBe(created[2]?.id);
          const ordinary = created[0]!;
          await database.$executeRawUnsafe("SAVEPOINT visibility_check");
          await expect(
            database.market.update({
              where: { id: ordinary.id },
              data: { hidden: true },
            }),
          ).rejects.toThrow("hidden_requires_settlement");
          await database.$executeRawUnsafe(
            "ROLLBACK TO SAVEPOINT visibility_check",
          );
          const winner = await database.choice.findFirstOrThrow({
            where: { marketId: ordinary.id },
          });
          const hidden = await database.market.update({
            where: { id: ordinary.id },
            data: { winnerId: winner.id, settledAt: new Date(), hidden: true },
          });
          expect(hidden.hidden).toBe(true);
          const restored = await database.market.update({
            where: { id: ordinary.id },
            data: { hidden: false },
          });
          expect(restored.hidden).toBe(false);
          expect(restored.winnerId).toBe(winner.id);
          expect(restored.settledAt).toEqual(hidden.settledAt);
          const numeric = await database.market.create({
            data: {
              title: `${prefix}-numeric`,
              description: "Numeric visibility fixture",
              lockAt: new Date("2030-01-01T00:00:00Z"),
              createById: actor.id,
              valueMin: 0,
              valueMax: 100,
              valueUnit: "points",
              choices: {
                create: [
                  { title: "High", role: "HIGH" },
                  { title: "Low", role: "LOW" },
                ],
              },
            },
          });
          expect(numeric.hidden).toBe(false);
          await database.$executeRawUnsafe(
            "SAVEPOINT numeric_visibility_check",
          );
          await expect(
            database.market.update({
              where: { id: numeric.id },
              data: { hidden: true },
            }),
          ).rejects.toThrow("hidden_requires_settlement");
          await database.$executeRawUnsafe(
            "ROLLBACK TO SAVEPOINT numeric_visibility_check",
          );
          expect(
            await database.market.update({
              where: { id: numeric.id },
              data: { valueResult: 0, settledAt: new Date(), hidden: true },
            }),
          ).toMatchObject({ hidden: true, valueResult: 0, winnerId: null });
          const count = await database.market.count();
          context.actor = undefined;
          await expect(createMarket({})).rejects.toThrow("Permission denied");
          expect(await database.market.count()).toBe(count);
          throw rollback;
        },
        { timeout: 10000 },
      ),
    ).rejects.toBe(rollback);
  });
});
