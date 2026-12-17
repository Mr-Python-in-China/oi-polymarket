import "server-only";
import { submitOrder as submitOrderQuery } from "~prisma/sql";

import prisma from "~/db";

import { orderMessage } from "../messages";
import type { Command } from "../validation/market";
import type { OrderInput } from "../validation/order";

export async function placeOrder(userId: bigint, data: OrderInput) {
  const [order] = await prisma.$queryRawTyped(
    submitOrderQuery(
      userId,
      data.eventId,
      data.choiceId,
      data.side,
      data.price,
      data.quantity,
      data.idempotencyKey,
    ),
  );
  if (!order) throw new Error("Order submission failed");
  return order;
}

type Trade = Command<"order" | "cancel" | "cancelAll" | "set" | "preference">;
export async function trade(userId: bigint, c: Trade) {
  switch (c.kind) {
    case "order": {
      const order = await placeOrder(userId, {
        eventId: c.event,
        choiceId: c.choice,
        price: c.price,
        side: c.side,
        quantity: BigInt(c.quantity),
        idempotencyKey: c.key,
      });
      return { message: orderMessage(order.status) };
    }
    case "preference":
      if (!c.event && c.enabled === null) return { error: "请选择默认设置" };
      await prisma.$executeRaw`SELECT set_exam_preference(${userId},${c.event ?? null}::bigint,${c.enabled}::boolean)`;
      return { message: "开考撤单设置已保存" };
    case "cancelAll": {
      const [row] = await prisma.$queryRaw<
        { n: number }[]
      >`SELECT cancel_event_orders(${userId},${c.event},${c.key}) AS n`;
      return { message: "已撤销本市场的 " + row.n + " 笔挂单" };
    }
    case "cancel":
      await prisma.$executeRaw`SELECT cancel_order(${userId},${c.id})`;
      return { message: "已撤单，冻结资产已返还" };
    case "set":
      await prisma.$executeRaw`SELECT exchange_set(${userId},${c.event},${BigInt(c.quantity)},${c.key})`;
      return {
        message: c.quantity > 0 ? "已获得全套份额" : "已合并份额，金牌已返还",
      };
  }
}
