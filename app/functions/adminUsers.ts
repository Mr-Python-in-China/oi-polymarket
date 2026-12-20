"use server";

import { z } from "zod";

import { getUser } from "~/auth/server/getUser";
import prisma from "~/db";

const pageSize = 20;
const pageNumber = z.number().int().positive().default(1);
const userId = z
  .string()
  .regex(/^[1-9]\d{0,18}$/)
  .transform(BigInt)
  .pipe(z.bigint().max(9223372036854775807n));
const filters = z.strictObject({
  page: pageNumber,
  name: z.string().trim().max(128).default(""),
  id: z.union([z.literal(""), userId]).default(""),
  role: z.enum(["ALL", "USER", "ADMIN"]).default("ALL"),
});
const grantRequest = z.strictObject({
  id: userId,
  username: z.string().min(1).max(128),
});

async function requireAdmin() {
  const user = await getUser();
  if (!user || user.role !== "ADMIN")
    throw new Response("Unauthorized", { status: user ? 403 : 401 });
  return user.id;
}

function pagination(requested: number, total: number) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pages);
  return { page, pages, total };
}

export async function listUsers(input: unknown = {}) {
  const actorId = await requireAdmin();
  const parsed = filters.safeParse(input);
  if (!parsed.success) throw new Response("Invalid filters", { status: 400 });
  const { name, id, role, page } = parsed.data;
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
        orderBy: { id: "desc" },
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
  const parsed = z.strictObject({ page: pageNumber }).safeParse(input);
  if (!parsed.success) throw new Response("Invalid page", { status: 400 });
  return prisma.$transaction(
    async (tx) => {
      const paging = pagination(parsed.data.page, await tx.adminGrant.count());
      const identity = { select: { id: true, username: true } };
      const grants = await tx.adminGrant.findMany({
        select: {
          actor: identity,
          target: identity,
          createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { targetId: "desc" }],
        skip: (paging.page - 1) * pageSize,
        take: pageSize,
      });
      return {
        view: "history" as const,
        ...paging,
        rows: grants.map(({ actor, target, createdAt }) => ({
          actor: { id: String(actor.id), username: actor.username },
          target: { id: String(target.id), username: target.username },
          createdAt: createdAt.getTime(),
        })),
      };
    },
    { isolationLevel: "RepeatableRead" },
  );
}

type GrantResult =
  | { granted: boolean; error?: never }
  | { error: string; granted?: never };

export async function grantAdmin(input: unknown): Promise<GrantResult> {
  const actorId = await requireAdmin();
  const parsed = grantRequest.safeParse(input);
  if (!parsed.success) return { error: "请重新选择要授权的用户。" };
  const { id, username } = parsed.data;

  return prisma.$transaction(async (tx) => {
    // PostgreSQL rechecks these conditions if another grant wins the row lock.
    const { count } = await tx.user.updateMany({
      where: { id, username, role: "USER" },
      data: { role: "ADMIN" },
    });
    if (!count) {
      const target = await tx.user.findUnique({
        where: { id },
        select: { username: true, role: true },
      });
      if (!target) return { error: "该用户已不存在，请刷新列表。" };
      if (target.username !== username)
        return { error: "用户名已变更，请刷新列表并重新核对。" };
      if (target.role === "ADMIN") return { granted: false };
      return { error: "用户信息已变更，请刷新列表。" };
    }
    await tx.adminGrant.create({ data: { actorId, targetId: id } });
    return { granted: true };
  });
}
