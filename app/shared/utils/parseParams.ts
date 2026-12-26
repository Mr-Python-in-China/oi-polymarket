import type { z } from "zod";

export default function parseParams<Schema extends z.ZodType>(
  schema: Schema,
  data: unknown,
) {
  const parsed = schema.safeParse(data);
  if (!parsed.success)
    throw new Response("Invalid parameters", { status: 400 });
  return parsed.data;
}
