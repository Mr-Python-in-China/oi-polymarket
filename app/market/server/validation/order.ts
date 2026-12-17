import "server-only";
import { z } from "zod";

export const positiveId = z.bigint().positive().max(9223372036854775807n);
export const requestKey = z.string().trim().min(1).max(128);
export const orderInput = z.object({
  eventId: positiveId,
  choiceId: positiveId,
  side: z.enum(["BUY", "SELL"]),
  price: z.number().int().min(0).max(1000),
  quantity: positiveId.max(1000000n),
  idempotencyKey: requestKey,
});
export type OrderInput = z.infer<typeof orderInput>;
