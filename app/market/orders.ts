import { type Choice, type Side, type Action } from "./types.ts";

export function orderMessage(status: string | null) {
  switch (status) {
    case "FILLED":
      return "全部成交";
    case "PARTIALLY_FILLED":
      return "已部分成交，其余份额已挂单";
    case "OPEN":
      return "挂单成功";
    case "CANCELLED":
      return "原订单已撤销，未重新挂单";
    default:
      return "请在我的订单中核对状态";
  }
}

export function bestPrice(c: Choice, side: Side) {
  let price: number | undefined;
  for (const [s, p, q] of c.levels)
    if (s !== side && q > 0) {
      if (price === undefined || (side === "BUY" ? p < price : p > price))
        price = p;
    }
  return price ?? c.price ?? 500;
}

export type Pending = { cmd: string; key: string };
export function normalizeMarketCommand(raw: unknown) {
  if (typeof raw !== "object" || raw === null || !("event" in raw)) return raw;
  const { event, ...rest } = raw;
  if ("marketId" in rest && rest.marketId !== event) return null;
  return { ...rest, marketId: event };
}

function commandIdentity(raw: unknown) {
  const command = normalizeMarketCommand(raw);
  if (typeof command !== "object" || command === null) return;
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(command).toSorted(([left], [right]) =>
        left.localeCompare(right),
      ),
    ),
  );
}

export function pendingKey(name: string) {
  return "oim:pending:v1:" + encodeURIComponent(name);
}
export function loadPending(name: string): Pending[] {
  try {
    const saved: unknown = JSON.parse(
      sessionStorage.getItem(pendingKey(name)) ?? "[]",
    );
    if (Array.isArray(saved))
      return saved.filter(
        (v) => v && typeof v.cmd === "string" && typeof v.key === "string",
      );
  } catch {
    /* Session storage can be disabled. The in-memory queue still works. */
  }
  return [];
}
export function savePending(name: string, rows: Pending[]) {
  try {
    if (rows.length)
      sessionStorage.setItem(pendingKey(name), JSON.stringify(rows));
    else sessionStorage.removeItem(pendingKey(name));
    return true;
  } catch {
    return false;
  }
}
export function prepareRequest(action: Action, rows: Pending[]) {
  const cmd = JSON.stringify(action);
  const identity = commandIdentity(action);
  const old = rows.find((row) => {
    if (row.cmd === cmd) return true;
    try {
      return commandIdentity(JSON.parse(row.cmd)) === identity;
    } catch {
      return false;
    }
  });
  const entry = old ?? { cmd, key: crypto.randomUUID() };
  const tracked = ["order", "set", "cancelAll", "create"].includes(action.kind);
  return { key: entry.key, rows: tracked && !old ? [...rows, entry] : rows };
}

export function pendingLabel(cmd: string) {
  try {
    const a = JSON.parse(cmd) as Action;
    switch (a.kind) {
      case "order":
        return (
          (a.side === "BUY" ? "买入" : "卖出") +
          " · " +
          a.price +
          " 金牌 × " +
          a.quantity +
          " 份"
        );
      case "create":
        return "创建市场 · " + a.title;
      case "set":
        return (
          (a.quantity > 0 ? "拆分" : "合并") +
          " · " +
          Math.abs(a.quantity) +
          " 套"
        );
      case "cancelAll":
        return "批量撤单";
    }
  } catch {
    return "待确认操作";
  }
  return "待确认操作";
}
