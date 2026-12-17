import "server-only";
import type { Order as DatabaseOrder } from "~prisma/client";

import prisma from "~/db";
import type {
  Book,
  Market,
  Point,
  Level,
  Side,
  Standing,
} from "~/market/contracts/book";
import { payout } from "~/market/domain/numeric";
import { score } from "~/market/domain/standings";
import { getUser } from "~/utils/getUser";

// One statement gives the board a consistent snapshot. It is not part of
// the public market feed, and no other user's individual orders leave SQL.
export async function readStandings(who: bigint): Promise<Standing[]> {
  const rows = await prisma.$queryRaw<
    {
      id: bigint;
      username: string;
      cash: bigint;
      initialMoney: bigint | null;
      profit: bigint;
    }[]
  >`
 WITH frozen AS (
  SELECT "userId", SUM(price * "remainingQuantity") AS amount
  FROM "Order" WHERE backed AND side='BUY' AND status IN ('OPEN','PARTIALLY_FILLED') GROUP BY 1
 ), earned AS (
  SELECT "userId", SUM(amount) AS amount FROM "SettlementProfit" GROUP BY 1
 )
 SELECT u.id,u.username,u."initialMoney",(u.money+COALESCE(f.amount,0))::bigint AS cash,
 COALESCE(p.amount,0)::bigint AS profit FROM "User" u
 LEFT JOIN frozen f ON f."userId"=u.id LEFT JOIN earned p ON p."userId"=u.id`;
  return rows.map((u) =>
    score(
      u.username,
      Number(u.cash),
      Number(u.profit),
      u.initialMoney === null ? null : Number(u.initialMoney),
      u.id === who,
    ),
  );
}

function orderRow(o: DatabaseOrder) {
  return {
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
  };
}
export async function readHistory(
  userId: bigint,
  eventId?: bigint,
  before?: bigint,
) {
  const rows = await prisma.order.findMany({
    where: {
      userId,
      eventId,
      id: before ? { lt: before } : undefined,
      status: { in: ["FILLED", "CANCELLED"] },
    },
    orderBy: { id: "desc" },
    take: 51,
  });
  return { history: rows.slice(0, 50).map(orderRow), more: rows.length > 50 };
}
export async function readBook(includeHidden = false): Promise<Book> {
  const actor = await getUser();
  if (includeHidden && actor?.role !== "ADMIN")
    throw new Error("Permission denied");
  const who = actor?.id ?? 0n;
  // Expiry is committed independently, before the repeatable-read snapshot.
  await prisma.$executeRaw`SELECT expire_exam_orders()`;
  return prisma.$transaction(
    async (tx) => {
      const items = await tx.event.findMany({
        where: includeHidden ? undefined : { hidden: false },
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
 SELECT c.id cid,c."tradedVolume" volume,p.ticks FROM "Choice" c
 CROSS JOIN LATERAL (
   SELECT coalesce(jsonb_agg(jsonb_build_array((extract(epoch from r."createdAt")*1000)::bigint,r.price)
     ORDER BY r.id),'[]'::jsonb) ticks
   FROM (SELECT id,price,"createdAt" FROM "Trade" WHERE "choiceId"=c.id ORDER BY id DESC LIMIT 240) r
 ) p`;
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
      const markets: Market[] = items.map((e) => {
        const numeric =
          e.valueMin == null || e.valueMax == null || !e.valueUnit
            ? undefined
            : {
                min: e.valueMin / 100,
                max: e.valueMax / 100,
                unit: e.valueUnit,
                result: e.valueResult === null ? null : e.valueResult / 100,
              };
        const paid =
          numeric?.result != null ? payout(numeric, numeric.result) : null;
        return {
          numeric,
          family:
            e.seriesId && e.seriesTitle && e.subject
              ? { id: e.seriesId, title: e.seriesTitle, option: e.subject }
              : undefined,
          id: String(e.id),
          hidden: e.hidden,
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
              role: c.role,
              price: paid
                ? paid[c.role === "HIGH" ? 0 : 1]
                : e.winnerId
                  ? e.winnerId === c.id
                    ? 1000
                    : 0
                  : (ticks.at(-1)?.[1] ?? null),
              history: ticks,
              held: Number(c.positions[0]?.quantity ?? 0),
              levels: grouped.get(c.id) ?? [],
            };
          }),
          settledAt: e.settledAt,
        };
      });
      const user = actor
        ? await tx.user.findUnique({ where: { id: who } })
        : null;
      const rows = user
        ? await tx.order.findMany({
            where: {
              userId: who,
              status: { in: ["OPEN", "PARTIALLY_FILLED"] },
            },
            orderBy: { id: "desc" },
          })
        : [];
      return {
        markets,
        standings: [],
        viewer: user
          ? {
              name: user.username,
              autoCancel: user.autoCancel,
              admin: user.role === "ADMIN",
              balance: Number(user.money),
            }
          : null,
        orders: rows.map(orderRow),
        now: Date.now(),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
