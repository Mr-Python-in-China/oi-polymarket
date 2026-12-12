import {
  openOrder,
  type Choice,
  type Side,
  type Order,
  type Action,
} from "./types.ts";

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

// Subtract only our own remaining size. Another trader at the same price
// keeps the level executable.
export function bestPrice(c: Choice, side: Side, orders: Order[]) {
  const own = new Map<number, number>();
  for (const o of orders)
    if (o.choice === c.id && o.side !== side && openOrder(o))
      own.set(o.price, (own.get(o.price) ?? 0) + o.remaining);
  let price: number | undefined;
  for (const [s, p, q] of c.levels)
    if (s !== side && q > (own.get(p) ?? 0)) {
      if (price === undefined || (side === "BUY" ? p < price : p > price))
        price = p;
    }
  return price ?? c.price ?? 500;
}

export type Pending = { cmd: string; key: string };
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
  const old = rows.find((v) => v.cmd === cmd);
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
