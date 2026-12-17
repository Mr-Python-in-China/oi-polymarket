import type { Market } from "~/market/contracts/book";
import { implied } from "~/market/domain/numeric";

export const pct = (price: number | null) =>
  price == null ? "—" : Number((price / 10).toFixed(1)) + "%";
const formatAmount = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 1,
});
export const number = (amount: number) => formatAmount.format(amount);
export const compact = (n: number) =>
  n >= 1e8
    ? number(n / 1e8) + "亿"
    : n >= 1e4
      ? number(n / 1e4) + "万"
      : number(n);
export const timeText = (t: number) =>
  new Date(t + 28800000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ")
    .replaceAll("-", "/");

export function marketValue(m: Market, index = 0) {
  const p = m.choices[index]?.price;
  const b = m.numeric;
  if (!b) return pct(p);
  if (b.result != null) return b.result + b.unit;
  return p == null ? "—" : implied(b, p, index) + b.unit;
}
export const quoteText = (m: Market, price: number | null) =>
  m.numeric ? (price == null ? "—" : price + " 金牌") : pct(price);
