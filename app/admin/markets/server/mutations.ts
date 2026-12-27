"use server";

import { z } from "zod";

import { requireAdmin } from "~/admin/server/shared";
import prisma from "~/db";
import { validBounds, validValue, toCents } from "~/market/contracts";
import { categories } from "~/market/types";
import parseParams from "~/shared/utils/parseParams";

export const idZ = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
export const keyZ = z.string().trim().min(1).max(128);
const editZ = z
  .strictObject({
    marketId: idZ,
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
    subject: z.string().trim().min(1).max(60).optional(),
    subjects: z
      .array(
        z.strictObject({ id: idZ, title: z.string().trim().min(1).max(60) }),
      )
      .min(1)
      .max(16)
      .refine(
        (items) =>
          new Set(items.map((item) => item.id)).size === items.length &&
          new Set(items.map((item) => item.title)).size === items.length,
      )
      .optional(),
    choices: z
      .array(
        z.strictObject({ id: idZ, title: z.string().trim().min(1).max(60) }),
      )
      .min(2)
      .max(16)
      .refine(
        (items) =>
          new Set(items.map((item) => item.id)).size === items.length &&
          new Set(items.map((item) => item.title)).size === items.length,
      ),
  })
  .refine(
    ({ subject, subjects }) => subject === undefined || subjects === undefined,
  );

const setHiddenZ = z.strictObject({
  marketId: idZ,
  hidden: z.boolean(),
});

const resolveValueZ = z.object({
  marketId: idZ,
  value: z.number().refine(validValue),
});

const settleZ = z.object({ marketId: idZ, choice: idZ });

const createZ = z
  .strictObject({
    structure: z.enum(["single", "independent", "numeric"]).optional(),
    bounds: z
      .strictObject({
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
    key: keyZ,
  })
  .refine(
    ({ structure, bounds }) =>
      (structure === "numeric") === (bounds !== undefined),
  )
  .refine(({ examAt, deadline }) => examAt === undefined || examAt <= deadline);

type AdminResult =
  | { committed: true; message: string; created?: string }
  | { committed?: never; error: string };

function mutationError(error: unknown) {
  const message = String(error);
  const errors: Record<string, string> = {
    "Market not found": "找不到市场",
    "Invalid numeric result": "结算结果不在有效范围内",
    "Invalid winner": "胜出选项不属于该市场",
    "Expected numeric settlement": "此市场须按数值结算",
    "Still open": "截止后才可结算",
    "Already settled": "该市场已结算",
  };
  const known = Object.entries(errors).find(([key]) => message.includes(key));
  if (known) return { error: known[1] };
  throw error;
}

export async function editMarket(input: unknown): Promise<AdminResult> {
  await requireAdmin();
  const c = parseParams(editZ, input);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(9212026)`;
    const market = await tx.market.findUnique({
      where: { id: c.marketId },
      include: { choices: true },
    });
    if (!market) return { error: "找不到市场" };
    const where = market.seriesId
      ? { seriesId: market.seriesId }
      : { id: market.id };
    if (
      !!market.seriesId !==
        (c.subject !== undefined || c.subjects !== undefined) ||
      c.choices.length !== market.choices.length ||
      c.choices.some(
        (choice) => !market.choices.some((stored) => stored.id === choice.id),
      )
    )
      throw new Response("Invalid parameters", { status: 400 });
    if (
      (market.seriesId || market.valueMin !== null) &&
      c.choices.some(
        (choice) =>
          choice.title !==
          market.choices.find((stored) => stored.id === choice.id)!.title,
      )
    )
      return { error: "固定选项不可修改" };
    if (market.seriesId) {
      const peers = await tx.market.findMany({ where });
      if (
        c.subjects &&
        (c.subjects.length !== peers.length ||
          c.subjects.some((item) => !peers.some((peer) => peer.id === item.id)))
      )
        return { error: "选项重复" };
      if (
        !c.subjects &&
        (await tx.market.count({
          where: {
            seriesId: market.seriesId,
            subject: c.subject,
            id: { not: market.id },
          },
        }))
      )
        return { error: "选项重复" };
      if (c.subjects) {
        const reserved = new Set([
          ...peers.map((peer) => peer.subject),
          ...c.subjects.map((item) => item.title),
        ]);
        for (const peer of peers) {
          if (
            c.subjects.find((item) => item.id === peer.id)!.title ===
            peer.subject
          )
            continue;
          let temporary: string;
          do {
            temporary = crypto.randomUUID();
          } while (reserved.has(temporary));
          reserved.add(temporary);
          await tx.market.update({
            where: { id: peer.id },
            data: {
              subject: temporary,
              title: peer.seriesTitle + " · " + temporary,
            },
          });
        }
      }
      for (const peer of peers) {
        const subject = c.subjects
          ? c.subjects.find((item) => item.id === peer.id)!.title
          : peer.id === market.id
            ? c.subject!
            : peer.subject!;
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
    return { committed: true as const, message: "操作成功" };
  });
}

export async function setMarketHidden(input: unknown): Promise<AdminResult> {
  await requireAdmin();
  const c = parseParams(setHiddenZ, input);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(9212026)`;
    const market = await tx.market.findUnique({
      where: { id: c.marketId },
      select: { id: true, seriesId: true },
    });
    if (!market) return { error: "找不到市场" };
    const where = market.seriesId
      ? { seriesId: market.seriesId }
      : { id: market.id };
    if (
      c.hidden &&
      (await tx.market.count({ where: { ...where, settledAt: null } }))
    )
      return { error: "仅全部结算后才可隐藏市场" };
    await tx.market.updateMany({ where, data: { hidden: c.hidden } });
    return {
      committed: true as const,
      message: c.hidden ? "市场已隐藏" : "市场已恢复显示",
    };
  });
}

