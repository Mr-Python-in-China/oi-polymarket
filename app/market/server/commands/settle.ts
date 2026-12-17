import "server-only";
import prisma from "~/db";
import { toCents } from "~/market/domain/numeric";

import type { Command } from "../validation/market";

export async function settleMarket(
  userId: bigint,
  c: Command<"resolveValue" | "settle">,
) {
  if (c.kind === "resolveValue") {
    await prisma.$executeRaw`SELECT settle_numeric(${userId},${c.event},${toCents(c.value)}::integer)`;
    return { message: "数值结果已结算" };
  }
  await prisma.$executeRaw`SELECT settle_event(${userId},${c.event},${c.choice})`;
  return { message: "市场已结算" };
}
