"use server";
import { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";
import { normalizeMarketCommand, orderMessage } from "~/market/commands";
import { validBounds, validValue, toCents } from "~/market/contracts";
import { readBook, readStandings, readHistory } from "~/market/postgres";
import { type ResponseData, categories } from "~/market/types";

import submitOrder from "./submitOrder";

const id = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
const key = z.string().trim().min(1).max(128);
const amount = z.number().int().positive().max(1000000);
const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("manage") }),
  z.strictObject({
    kind: z.literal("edit"),
    marketId: id,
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
    marketId: id,
    hidden: z.boolean(),
  }),
  z.object({ kind: z.literal("receipt"), key }),
  z.object({ kind: z.literal("standings") }),
  z.object({
    kind: z.literal("history"),
    marketId: id.optional(),
    before: id.optional(),
  }),
  z.object({
    kind: z.literal("order"),
    marketId: id,
    choice: id,
    side: z.enum(["BUY", "SELL"]),
    price: z.number().int().min(0).max(1000),
    quantity: amount,
    key,
  }),
  z.object({ kind: z.literal("cancel"), id }),
  z.object({ kind: z.literal("cancelAll"), marketId: id, key }),
  z.object({
    kind: z.literal("preference"),
    marketId: id.optional(),
    enabled: z.boolean().nullable(),
  }),
  z.object({
    kind: z.literal("set"),
    marketId: id,
    quantity: z.number().int().min(-1000000).max(1000000).refine(Boolean),
    key,
  }),
  z.object({ kind: z.literal("settle"), marketId: id, choice: id }),
  z.object({
    kind: z.literal("resolveValue"),
    marketId: id,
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
export async function marketAction(raw?: unknown): Promise<ResponseData> {
  if (raw == null) return { book: await readBook() };
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  const parsed = command.safeParse(normalizeMarketCommand(raw));
  if (!parsed.success) return { error: "请检查选项、价格和数量，选项不能重复" };
  const c = parsed.data;
  if (c.kind === "manage") {
    if (user.role !== "ADMIN") return { error: "仅管理员可以管理市场" };
    return { book: await readBook(true) };
  }
  if (c.kind === "standings")
    return { standings: await readStandings(user.id) };
  if (c.kind === "history") return readHistory(user.id, c.marketId, c.before);
  if (c.kind === "receipt") {
    const order = await prisma.order.findUnique({
      where: {
        userId_idempotencyKey: { userId: user.id, idempotencyKey: c.key },
      },
      select: { id: true, status: true },
    });
    if (order)
      return {
        found: true,
        message: "订单 #" + order.id + " · " + orderMessage(order.status),
      };
    const prior = await prisma.marketRequest.findUnique({
      where: { userId_requestKey: { userId: user.id, requestKey: c.key } },
    });
    return prior
      ? { found: true, message: "原操作已完成，请刷新查看" }
      : { found: false };
  }
  let created: string | undefined,
    message = "操作成功";
  try {
    switch (c.kind) {
      case "edit":
      case "setHidden": {
        if (user.role !== "ADMIN") return { error: "仅管理员可以管理市场" };
        await prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(9212026)`;
          const market = await tx.market.findUnique({
            where: { id: c.marketId },
            include: { choices: true },
          });
          if (!market) throw new Error("Market not found");
          const where = market.seriesId
            ? { seriesId: market.seriesId }
            : { id: market.id };
          if (c.kind === "setHidden") {
            if (
              c.hidden &&
              (await tx.market.count({ where: { ...where, settledAt: null } }))
            )
              throw new Error("Settlement required");
            await tx.market.updateMany({ where, data: { hidden: c.hidden } });
            return;
          }
          if (
            !!market.seriesId !== (c.subject !== undefined) ||
            c.choices.length !== market.choices.length ||
            c.choices.some(
              (choice) =>
                !market.choices.some((stored) => stored.id === choice.id),
            )
          )
            throw new Error("Invalid market edit");
          if (
            (market.seriesId || market.valueMin !== null) &&
            c.choices.some(
              (choice) =>
                choice.title !==
                market.choices.find((stored) => stored.id === choice.id)!.title,
            )
          )
            throw new Error("Choice names cannot be edited");
          if (market.seriesId) {
            if (
              await tx.market.count({
                where: {
                  seriesId: market.seriesId,
                  subject: c.subject,
                  id: { not: market.id },
                },
              })
            )
              throw new Error("Duplicate subject");
            const peers = await tx.market.findMany({ where });
            for (const peer of peers) {
              const subject =
                peer.id === market.id ? c.subject! : peer.subject!;
              await tx.market.update({
                where: { id: peer.id },
                data: {
                  seriesTitle: c.title,
                  description: c.description,
                  subject,
                  title: c.title + " · " + subject,
                },
              });
            }
          } else {
            await tx.market.update({
              where: { id: market.id },
              data: { title: c.title, description: c.description },
            });
          }
          for (const choice of c.choices)
            await tx.choice.update({
              where: { id: choice.id },
              data: { title: choice.title },
            });
        });
        message =
          c.kind === "edit"
            ? "市场文字已保存"
            : c.hidden
              ? "市场已隐藏"
              : "市场已恢复显示";
        break;
      }
      case "order": {
        const order = await submitOrder({
          marketId: c.marketId,
          choiceId: c.choice,
          price: c.price,
          side: c.side,
          quantity: BigInt(c.quantity),
          idempotencyKey: c.key,
        });
        message = orderMessage(order.status);
        break;
      }
      case "preference":
        if (!c.marketId && c.enabled === null)
          return { error: "请选择默认设置" };
        await prisma.$executeRaw`SELECT set_exam_preference(${user.id},${c.marketId ?? null}::bigint,${c.enabled}::boolean)`;
        message = "开考撤单设置已保存";
        break;
      case "cancelAll": {
        const [row] = await prisma.$queryRaw<
          { n: number }[]
        >`SELECT cancel_market_orders(${user.id},${c.marketId},${c.key}) AS n`;
        message = "已撤销本市场的 " + row.n + " 笔挂单";
        break;
      }
      case "cancel":
        await prisma.$executeRaw`SELECT cancel_order(${user.id},${c.id})`;
        message = "已撤单，冻结资产已返还";
        break;
      case "set":
        await prisma.$executeRaw`SELECT exchange_set(${user.id},${c.marketId},${BigInt(c.quantity)},${c.key})`;
        message = c.quantity > 0 ? "已获得全套份额" : "已合并份额，金牌已返还";
        break;
      case "resolveValue":
        if (user.role !== "ADMIN") return { error: "仅管理员可以结算" };
        await prisma.$executeRaw`SELECT settle_numeric(${user.id},${c.marketId},${toCents(c.value)}::integer)`;
        message = "数值结果已结算";
        break;
      case "settle":
        if (user.role !== "ADMIN") return { error: "仅管理员可以结算" };
        await prisma.$executeRaw`SELECT settle_market(${user.id},${c.marketId},${c.choice})`;
        message = "市场已结算";
        break;
      case "create": {
        if (user.role !== "ADMIN") return { error: "仅管理员可以创建市场" };
        if ((c.structure === "numeric") !== !!c.bounds)
          return { error: "请检查数值上下限和单位" };
        if (c.deadline <= Date.now())
          return { error: "截止时间须晚于当前时间" };
        if (
          c.examAt !== undefined &&
          (c.examAt <= Date.now() || c.examAt > c.deadline)
        )
          return { error: "开考时间应晚于当前时间，且不晚于截止时间" };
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
          const seriesId =
            c.structure === "independent" ? crypto.randomUUID() : null;
          const subjects = seriesId ? c.choices : [null];
          let first = "";
          for (const subject of subjects) {
            const titles = subject
              ? ["是", "否"]
              : c.bounds
                ? ["看高", "看低"]
                : c.choices;
            const market = await tx.market.create({
              data: {
                title: subject ? c.title + " · " + subject : c.title,
                description: c.description,
                category: c.category,
                lockAt: new Date(c.deadline),
                examAt: c.examAt ? new Date(c.examAt) : null,
                seriesId,
                seriesTitle: seriesId ? c.title : null,
                subject,
                valueMin: c.bounds ? toCents(c.bounds.min) : null,
                valueMax: c.bounds ? toCents(c.bounds.max) : null,
                valueUnit: c.bounds?.unit,
                createById: user.id,
              },
            });
            const roles = subject
              ? (["YES", "NO"] as const)
              : c.bounds
                ? (["HIGH", "LOW"] as const)
                : null;
            await tx.choice.createMany({
              data: titles.map((title, i) => ({
                marketId: market.id,
                title,
                role: roles?.[i] ?? "NORMAL",
              })),
            });
            if (!first) first = String(market.id);
          }
          await tx.marketRequest.create({
            data: {
              userId: user.id,
              requestKey: c.key,
              payload: { spec, id: first },
            },
          });
          return first;
        });
        message = "市场已创建";
        break;
      }
    }
  } catch (e) {
    const msg = String(e);
    const errors: Record<string, string> = {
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
    const expected = Object.entries(errors).find(([k]) => msg.includes(k))?.[1];
    if (expected) return { error: expected };
    return { uncertain: true, error: "未收到确认，请先核对操作结果" };
  }
  // The write is committed. Failure to fetch a new snapshot must never be
  // reported as a failed order or trigger a second write.
  try {
    return {
      book: await readBook(c.kind === "edit" || c.kind === "setHidden"),
      created,
      message,
      committed: true,
    };
  } catch {
    return { created, message, committed: true };
  }
}
