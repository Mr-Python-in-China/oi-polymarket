"use server";

import { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";
import { orderMessage } from "~/market/commands";
import { readBook, readHistory, readStandings } from "~/market/postgres";

import { id, invalidCommand, key } from "./validation";

export async function getMarketBook() {
  return readBook();
}

export async function getManagedMarkets() {
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  if (user.role !== "ADMIN") return { error: "仅管理员可以管理市场" };
  return { book: await readBook(true) };
}

export async function getMarketStandings() {
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  return { standings: await readStandings(user.id) };
}

const history = z.object({ marketId: id.optional(), before: id.optional() });

export async function getMarketHistory(input: unknown) {
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  const parsed = history.safeParse(input);
  if (!parsed.success) return invalidCommand;
  return readHistory(user.id, parsed.data.marketId, parsed.data.before);
}

export async function getMarketReceipt(input: unknown) {
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  const parsed = key.safeParse(input);
  if (!parsed.success) return invalidCommand;
  const order = await prisma.order.findUnique({
    where: {
      userId_idempotencyKey: { userId: user.id, idempotencyKey: parsed.data },
    },
    select: { id: true, status: true },
  });
  if (order)
    return {
      found: true as const,
      message: "订单 #" + order.id + " · " + orderMessage(order.status),
    };
  const prior = await prisma.marketRequest.findUnique({
    where: { userId_requestKey: { userId: user.id, requestKey: parsed.data } },
  });
  return prior
    ? { found: true as const, message: "原操作已完成，请刷新查看" }
    : { found: false as const };
}
