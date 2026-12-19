"use server";

import { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";

const dataZ = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(2000),
  lockAt: z.iso
    .datetime({ offset: true })
    .transform((x) => new Date(x))
    .refine((x) => x.getTime() > Date.now()),
  choices: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(60),
      }),
    )
    .min(2)
    .max(16, "最多只能有 16 个选项")
    .refine((rows) => new Set(rows.map((r) => r.title)).size === rows.length),
});

export default async function createMarket(unsafeData: unknown) {
  const user = await getUser();
  if (user?.role !== "ADMIN") throw new Error("Permission denied");
  const data = dataZ.parse(unsafeData);
  await prisma.market.create({
    data: {
      title: data.title,
      description: data.description,
      lockAt: data.lockAt,
      createById: user.id,
      choices: {
        createMany: {
          data: data.choices.map((x) => ({ title: x.title })),
        },
      },
    },
  });
}
