import "server-only";
import prisma from "~/db";
import { getUser } from "~/utils/getUser";

import type { Book, Point, Level, Side } from "./types";

// Return aggregated quotes, never other people's orders or identity information.
export async function readBook(): Promise<Book> {
  const actor = await getUser();
  const who = actor?.id ?? 0n;
  return prisma.$transaction(
    async (tx) => {
      const items = await tx.event.findMany({
        orderBy: { id: "desc" },
        include: {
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
        viewer: user
          ? {
              name: user.username,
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
          time: o.createdAt.getTime(),
        })),
        now: Date.now(),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}
