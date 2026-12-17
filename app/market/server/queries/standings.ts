import "server-only";
import prisma from "~/db";
import type { Standing } from "~/market/contracts/book";
import { score } from "~/market/domain/standings";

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
