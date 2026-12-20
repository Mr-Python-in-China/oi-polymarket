"use server";

import { z } from "zod";

import prisma from "~/db";
import { orderMessage } from "~/market/commands";

import { runMutation } from "./mutation";
import submitOrder from "./submitOrder";
import { id, key } from "./validation";

const amount = z.number().int().positive().max(1000000);
const order = z.object({
  marketId: id,
  choice: id,
  side: z.enum(["BUY", "SELL"]),
  price: z.number().int().min(0).max(1000),
  quantity: amount,
  key,
});

const preference = z.object({
  marketId: id.optional(),
  enabled: z.boolean().nullable(),
});

const cancelAll = z.object({ marketId: id, key });

const cancel = z.object({ id });

const set = z.object({
  marketId: id,
  quantity: z.number().int().min(-1000000).max(1000000).refine(Boolean),
  key,
});

export async function placeMarketOrder(input: unknown) {
  return runMutation(order, input, async (c) => {
    const order = await submitOrder({
      marketId: c.marketId,
      choiceId: c.choice,
      price: c.price,
      side: c.side,
      quantity: BigInt(c.quantity),
      idempotencyKey: c.key,
    });
    return { message: orderMessage(order.status) };
  });
}

export async function setMarketPreference(input: unknown) {
  return runMutation(preference, input, async (c, user) => {
    if (!c.marketId && c.enabled === null) return { error: "请选择默认设置" };
    await prisma.$executeRaw`SELECT set_exam_preference(${user.id},${c.marketId ?? null}::bigint,${c.enabled}::boolean)`;
    return { message: "开考撤单设置已保存" };
  });
}

export async function cancelMarketOrders(input: unknown) {
  return runMutation(cancelAll, input, async (c, user) => {
    const [row] = await prisma.$queryRaw<
      { n: number }[]
    >`SELECT cancel_market_orders(${user.id},${c.marketId},${c.key}) AS n`;
    return { message: "已撤销本市场的 " + row.n + " 笔挂单" };
  });
}

export async function cancelMarketOrder(input: unknown) {
  return runMutation(cancel, input, async (c, user) => {
    await prisma.$executeRaw`SELECT cancel_order(${user.id},${c.id})`;
    return { message: "已撤单，冻结资产已返还" };
  });
}

export async function exchangeMarketShares(input: unknown) {
  return runMutation(set, input, async (c, user) => {
    await prisma.$executeRaw`SELECT exchange_set(${user.id},${c.marketId},${BigInt(c.quantity)},${c.key})`;
    return {
      message: c.quantity > 0 ? "已获得全套份额" : "已合并份额，金牌已返还",
    };
  });
}