export async function resolveMarketValue(input: unknown): Promise<AdminResult> {
  const userId = await requireAdmin();
  const data = parseParams(resolveValueZ, input);
  try {
    await prisma.$executeRaw`SELECT settle_numeric(${userId},${data.marketId},${toCents(data.value)}::integer)`;
    return { committed: true as const, message: "数值结果已结算" };
  } catch (error) {
    return mutationError(error);
  }
}

export async function settleMarket(input: unknown): Promise<AdminResult> {
  const userId = await requireAdmin();
  const data = parseParams(settleZ, input);
  try {
    await prisma.$executeRaw`SELECT settle_market(${userId},${data.marketId},${data.choice})`;
    return { committed: true as const, message: "结算成功" };
  } catch (error) {
    return mutationError(error);
  }
}

export async function createMarket(input: unknown): Promise<AdminResult> {
  const userId = await requireAdmin();
  const c = parseParams(createZ, input);
  if (c.deadline <= Date.now()) return { error: "截止时间须晚于当前时间" };
  if (c.examAt !== undefined && c.examAt <= Date.now())
    return { error: "开考时间应晚于当前时间，且不晚于截止时间" };
  return prisma.$transaction(async (tx) => {
    const where = {
      userId_requestKey: { userId, requestKey: c.key },
    };
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"create:" + userId + ":" + c.key},0))`;
    const prior = await tx.marketRequest.findUnique({ where });
    const spec = JSON.stringify({ kind: "create", ...c });
    if (prior) {
      const payload = z
        .object({ spec: z.string(), id: z.string() })
        .safeParse(prior.payload);
      if (!payload.success || payload.data.spec !== spec)
        return { error: "重复的操作" };
      return {
        committed: true as const,
        message: "操作成功",
        created: payload.data.id,
      };
    }
    const seriesId = c.structure === "independent" ? crypto.randomUUID() : null;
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
          createById: userId,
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
        userId,
        requestKey: c.key,
        payload: { spec, id: first },
      },
    });
    return { committed: true as const, message: "创建成功", created: first };
  });
}
