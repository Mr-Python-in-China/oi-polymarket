import "server-only";
import type { Prisma } from "~prisma/client";

import prisma from "~/db";
import { getUser } from "~/utils/getUser";

import type { Book, Market, Point, Level, Side, Standing } from "./types";
import { score, valueMarket } from "./valuation";

// Only handles and aggregate performance leave this function. Use the same
// transaction as the order book so that a fill cannot be counted twice.
async function standings(
  tx: Prisma.TransactionClient,
  markets: Market[],
  who: bigint,
): Promise<Standing[]> {
  const users = await tx.$queryRaw<
    {
      id: bigint;
      username: string;
      cash: bigint;
      initialMoney: bigint | null;
    }[]
  >`
    WITH frozen AS (
      SELECT "userId", SUM(price * "remainingQuantity") AS amount
      FROM "Order" WHERE backed AND side='BUY' AND status IN ('OPEN','PARTIALLY_FILLED')
      GROUP BY "userId"
    )
    SELECT u.id, u.username, u."initialMoney",
      (u.money + COALESCE(frozen.amount,0))::bigint AS cash
    FROM "User" u LEFT JOIN frozen ON frozen."userId"=u.id`;
  const inventory = await tx.$queryRaw<
    {
      uid: bigint;
      eid: bigint;
      quantities: Record<string, number>;
    }[]
  >`
    WITH held AS (
      SELECT "userId","choiceId",quantity FROM "Position" WHERE quantity>0
      UNION ALL
      SELECT "userId","choiceId","remainingQuantity" FROM "Order"
      WHERE backed AND side='SELL' AND status IN ('OPEN','PARTIALLY_FILLED')
    ), combined AS (
      SELECT "userId","choiceId",SUM(quantity) AS quantity FROM held GROUP BY 1,2
    )
    SELECT h."userId" AS uid,c."eventId" AS eid,
      jsonb_object_agg(h."choiceId"::text,h.quantity) AS quantities
    FROM combined h JOIN "Choice" c ON c.id=h."choiceId"
    GROUP BY 1,2`;
  const byEvent = new Map(markets.map((m) => [m.id, m]));
  const values = new Map<bigint, number>();
  for (const { uid, eid, quantities } of inventory) {
    const market = byEvent.get(String(eid));
    if (!market) continue;
    const lines = valueMarket(market, new Map(Object.entries(quantities)));
    let value = values.get(uid) ?? 0;
    for (const amount of lines.values()) value += amount;
    values.set(uid, value);
  }
  return users.map((u) =>
    score(
      u.username,
      Number(u.cash) + (values.get(u.id) ?? 0),
      u.initialMoney === null ? null : Number(u.initialMoney),
      u.id === who,
    ),
  );
}

export async function readBook(): Promise<Book> {
  const actor = await getUser();
  const who = actor?.id ?? 0n;
  // Expiry is committed independently, before the repeatable-read snapshot.
  await prisma.$executeRaw`SELECT expire_exam_orders()`;
  return prisma.$transaction(
    async (tx) => {
      const items = await tx.event.findMany({
        orderBy: { id: "desc" },
        include: {
          examPreferences: {
            where: { userId: who },
            select: { enabled: true },
          },
          choices: {
            orderBy: { id: "asc" },
            include: { positions: { where: { userId: who } } },
          },
        },
      });
      const prices = await tx.$queryRaw<
        { cid: bigint; ticks: Point[]; volume: bigint }[]
      >`
 WITH fills AS (
 SELECT o."choiceId" cid, t.id,t.price,t.quantity,t."createdAt",
 row_number() OVER(PARTITION BY o."choiceId" ORDER BY t.id DESC) AS rn
 FROM "Trade" t JOIN "Order" o ON o.id=t."makerOrderId")
 SELECT cid,jsonb_agg(jsonb_build_array((extract(epoch from "createdAt")*1000)::bigint,price) ORDER BY id)
 FILTER(WHERE rn<=240) ticks,sum(price*quantity)::bigint volume FROM fills GROUP BY cid`;
      const quotes = await tx.$queryRaw<
        { cid: bigint; side: Side; price: number; qty: bigint }[]
      >`
 SELECT "choiceId" cid,side::text side,price,sum("remainingQuantity")::bigint qty FROM "Order"
 WHERE status IN ('OPEN','PARTIALLY_FILLED') GROUP BY "choiceId",side,price ORDER BY price`;
      const grouped = new Map<bigint, Level[]>();
      for (const q of quotes) {
        const levels = grouped.get(q.cid) ?? [];
        levels.push([q.side, Number(q.price), Number(q.qty)]);
        grouped.set(q.cid, levels);
      }
      const history = new Map(prices.map((p) => [p.cid, p]));
      const markets = items.map((e) => ({
        id: String(e.id),
        title: e.title,
        description: e.description,
        category: e.category,
        deadline: e.lockAt.getTime(),
        examAt: e.examAt?.getTime() ?? null,
        autoCancel: e.examPreferences[0]?.enabled ?? null,
        winner: e.winnerId?.toString() ?? null,
        volume: e.choices.reduce(
          (n, c) => n + Number(history.get(c.id)?.volume ?? 0n),
          0,
        ),
        choices: e.choices.map((c) => {
          const ticks = history.get(c.id)?.ticks ?? [];
          return {
            id: String(c.id),
            title: c.title,
            price: e.winnerId
              ? e.winnerId === c.id
                ? 1000
                : 0
              : (ticks.at(-1)?.[1] ?? null),
            history: ticks,
            held: Number(c.positions[0]?.quantity ?? 0),
            levels: grouped.get(c.id) ?? [],
          };
        }),
      }));
      const user = actor
        ? await tx.user.findUnique({ where: { id: who } })
        : null;
      const rows = user
        ? await tx.order.findMany({
            where: { userId: who },
            orderBy: { id: "desc" },
          })
        : [];
      return {
        markets,
        standings: user ? await standings(tx, markets, who) : [],
        viewer: user
          ? {
              name: user.username,
              autoCancel: user.autoCancel,
              admin: user.role === "ADMIN",
              balance: Number(user.money),
            }
          : null,
        orders: rows.map((o) => ({
          id: String(o.id),
          event: String(o.eventId),
          choice: String(o.choiceId),
          side: o.side,
          price: o.price,
          quantity: Number(o.quantity),
          remaining: Number(o.remainingQuantity),
          state: o.status,
          examCancelled: o.examCancelled,
          time: o.createdAt.getTime(),
        })),
        now: Date.now(),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
