"use server";

import prisma from "~/db";

export default async function listMarkets(
  cursor: bigint | undefined,
  limits: number = 64,
) {
  if (
    (typeof cursor !== "bigint" && typeof cursor !== "undefined") ||
    typeof limits !== "number" ||
    !Number.isInteger(limits) ||
    limits <= 0
  )
    throw new TypeError("Invalid arguments");
  if (limits > 64)
    throw new RangeError("limits must be less than or equal to 64");
  const res = await prisma.market.findMany({
    where: { hidden: false },
    cursor: cursor ? { id: cursor } : undefined,
    skip: cursor ? 1 : 0,
    take: limits + 1,
    orderBy: { id: "desc" },
    select: {
      id: true,
      title: true,
      lockAt: true,
      choices: {
        select: {
          id: true,
          title: true,
        },
        orderBy: { id: "asc" },
      },
    },
  });
  const ids = res.flatMap((e) => e.choices.map((c) => c.id));
  const ticks = ids.length
    ? await prisma.$queryRaw<
        { id: bigint; price: number }[]
      >`SELECT DISTINCT ON (o."choiceId") o."choiceId" id, t.price FROM "Trade" t JOIN "Order" o ON o.id=t."makerOrderId" WHERE o."choiceId"=ANY(${ids}::bigint[]) ORDER BY o."choiceId", t.id DESC`
    : [];
  const latest = new Map(ticks.map((t) => [t.id, t.price]));
  return {
    markets: res.slice(0, limits).map((x) => ({
      ...x,
      choices: x.choices.map((y) => ({
        title: y.title,
        lastPrice: latest.get(y.id) ?? null,
      })),
    })),
    hasMore: res.length > limits,
  };
}
