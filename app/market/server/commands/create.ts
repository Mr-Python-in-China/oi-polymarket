import "server-only";
import { z } from "zod";

import prisma from "~/db";
import { toCents } from "~/market/domain/numeric";

import type { Command } from "../validation/market";

export async function createMarket(
  userId: bigint,
  c: Command<"create">,
): Promise<{ created: string; message: string } | { error: string }> {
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
      userId_requestKey: { userId, requestKey: c.key },
    };
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"create:" + userId + ":" + c.key},0))`;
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
    const seriesId = c.structure === "independent" ? crypto.randomUUID() : null;
    const subjects = seriesId ? c.choices : [null];
    let first = "";
    for (const subject of subjects) {
      const titles = subject
        ? ["是", "否"]
        : c.bounds
          ? ["看高", "看低"]
          : c.choices;
      const event = await tx.event.create({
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
          eventId: event.id,
          title,
          role: roles?.[i] ?? "NORMAL",
        })),
      });
      if (!first) first = String(event.id);
    }
    await tx.marketRequest.create({
      data: {
        userId,
        requestKey: c.key,
        payload: { spec, id: first },
      },
    });
    return first;
  });
  return { created, message: "市场已创建" };
}
