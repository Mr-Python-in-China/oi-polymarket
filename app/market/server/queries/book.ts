import "server-only";
import prisma from "~/db";
import type { Book, Market, Point, Level, Side } from "~/market/contracts/book";
import { payout } from "~/market/domain/numeric";
import { getUser } from "~/utils/getUser";

import { orderRow } from "./orders";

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
