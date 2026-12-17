import type { Market } from "../contracts/book";

export const categories = [
  "Codeforces",
  "AtCoder",
  "NOI",
  "ICPC",
  "训练赛",
  "其他",
];

export const settled = (m: Market) => m.settledAt !== null;
