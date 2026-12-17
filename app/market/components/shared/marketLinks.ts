import type { Market } from "~/market/contracts/book";
import { settled } from "~/market/domain/markets";

export const status = (m: Market, t: number) =>
  settled(m) ? "已结算" : m.deadline <= t ? "待结算" : "进行中";
export const link = (m: Market, i = 0) =>
  "/event/" + m.id + (i ? "?outcome=" + i : "");
