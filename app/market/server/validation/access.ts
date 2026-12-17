import "server-only";
import type { UserRole } from "~prisma/client";

import type { MarketRequest } from "./market";

// Every new request must declare whether a signed-in user needs admin privileges.
const manage = "仅管理员可以管理市场";
const settle = "仅管理员可以结算";
const adminRequired: Record<MarketRequest["kind"], string | null> = {
  manage,
  edit: manage,
  setHidden: manage,
  create: "仅管理员可以创建市场",
  resolveValue: settle,
  settle,
  history: null,
  standings: null,
  receipt: null,
  order: null,
  cancel: null,
  cancelAll: null,
  preference: null,
  set: null,
};

export function permissionError(role: UserRole, kind: MarketRequest["kind"]) {
  return role === "ADMIN" ? null : adminRequired[kind];
}
