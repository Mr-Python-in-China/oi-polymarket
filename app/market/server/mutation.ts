import "server-only";
import type { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import { normalizeMarketCommand } from "~/market/commands";
import { readBook } from "~/market/postgres";
import type { MutationResult } from "~/market/types";

import { invalidCommand } from "./validation";

export type MarketActor = NonNullable<Awaited<ReturnType<typeof getUser>>>;

const errors = {
  "Market not found": "找不到市场",
  "Settlement required": "仅全部结算后才可隐藏市场",
  "Invalid market edit": "请检查市场类型及选项归属",
  "Duplicate subject": "同组判断项标题不能重复",
  "Insufficient balance": "可用金牌不足",
  "Insufficient holdings": "可用持仓不足",
  closed: "已截止，无法下单",
  "Exam already started": "已开考或没有设置开考时间",
  "Invalid numeric result": "结算结果不在有效范围内",
  "Expected numeric settlement": "此市场须按数值结算",
  "Still open": "截止后才可结算",
  "Permission denied": "没有操作权限",
  "Already settled": "该市场已结算",
  "already filled": "订单已全部成交",
  Idempotency: "请求已处理，请刷新后再试",
};

export async function runMutation<
  Schema extends z.ZodType,
  Success extends { message: string },
>(
  schema: Schema,
  input: unknown,
  apply: (
    command: z.output<Schema>,
    actor: MarketActor,
  ) => Promise<Success | { error: string }>,
  includeHidden = false,
): Promise<MutationResult<Success>> {
  const actor = await getUser();
  if (!actor) return { error: "请先登录" };
  const parsed = schema.safeParse(normalizeMarketCommand(input));
  if (!parsed.success) return invalidCommand;
  let result: Success | { error: string };
  try {
    result = await apply(parsed.data, actor);
  } catch (error) {
    const message = String(error);
    const expected = Object.entries(errors).find(([pattern]) =>
      message.includes(pattern),
    )?.[1];
    if (expected) return { error: expected };
    return { uncertain: true, error: "未收到确认，请先核对操作结果" };
  }
  if (!("message" in result)) return result;
  const committed = {
    ...result,
    committed: true as const,
  };
  try {
    return { ...committed, book: await readBook(includeHidden) };
  } catch {
    return committed;
  }
}
