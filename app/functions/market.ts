"use server";

import type { ResponseData } from "~/market/contracts/market";
import { createMarket } from "~/market/server/commands/create";
import { updateMarket } from "~/market/server/commands/manage";
import { settleMarket } from "~/market/server/commands/settle";
import { trade } from "~/market/server/commands/trading";
import { commandError } from "~/market/server/messages";
import { readBook } from "~/market/server/queries/book";
import { readHistory } from "~/market/server/queries/orders";
import { readReceipt } from "~/market/server/queries/receipt";
import { readStandings } from "~/market/server/queries/standings";
import { permissionError } from "~/market/server/validation/access";
import { marketRequest, type Command } from "~/market/server/validation/market";
import { getUser } from "~/utils/getUser";

async function dispatch(
  userId: bigint,
  c: Command,
): Promise<{ message: string; created?: string } | { error: string }> {
  switch (c.kind) {
    case "create":
      return createMarket(userId, c);
    case "edit":
    case "setHidden":
      return updateMarket(c);
    case "resolveValue":
    case "settle":
      return settleMarket(userId, c);
    default:
      return trade(userId, c);
  }
}

export async function marketAction(raw?: unknown): Promise<ResponseData> {
  if (raw == null) return { book: await readBook() };
  const user = await getUser();
  if (!user) return { error: "请先登录" };
  const parsed = marketRequest.safeParse(raw);
  if (!parsed.success) return { error: "请检查选项、价格和数量，选项不能重复" };
  const c = parsed.data;
  const denied = permissionError(user.role, c.kind);
  if (denied) return { error: denied };
  switch (c.kind) {
    case "manage":
      return { book: await readBook(true) };
    case "standings":
      return { standings: await readStandings(user.id) };
    case "history":
      return readHistory(user.id, c.event, c.before);
    case "receipt":
      return readReceipt(user.id, c.key);
  }

  let result;
  try {
    result = await dispatch(user.id, c);
  } catch (e) {
    return commandError(e);
  }
  if ("error" in result) return result;
  const { created, message } = result;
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
