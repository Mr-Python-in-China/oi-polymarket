export type Side = "BUY" | "SELL";
export type Point = [number, number];
export type Level = [Side, number, number];
export interface Choice {
  id: string;
  title: string;
  role?: "NORMAL" | "HIGH" | "LOW" | "YES" | "NO";
  price: number | null;
  history: Point[];
  held: number;
  levels: Level[];
}
export interface Bounds {
  min: number;
  max: number;
  unit: string;
}
export type Structure = "single" | "numeric" | "independent";
export interface Market {
  hidden?: boolean;
  numeric?: Bounds & { result: number | null };
  family?: { id: string; title: string; option: string };
  id: string;
  title: string;
  description: string;
  category: string;
  deadline: number;
  examAt?: number | null;
  autoCancel?: boolean | null;
  winner: string | null;
  choices: Choice[];
  volume: number;
  sample?: boolean;
  settledAt: Date | null;
}
export interface Order {
  id: string;
  marketId: string;
  choice: string;
  side: Side;
  price: number;
  quantity: number;
  remaining: number;
  state: string;
  time: number;
  examCancelled?: boolean;
}
export interface Standing {
  name: string;
  cash: number;
  profit: number | null;
  rate: number | null;
  me: boolean;
  sample?: boolean;
}
export interface Book {
  standings: Standing[];
  markets: Market[];
  viewer: {
    name: string;
    admin: boolean;
    balance: number;
    autoCancel: boolean;
  } | null;
  orders: Order[];
  preview?: boolean;
  now: number;
}
export const categories = [
  "Codeforces",
  "AtCoder",
  "NOI",
  "ICPC",
  "训练赛",
  "其他",
];
export type CreateMarketInput = {
  structure?: Structure;
  bounds?: Bounds;
  category: string;
  title: string;
  description: string;
  deadline: number;
  examAt?: number;
  choices: string[];
};
export type MarketOrderInput = {
  marketId: string;
  choice: string;
  side: Side;
  price: number;
  quantity: number;
};
export type MutationResult<Details extends object = object> =
  | ({
      committed: true;
      uncertain?: never;
      error?: never;
      message: string;
      book?: Book;
    } & Details)
  | { committed?: never; uncertain?: never; error: string }
  | { committed?: never; uncertain: true; error: string };
export const openOrder = (o: Order) =>
  o.state === "OPEN" || o.state === "PARTIALLY_FILLED";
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
