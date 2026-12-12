import { openOrder, type Market, type Order, type Standing } from "./types.ts";

type Prices = Pick<Market, "winner" | "choices">;

// A full set has a fixed payout even if the independently traded prices diverge.
// Allocate that collateral across its legs so portfolio rows reconcile exactly.
export function valueMarket(market: Prices, quantities: Map<string, number>) {
  const lines = new Map<string, number>();
  const { choices } = market;
  if (market.winner || !choices.length) return lines;
  const missing = choices.filter((c) => c.price === null).length;
  const prices = choices.reduce((sum, c) => sum + (c.price ?? 0), 0);
  const residual = Math.max(0, 1000 - prices);
  const sets = Math.min(...choices.map((c) => quantities.get(c.id) ?? 0));
  const weights = choices.map((c) => c.price ?? residual / missing);
  const total = weights.reduce((sum, n) => sum + n, 0);
  let accumulated = 0,
    allocated = 0;
  for (const [i, c] of choices.entries()) {
    const quantity = quantities.get(c.id) ?? 0;
    const mark = c.price ?? (missing === 1 ? residual : 0);
    accumulated += total ? weights[i] : 1;
    const through = Math.round(
      sets * 1000 * (accumulated / (total || choices.length)),
    );
    if (quantity > 0)
      lines.set(c.id, through - allocated + (quantity - sets) * mark);
    allocated = through;
  }
  return lines;
}

export function wallet(markets: Market[], orders: Order[], balance: number) {
  const selling = new Map<string, number>();
  let frozen = 0;
  for (const o of orders) {
    if (!openOrder(o)) continue;
    if (o.side === "BUY") frozen += o.price * o.remaining;
    else selling.set(o.choice, (selling.get(o.choice) ?? 0) + o.remaining);
  }
  const lines = new Map<string, number>();
  let positions = 0;
  for (const market of markets) {
    const quantities = new Map(
      market.choices.map((c) => [c.id, c.held + (selling.get(c.id) ?? 0)]),
    );
    for (const [id, amount] of valueMarket(market, quantities)) {
      positions += amount;
      lines.set(id, amount);
    }
  }
  return {
    selling,
    frozen,
    lines,
    positions,
    assets: balance + frozen + positions,
  };
}

export function score(
  name: string,
  assets: number,
  initial: number | null,
  me: boolean,
): Standing {
  // Six percentage decimals let a one-gold change count at typical starting balances.
  const rate =
    initial && initial > 0
      ? Math.round(((assets - initial) * 100000000) / initial) / 1000000
      : null;
  return {
    name,
    assets,
    profit: initial === null ? null : assets - initial,
    rate,
    me,
  };
}

export type Metric = "assets" | "rate" | "profit";
export function rank(rows: Standing[], metric: Metric = "assets") {
  const sorted = rows
    .filter((r) => r[metric] !== null)
    .sort(
      (a, b) =>
        (b[metric] ?? 0) - (a[metric] ?? 0) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  let place = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r[metric] !== sorted[i - 1][metric]) place = i + 1;
    return { ...r, place };
  });
}
