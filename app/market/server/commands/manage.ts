import "server-only";
import prisma from "~/db";

import type { Command } from "../validation/market";

export async function updateMarket(
  c: Command<"edit" | "setHidden">,
): Promise<{ message: string }> {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(9212026)`;
    const event = await tx.event.findUnique({
      where: { id: c.event },
      include: { choices: true },
    });
    if (!event) throw new Error("Market not found");
    const where = event.seriesId
      ? { seriesId: event.seriesId }
      : { id: event.id };
    if (c.kind === "setHidden") {
      if (
        c.hidden &&
        (await tx.event.count({ where: { ...where, settledAt: null } }))
      )
        throw new Error("Settlement required");
      await tx.event.updateMany({ where, data: { hidden: c.hidden } });
      return;
    }
    if (
      !!event.seriesId !== (c.subject !== undefined) ||
      c.choices.length !== event.choices.length ||
      c.choices.some(
        (choice) => !event.choices.some((stored) => stored.id === choice.id),
      )
    )
      throw new Error("Invalid market edit");
    if (
      (event.seriesId || event.valueMin !== null) &&
      c.choices.some(
        (choice) =>
          choice.title !==
          event.choices.find((stored) => stored.id === choice.id)!.title,
      )
    )
      throw new Error("Choice names cannot be edited");
    if (event.seriesId) {
      if (
        await tx.event.count({
          where: {
            seriesId: event.seriesId,
            subject: c.subject,
            id: { not: event.id },
          },
        })
      )
        throw new Error("Duplicate subject");
      const peers = await tx.event.findMany({ where });
      for (const peer of peers) {
        const subject = peer.id === event.id ? c.subject! : peer.subject!;
        await tx.event.update({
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
      await tx.event.update({
        where: { id: event.id },
        data: { title: c.title, description: c.description },
      });
    }
    for (const choice of c.choices)
      await tx.choice.update({
        where: { id: choice.id },
        data: { title: choice.title },
      });
  });
  const message =
    c.kind === "edit"
      ? "市场文字已保存"
      : c.hidden
        ? "市场已隐藏"
        : "市场已恢复显示";
  return { message };
}
