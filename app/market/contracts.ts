import { type Bounds, type Market, pct } from "./types.ts";

export const toCents = (x: number) => Math.round(x * 100);
export const validValue = (x: number) =>
  Number.isFinite(x) && Math.abs(x) <= 1_000_000 && toCents(x) / 100 === x;
export const validBounds = (b: Bounds) =>
  !!b &&
  validValue(b.min) &&
  validValue(b.max) &&
  b.max > b.min &&
  typeof b.unit === "string" &&
  !!b.unit.trim() &&
  b.unit.length <= 8;
export function payout(b: Bounds, result: number) {
  if (
    !validBounds(b) ||
    !validValue(result) ||
    result < b.min ||
    result > b.max
  )
    throw Error("结果须在设定区间内，最多两位小数");
  const span = toCents(b.max) - toCents(b.min);
  const high = Math.floor(
    ((toCents(result) - toCents(b.min)) * 1000 + Math.floor(span / 2)) / span,
  );
  return [high, 1000 - high] as const;
}
// Bounds and actual results are stored as hundredths. A quote subdivides
// that unit into 1,000 ticks. Keep the extra precision out of settlement.
const quoteUnits = (x: number) => Math.round(x * 100000);
export const validQuote = (x: number) =>
  Number.isFinite(x) && Math.abs(x) <= 1000000 && quoteUnits(x) / 100000 === x;
export function quotePrice(b: Bounds, x: number, index = 0) {
  if (!validBounds(b) || !validQuote(x) || x < b.min || x > b.max)
    throw Error("预测值须在设定区间内，最多五位小数");
  const span = toCents(b.max) - toCents(b.min);
  const n = quoteUnits(x) - toCents(b.min) * 1000;
  const high = Math.floor((n + Math.floor(span / 2)) / span);
  return index === 0 ? high : 1000 - high;
}
export function implied(b: Bounds, price: number, index = 0) {
  const high = index === 0 ? price : 1000 - price;
  return (
    (toCents(b.min) * 1000 + (toCents(b.max) - toCents(b.min)) * high) / 100000
  );
}
export const settled = (m: Market) =>
  m.winner !== null || m.numeric?.result != null;
export function marketValue(m: Market, index = 0) {
  const p = m.choices[index]?.price;
  const b = m.numeric;
  if (!b) return pct(p);
  if (b.result != null) return b.result + b.unit;
  return p == null ? "—" : implied(b, p, index) + b.unit;
}
export const quoteText = (m: Market, price: number | null) =>
  m.numeric ? (price == null ? "—" : price + " 金牌") : pct(price);
