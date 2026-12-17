import type { Choice, Order, Side } from "../contracts/book";

export const openOrder = (o: Order) =>
  o.state === "OPEN" || o.state === "PARTIALLY_FILLED";

export function bestPrice(c: Choice, side: Side) {
  let price: number | undefined;
  for (const [s, p, q] of c.levels)
    if (s !== side && q > 0) {
      if (price === undefined || (side === "BUY" ? p < price : p > price))
        price = p;
    }
  return price ?? c.price ?? 500;
}
