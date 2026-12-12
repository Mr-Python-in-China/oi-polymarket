import { test, expect, vi } from "vitest";

import {
  prepareRequest,
  loadPending,
  savePending,
  bestPrice,
} from "../../app/market/orders";
import type { Action, Order, Choice } from "../../app/market/types";

const order: Action = {
  kind: "order",
  event: "e",
  choice: "c",
  side: "BUY",
  price: 200,
  quantity: 10,
};
test("lost responses survive refresh, account changes and intervening actions; confirmed identical tickets get a new key", () => {
  const map = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => map.get(k),
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  });
  try {
    const first = prepareRequest(order, []);
    const other = prepareRequest(
      { kind: "set", event: "e", quantity: 1 },
      first.rows,
    );
    savePending("a", other.rows);
    expect(loadPending("b")).toEqual([]);
    expect(prepareRequest(order, loadPending("a")).key).toBe(first.key);
    savePending(
      "a",
      other.rows.filter((v) => v.key !== first.key),
    );
    expect(prepareRequest(order, loadPending("a")).key).not.toBe(first.key);
    expect(loadPending("a")[0].key).toBe(other.key);
  } finally {
    vi.unstubAllGlobals();
  }
});
test("self-only levels are skipped; shared prices and zero bids remain executable", () => {
  const choice = {
    id: "c",
    price: null,
    levels: [
      ["SELL", 300, 2],
      ["SELL", 500, 3],
      ["BUY", 0, 4],
    ],
  } as Choice;
  const mine = {
    choice: "c",
    side: "SELL",
    state: "PARTIALLY_FILLED",
    remaining: 2,
    price: 300,
  } as Order;
  expect(bestPrice(choice, "BUY", [mine])).toBe(500);
  expect(bestPrice(choice, "BUY", [{ ...mine, remaining: 1 }])).toBe(300);
  expect(bestPrice(choice, "SELL", [mine])).toBe(0);
});
