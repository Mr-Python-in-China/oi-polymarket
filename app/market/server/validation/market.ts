import "server-only";
import { z } from "zod";

import type { Action } from "~/market/contracts/market";
import { categories } from "~/market/domain/markets";
import { validBounds, validValue } from "~/market/domain/numeric";

import { orderInput, positiveId, requestKey as key } from "./order";

const id = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(positiveId);
const amount = z.number().int().positive().max(1000000);
export const marketRequest = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("manage") }),
  z.strictObject({
    kind: z.literal("edit"),
    event: id,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
    subject: z.string().trim().min(1).max(60).optional(),
    choices: z
      .array(z.strictObject({ id, title: z.string().trim().min(1).max(60) }))
      .min(2)
      .max(16)
      .refine(
        (items) =>
          new Set(items.map((item) => item.id)).size === items.length &&
          new Set(items.map((item) => item.title)).size === items.length,
      ),
  }),
  z.strictObject({
    kind: z.literal("setHidden"),
    event: id,
    hidden: z.boolean(),
  }),
  z.object({ kind: z.literal("receipt"), key }),
  z.object({ kind: z.literal("standings") }),
  z.object({
    kind: z.literal("history"),
    event: id.optional(),
    before: id.optional(),
  }),
  z.object({
    kind: z.literal("order"),
    event: id,
    choice: id,
    side: orderInput.shape.side,
    price: orderInput.shape.price,
    quantity: amount,
    key,
  }),
  z.object({ kind: z.literal("cancel"), id }),
  z.object({ kind: z.literal("cancelAll"), event: id, key }),
  z.object({
    kind: z.literal("preference"),
    event: id.optional(),
    enabled: z.boolean().nullable(),
  }),
  z.object({
    kind: z.literal("set"),
    event: id,
    quantity: z.number().int().min(-1000000).max(1000000).refine(Boolean),
    key,
  }),
  z.object({ kind: z.literal("settle"), event: id, choice: id }),
  z.object({
    kind: z.literal("resolveValue"),
    event: id,
    value: z.number().refine(validValue),
  }),
  z.object({
    kind: z.literal("create"),
    structure: z.enum(["single", "independent", "numeric"]).optional(),
    bounds: z
      .object({
        min: z.number(),
        max: z.number(),
        unit: z.string().trim().min(1).max(8),
      })
      .refine(validBounds)
      .optional(),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
    category: z.enum(categories),
    examAt: z.number().int().positive().max(8640000000000000).optional(),
    deadline: z.number().int().min(1).max(8640000000000000),
    choices: z
      .array(z.string().trim().min(1).max(60))
      .min(2)
      .max(16)
      .refine((a) => new Set(a).size === a.length),
    key,
  }),
]);

export type MarketRequest = z.infer<typeof marketRequest>;
export type Command<K extends Action["kind"] = Action["kind"]> = Extract<
  MarketRequest,
  { kind: K }
>;
