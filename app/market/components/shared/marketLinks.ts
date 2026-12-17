import type { Book, Market } from "~/market/contracts/book";
import { settled } from "~/market/domain/markets";

export const status = (m: Market, t: number) =>
  settled(m) ? "已结算" : m.deadline <= t ? "待结算" : "进行中";
export const link = (m: Market, i = 0) =>
  "/event/" + m.id + (i ? "?outcome=" + i : "");

export function readView(book: Book, search: string, eventId?: string) {
  const p = new URLSearchParams(search);
  const requested = Number(p.get("outcome"));
  const market = eventId
    ? book.markets.find((m) => m.id === eventId)
    : undefined;
  return {
    eventId,
    mode: eventId
      ? "detail"
      : p.has("leaderboard")
        ? "leaderboard"
        : p.has("portfolio") && book.viewer
          ? "portfolio"
          : "home",
    filter:
      p.get("type") === "numeric"
        ? "数值预测"
        : p.get("type") === "independent"
          ? "独立判断"
          : "全部",
    query: p.get("q") ?? "",
    category: p.get("category") ?? "热门",
    choice:
      Number.isInteger(requested) && market?.choices[requested] ? requested : 0,
    modal: p.has("create") && book.viewer?.admin ? "create" : "",
  };
}
