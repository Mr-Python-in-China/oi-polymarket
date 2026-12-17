import "server-only";
import prisma from "~/db";

import { orderMessage } from "../messages";

export async function readReceipt(userId: bigint, key: string) {
  const order = await prisma.order.findUnique({
    where: {
      userId_idempotencyKey: { userId, idempotencyKey: key },
    },
    select: { id: true, status: true },
  });
  if (order)
    return {
      found: true,
      message: "订单 #" + order.id + " · " + orderMessage(order.status),
    };
  const prior = await prisma.marketRequest.findUnique({
    where: { userId_requestKey: { userId, requestKey: key } },
  });
  return prior
    ? { found: true, message: "原操作已完成，请刷新查看" }
    : { found: false };
}
