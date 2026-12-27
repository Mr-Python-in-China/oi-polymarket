"use server";

import { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";
import { readBook } from "~/market/postgres";
import parseParams from "~/shared/utils/parseParams";

import { requireAdmin } from "../../server/shared";

const pageSize = 20;
const marketIdZ = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
const filtersZ = z.strictObject({
  q: z.string().trim().max(128).default(""),
  type: z.enum(["all", "single", "independent", "numeric"]).default("all"),
  status: z.enum(["all", "open", "settled"]).default("all"),
  visibility: z.enum(["all", "public", "hidden"]).default("all"),
  page: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(
      z
        .number()
        .int()
        .max(Math.floor(2147483647 / pageSize)),
    )
    .default(1),
});

type Summary = {
  id: string;
  title: string;
  category: string;
  deadline: Date;
  hidden: boolean;
  kind: string;
  done: number;
  count: number;
  total: number;
};

export async function getManagedMarkets() {
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  if (user.role !== "ADMIN") return { error: "仅管理员可以管理市场" };
  return { book: await readBook(true) };
}

export async function loadEvents(input: unknown) {
  await requireAdmin();
  const id = parseParams(marketIdZ, input);
  const selected = await prisma.market.findUnique({
    where: { id },
    select: { seriesId: true },
  });
  if (!selected) return [];
  const events = await prisma.market.findMany({
    where: selected.seriesId ? { seriesId: selected.seriesId } : { id },
    orderBy: { id: "desc" },
    select: {
      id: true,
      seriesTitle: true,
      subject: true,
      title: true,
      description: true,
      valueMin: true,
      valueMax: true,
      valueUnit: true,
      valueResult: true,
      winnerId: true,
      choices: {
        orderBy: { id: "asc" },
        select: { id: true, title: true, role: true },
      },
    },
  });
  return events.map((item) => ({
    id: String(item.id),
    title: item.seriesTitle ?? item.title,
    subject: item.subject,
    description: item.description,
    winner: item.winnerId?.toString(),
    numeric:
      item.valueMin != null && item.valueMax != null && item.valueUnit
        ? {
            min: item.valueMin / 100,
            max: item.valueMax / 100,
            unit: item.valueUnit,
            result: item.valueResult == null ? null : item.valueResult / 100,
          }
        : null,
    choices: item.choices.map((choice) => ({
      ...choice,
      id: String(choice.id),
    })),
  }));
}

export async function listMarkets(input: unknown = {}) {
  await requireAdmin();
  const { q, type, status, visibility, page } = parseParams(filtersZ, input);
  const filters = { q, type, status, visibility };
  const rows = await prisma.$queryRaw<Summary[]>`
    WITH groups AS (
      SELECT max(id) AS representative, count(*)::int AS count, count("settledAt")::int AS done
      FROM "Market"
      GROUP BY "seriesId", CASE WHEN "seriesId" IS NULL THEN id END
      HAVING bool_or(strpos(lower(concat_ws(' ', "seriesTitle", title, description)), lower(${filters.q})) > 0)
    ), directory AS (
      SELECT m.id, coalesce(m."seriesTitle",m.title) AS title, m.category, m."lockAt" AS deadline, m.hidden, g.count, g.done,
        CASE WHEN m."seriesId" IS NOT NULL THEN 'independent' WHEN m."valueMin" IS NOT NULL THEN 'numeric' ELSE 'single' END AS kind
      FROM groups g JOIN "Market" m ON m.id = g.representative
    )
    SELECT id::text AS id, title, category, deadline, hidden, count, done, kind, count(*) OVER()::int AS total
    FROM directory WHERE (${type} = 'all' OR kind = ${type})
      AND (${status} = 'all' OR CASE WHEN done = count THEN 'settled' ELSE 'open' END = ${status})
      AND (${visibility} = 'all' OR CASE WHEN hidden THEN 'hidden' ELSE 'public' END = ${visibility})
    ORDER BY directory.id DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `;
  if (!rows.length && page > 1) return listMarkets({ ...filters, page: "1" });
  return { filters, page, pageSize, total: rows[0]?.total ?? 0, rows };
}
