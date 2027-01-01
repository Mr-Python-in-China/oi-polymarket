"use server";

import { z } from "zod";

import prisma from "~/db";
import parseParams from "~/shared/utils/parseParams";

import { requireAdmin } from "../../server/shared";

const pageSize = 20;
const pageNumberZ = z.number().int().positive().default(1);
const userIdZ = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
const filtersZ = z.strictObject({
  page: pageNumberZ,
  name: z.string().trim().max(128).default(""),
  id: z.union([z.literal(""), userIdZ]).default(""),
  role: z.enum(["ALL", "USER", "ADMIN"]).default("ALL"),
});
const historyFiltersZ = z
  .strictObject({
    page: pageNumberZ,
    actor: z.string().trim().max(128).default(""),
    target: z.string().trim().max(128).default(""),
    startAt: z
      .union([z.literal(""), z.iso.datetime({ offset: true })])
      .default(""),
    endAt: z
      .union([z.literal(""), z.iso.datetime({ offset: true })])
      .default(""),
  })
  .refine(
    ({ startAt, endAt }) =>
      !startAt || !endAt || Date.parse(startAt) <= Date.parse(endAt),
  );
const roleRequestZ = z.strictObject({
  id: userIdZ,
  username: z.string().min(1).max(128),
  role: z.enum(["USER", "ADMIN"]),
});

function pagination(requested: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pages);
  return { page, pages, pageSize, total };
}

export async function listUsers(input: unknown = {}) {
  const actorId = await requireAdmin();
  const { name, id, role, page } = parseParams(filtersZ, input);
  const where = {
    id: id || undefined,
    role: role === "ALL" ? undefined : role,
    // Prisma uses ILIKE, so handles containing underscores must be escaped.
    username: name
      ? {
          contains: name.replace(/[\\%_]/g, "\\$&"),
          mode: "insensitive" as const,
        }
      : undefined,
  };
  return prisma.$transaction(
    async (tx) => {
      const paging = pagination(page, await tx.user.count({ where }));
      const users = await tx.user.findMany({
        where,
        select: {
          id: true,
          username: true,
          avatar: true,
          role: true,
          createdAt: true,
        },
        orderBy: { id: "asc" },
        skip: (paging.page - 1) * pageSize,
        take: pageSize,
      });
      return {
        view: "users" as const,
        ...paging,
        filters: { name, id: String(id), role },
        rows: users.map((user) => ({
          ...user,
          id: String(user.id),
          createdAt: user.createdAt.getTime(),
          self: user.id === actorId,
        })),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

export async function listAdminGrants(input: unknown = {}) {
  await requireAdmin();
  const { page, actor, target, startAt, endAt } = parseParams(
    historyFiltersZ,
    input,
  );
  const person = (value: string) => {
    if (!value) return undefined;
    if (/^\d+$/.test(value)) {
      const id = BigInt(value);
      return { id: id <= 9223372036854775807n ? id : 0n };
    }
    return {
      username: {
        contains: value.replace(/[\\%_]/g, "\\$&"),
        mode: "insensitive" as const,
      },
    };
  };
  const where = {
    actor: person(actor),
    target: person(target),
    createdAt: {
      gte: startAt ? new Date(startAt) : undefined,
      lte: endAt ? new Date(endAt) : undefined,
    },
  };
  return prisma.$transaction(
    async (tx) => {
      const paging = pagination(page, await tx.adminGrant.count({ where }));
      const identity = { select: { id: true, username: true } };
      const grants = await tx.adminGrant.findMany({
        where,
        select: {
          id: true,
          role: true,
          actor: identity,
          target: identity,
          createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (paging.page - 1) * pageSize,
        take: pageSize,
      });
      return {
        view: "history" as const,
        ...paging,
        filters: { actor, target, startAt, endAt },
        rows: grants.map(({ id, role, actor, target, createdAt }) => ({
          id: String(id),
          role,
          actor: { id: String(actor.id), username: actor.username },
          target: { id: String(target.id), username: target.username },
          createdAt: createdAt.getTime(),
        })),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

type RoleResult =
  | { changed: boolean; error?: never }
  | { error: string; changed?: never };

export async function setAdminRole(input: unknown): Promise<RoleResult> {
  const actorId = await requireAdmin();
  const { id, username, role } = parseParams(roleRequestZ, input);
  if (role === "USER" && id === actorId)
    return { error: "不能撤销自己的管理员权限。" };

  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(21087)`;
    const actor = await tx.user.findUnique({
      where: { id: actorId },
      select: { role: true },
    });
    if (actor?.role !== "ADMIN")
      throw new Response("Unauthorized", { status: 403 });
    if (role === "USER") {
      const target = await tx.user.findUnique({
        where: { id },
        select: { username: true, role: true },
      });
      if (
        target?.username === username &&
        target.role === "ADMIN" &&
        (await tx.user.count({ where: { role: "ADMIN" } })) <= 1
      )
        return { error: "必须保留至少一名管理员。" };
    }
    const { count } = await tx.user.updateMany({
      where: { id, username, role: role === "ADMIN" ? "USER" : "ADMIN" },
      data: { role },
    });
    if (!count) {
      const target = await tx.user.findUnique({
        where: { id },
        select: { username: true, role: true },
      });
      if (!target) return { error: "该用户已不存在，请刷新列表。" };
      if (target.username !== username)
        return { error: "用户名已变更，请刷新列表并重新核对。" };
      if (target.role === role) return { changed: false };
      return { error: "用户信息已变更，请刷新列表。" };
    }
    await tx.adminGrant.create({
      data: { actorId, targetId: id, role },
    });
    return { changed: true };
  });
}
