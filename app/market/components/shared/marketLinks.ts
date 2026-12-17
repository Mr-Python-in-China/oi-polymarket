import { settled } from "~/market/contracts";
import type { Market } from "~/market/types";

export const status = (m: Market, t: number) =>
  settled(m) ? "已结算" : m.deadline <= t ? "待结算" : "进行中";
export const link = (m: Market, i = 0) =>
  "/event/" + m.id + (i ? "?outcome=" + i : "");
