import "server-only";
import type { Order as DatabaseOrder } from "~prisma/client";

import prisma from "~/db";
import type { Order } from "~/market/contracts/book";

export function orderRow(o: DatabaseOrder): Order {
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
