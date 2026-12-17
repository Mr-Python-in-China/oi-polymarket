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
  event: string;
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
