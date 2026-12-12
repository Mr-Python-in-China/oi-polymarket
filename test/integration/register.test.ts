import { randomUUID } from "node:crypto";

import { PrismaPg } from "@prisma/adapter-pg";
import { test, expect } from "vitest";

import { PrismaClient } from "../../prisma/generated/client";
import { register } from "../../prisma/generated/sql";
const url = process.env.TEST_DATABASE_URL;
if (!url || url === process.env.DATABASE_URL)
  throw Error("Dedicated test database required");
test("registers a verified profile and credits the initial balance only once", async () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const marker = new Error("end registration test");
  try {
    await expect(
      db.$transaction(async (tx) => {
        const sub = Array.from(randomUUID().replaceAll("-", ""), (d) =>
          parseInt(d, 16).toString(2).padStart(4, "0"),
        )
          .join("")
          .repeat(2);
        const username = randomUUID();
        const first = (await tx.user.count()) === 0;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(21086)`;
        const [row] = await tx.$queryRawTyped(
          register(username, "https://example.org/photo", sub, 35200000n),
        );
        const u = await tx.user.findUniqueOrThrow({ where: { id: row.id } });
        expect(u).toMatchObject({
          username,
          codeforcesSub: sub,
          money: 35200000n,
          initialMoney: 35200000n,
          role: first ? "ADMIN" : "USER",
        });
        const [again] = await tx.$queryRawTyped(
          register(username, "https://example.org/photo", sub, 90000000n),
        );
        expect(again.id).toBe(u.id);
        expect(
          await tx.user.findUniqueOrThrow({ where: { id: u.id } }),
        ).toMatchObject({ money: 35200000n, initialMoney: 35200000n });
        throw marker;
      }),
    ).rejects.toBe(marker);
  } finally {
    await db.$disconnect();
  }
});
