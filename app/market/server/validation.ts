import { z } from "zod";

export const id = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
export const key = z.string().trim().min(1).max(128);
export const invalidCommand = { error: "请检查选项、价格和数量，选项不能重复" };
