"use server";
import { z } from "zod";

import prisma from "~/db";
import { readBook } from "~/market/postgres";
import { type ResponseData, categories } from "~/market/types";
import { getUser } from "~/utils/getUser";

import submitOrder from "./submitOrder";

const id = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
const key = z.string().trim().min(1).max(128);
const amount = z.number().int().positive().max(1000000);
const command = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("order"),
    event: id,
    choice: id,
    side: z.enum(["BUY", "SELL"]),
    price: z.number().int().min(0).max(1000),
    quantity: amount,
    key,
  }),
  z.object({ kind: z.literal("cancel"), id }),
  z.object({
    kind: z.literal("set"),
    event: id,
    quantity: z.number().int().min(-1000000).max(1000000).refine(Boolean),
    key,
  }),
  z.object({ kind: z.literal("settle"), event: id, choice: id }),
  z.object({
    kind: z.literal("create"),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
    category: z.enum(categories),
    deadline: z.number().int().min(1).max(8640000000000000),
    choices: z
      .array(z.string().trim().min(1).max(60))
      .min(2)
      .max(16)
      .refine((a) => new Set(a).size === a.length),
    key,
  }),
]);
export async function marketAction(raw?: unknown): Promise<ResponseData> {
  if (raw == null) return { book: await readBook() };
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  const parsed = command.safeParse(raw);
  if (!parsed.success) return { error: "请检查选项、价格和数量，选项不能重复" };
  const c = parsed.data;
  let created: string | undefined,
    message = "操作成功";
  try {
    switch (c.kind) {
      case "order": {
        const order = await submitOrder({
          eventId: c.event,
          choiceId: c.choice,
          price: c.price,
          side: c.side,
          quantity: BigInt(c.quantity),
          idempotencyKey: c.key,
        });
        message =
          order.status === "FILLED"
            ? "全部成交"
            : order.status === "PARTIALLY_FILLED"
              ? "已部分成交，其余份额已挂单"
              : "挂单成功";
        break;
      }
      case "cancel":
        await prisma.$executeRaw`SELECT cancel_order(${user.id},${c.id})`;
        message = "已撤单，冻结资产已返还";
        break;
      case "set":
        await prisma.$executeRaw`SELECT exchange_set(${user.id},${c.event},${BigInt(c.quantity)},${c.key})`;
        message = c.quantity > 0 ? "已获得全套份额" : "已合并份额，金牌已返还";
        break;
      case "settle":
        if (user.role !== "ADMIN") return { error: "仅管理员可以结算" };
        await prisma.$executeRaw`SELECT settle_event(${user.id},${c.event},${c.choice})`;
        message = "市场已结算";
        break;
      case "create": {
        if (user.role !== "ADMIN") return { error: "仅管理员可以创建市场" };
        if (c.deadline <= Date.now())
          return { error: "截止时间须晚于当前时间" };
        created = await prisma.$transaction(async (tx) => {
          const where = {
            userId_requestKey: { userId: user.id, requestKey: c.key },
          };
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"create:" + user.id + ":" + c.key},0))`;
          const prior = await tx.marketRequest.findUnique({ where });
          const spec = JSON.stringify(c);
          if (prior) {
            const payload = z
              .object({ spec: z.string(), id: z.string() })
              .safeParse(prior.payload);
            if (!payload.success || payload.data.spec !== spec)
              throw new Error("Idempotency key reused");
            return payload.data.id;
          }
          const event = await tx.event.create({
            data: {
              title: c.title,
              description: c.description,
              category: c.category,
              lockAt: new Date(c.deadline),
              createById: user.id,
              choices: { create: c.choices.map((title) => ({ title })) },
            },
          });
          await tx.marketRequest.create({
            data: {
              userId: user.id,
              requestKey: c.key,
              payload: { spec, id: String(event.id) },
            },
          });
          return String(event.id);
        });
        message = "市场已创建";
        break;
      }
    }
  } catch (e) {
    const msg = String(e);
    const errors: Record<string, string> = {
      "Insufficient balance": "可用金牌不足",
      "Insufficient holdings": "可用持仓不足",
      closed: "已截止，无法下单",
      "Still open": "截止后才可结算",
      "Permission denied": "没有操作权限",
      "Already settled": "该市场已结算",
      "already filled": "订单已全部成交",
      Idempotency: "请求已处理，请刷新后再试",
    };
    return {
      error:
        Object.entries(errors).find(([k]) => msg.includes(k))?.[1] ??
        "未能执行，请刷新并核对订单",
    };
  }
  return { book: await readBook(), created, message };
}
