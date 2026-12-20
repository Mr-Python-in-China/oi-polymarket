"use server";

import { z } from "zod";
import { submitOrder as submitOrderQuery } from "~prisma/sql";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";

const positiveId = z.bigint().positive().max(9223372036854775807n);
const dataZ = z.object({
  marketId: positiveId,
  choiceId: positiveId,
  side: z.enum(["BUY", "SELL"]),
  price: z.number().int().min(0).max(1000),
  quantity: positiveId.max(1000000n),
  idempotencyKey: z.string().trim().min(1).max(128),
});

export default async function submitOrder(unsafeData: unknown) {
  const user = await getUser();
  if (!user) throw new Error("Permission denied");
  const data = dataZ.parse(unsafeData);
  const [order] = await prisma.$queryRawTyped(
    submitOrderQuery(
      user.id,
      data.marketId,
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
