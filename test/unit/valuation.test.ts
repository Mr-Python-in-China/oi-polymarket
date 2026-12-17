import { test, expect } from "vitest";

import type { Market, Order } from "../../app/market/contracts/book";
import { rank, score } from "../../app/market/domain/standings";
import { wallet } from "../../app/market/domain/valuation";

function market(prices: (number | null)[], held: number[]): Market {
  return {
    id: "m",
    title: "Test",
    category: "NOI",
    description: "",
    deadline: 1,
    volume: 0,
    winner: null,
    settledAt: null,
    choices: prices.map((price, i) => ({
      id: String(i),
      title: String(i),
      price,
      held: held[i],
      history: [],
      levels: [],
    })),
  };
}
test("a full set is always worth 1000; booked legs add up to the portfolio", () => {
  for (const prices of [
    [null, null, null],
    [0, 0, 0],
    [810, 800, 90],
    [440, 510, null],
    [250, null, null],
  ]) {
    const account = wallet([market(prices, [7, 7, 7])], [], 230);
    expect(account.assets).toBe(7230);
    expect([...account.lines.values()].reduce((n, x) => n + x, 0)).toBe(7000);
  }
});
test("missing quotes never create a price for loose shares", () => {
  expect(wallet([market([650, null], [2, 5])], [], 0).positions).toBe(2000);
  expect(wallet([market([650, null, null], [2, 5, 3])], [], 0).positions).toBe(
    2000,
  );
  expect(wallet([market([800, 400, null], [1, 1, 4])], [], 0).positions).toBe(
    1000,
  );
});
test("partial fills include only unused collateral, never closed orders or settled positions", () => {
  const sell: Order = {
    id: "id",
    event: "m",
    choice: "0",
    side: "SELL",
    price: 840,
    quantity: 8,
    remaining: 2,
    state: "PARTIALLY_FILLED",
    time: 1,
  };
  const buy: Order = { ...sell, side: "BUY", price: 220, choice: "1" };
  const m = market([610, 390], [1, 3]);
  const result = wallet(
    [m],
    [sell, buy, { ...buy, state: "CANCELLED" }, { ...sell, state: "FILLED" }],
    100,
  );
  expect(result).toMatchObject({ positions: 3000, frozen: 440, assets: 3540 });
  expect(
    wallet([{ ...m, winner: "0", settledAt: new Date(1) }], [], 2000).assets,
  ).toBe(2000);
});
test("ties use competition ranking; returns compare different starts and skip unavailable baselines", () => {
  const rows = [
    score("B", 2400, 400, 2000, false),
    score("A", 2400, 0, 2400, true),
    score("C", 2000, 1000, 1000, false),
    score("D", 1700, 1700, 0, false),
    score("E", 500, -250, null, false),
  ];
  expect(rank(rows).map((r) => [r.name, r.place])).toEqual([
    ["A", 1],
    ["B", 1],
    ["C", 3],
    ["D", 4],
    ["E", 5],
  ]);
  expect(rank(rows, "rate").map((r) => [r.name, r.rate])).toEqual([
    ["C", 100],
    ["B", 20],
    ["A", 0],
  ]);
  expect(rank(rows, "profit").map((r) => [r.name, r.profit])).toEqual([
    ["D", 1700],
    ["C", 1000],
    ["B", 400],
    ["A", 0],
    ["E", -250],
  ]);
  expect(score("t", 20000001, 1, 20000000, true).rate).toBe(0.000005);
});
