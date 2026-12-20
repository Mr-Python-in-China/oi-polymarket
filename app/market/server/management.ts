"use server";

import { z } from "zod";

import prisma from "~/db";
import { validBounds, validValue, toCents } from "~/market/contracts";
import { categories } from "~/market/types";

import { runMutation, type MarketActor } from "./mutation";
import { id, key } from "./validation";

const edit = z.strictObject({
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
});

const setHidden = z.strictObject({
  marketId: id,
  hidden: z.boolean(),
});

const resolveValue = z.object({
  marketId: id,
  value: z.number().refine(validValue),
});

const settle = z.object({ marketId: id, choice: id });

const create = z.object({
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
});

async function updateMarket(
  c:
    | (z.output<typeof edit> & { kind: "edit" })
    | (z.output<typeof setHidden> & { kind: "setHidden" }),
  user: MarketActor,
) {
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
        (choice) => !market.choices.some((stored) => stored.id === choice.id),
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
        const subject = peer.id === market.id ? c.subject! : peer.subject!;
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
  return {
    message:
      c.kind === "edit"
        ? "市场文字已保存"
        : c.hidden
          ? "市场已隐藏"
          : "市场已恢复显示",
  };
}

export async function editMarket(input: unknown) {
  return runMutation(
    edit,
    input,
    (command, actor) => updateMarket({ ...command, kind: "edit" }, actor),
    true,
  );
}

export async function setMarketHidden(input: unknown) {
  return runMutation(
    setHidden,
    input,
    (command, actor) => updateMarket({ ...command, kind: "setHidden" }, actor),
    true,
  );
}

export async function resolveMarketValue(input: unknown) {
  return runMutation(resolveValue, input, async (c, user) => {
    if (user.role !== "ADMIN") return { error: "仅管理员可以结算" };
    await prisma.$executeRaw`SELECT settle_numeric(${user.id},${c.marketId},${toCents(c.value)}::integer)`;
    return { message: "数值结果已结算" };
  });
}

export async function settleMarket(input: unknown) {
  return runMutation(settle, input, async (c, user) => {
    if (user.role !== "ADMIN") return { error: "仅管理员可以结算" };
    await prisma.$executeRaw`SELECT settle_market(${user.id},${c.marketId},${c.choice})`;
    return { message: "市场已结算" };
  });
}

export async function createMarket(input: unknown) {
  return runMutation<typeof create, { message: string; created: string }>(
    create,
    input,
    async (c, user) => {
      if (user.role !== "ADMIN") return { error: "仅管理员可以创建市场" };
      if ((c.structure === "numeric") !== !!c.bounds)
        return { error: "请检查数值上下限和单位" };
      if (c.deadline <= Date.now()) return { error: "截止时间须晚于当前时间" };
      if (
        c.examAt !== undefined &&
        (c.examAt <= Date.now() || c.examAt > c.deadline)
      )
        return { error: "开考时间应晚于当前时间，且不晚于截止时间" };
      const created = await prisma.$transaction(async (tx) => {
        const where = {
          userId_requestKey: { userId: user.id, requestKey: c.key },
        };
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"create:" + user.id + ":" + c.key},0))`;
        const prior = await tx.marketRequest.findUnique({ where });
        const spec = JSON.stringify({ kind: "create", ...c });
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
      return { message: "市场已创建", created };
    },
  );
}
