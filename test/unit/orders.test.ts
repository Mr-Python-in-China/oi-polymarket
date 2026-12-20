import { test, expect, vi } from "vitest";

import { normalizeMarketCommand } from "../../app/market/commands";
import type { Choice } from "../../app/market/types";
import { bestPrice } from "../../app/trading/bestPrice";
import {
  prepareRequest,
  loadPending,
  savePending,
  type PendingCommand,
} from "../../app/trading/pendingRequests";

const order: PendingCommand = {
  kind: "order",
  marketId: "e",
  choice: "c",
  side: "BUY",
  price: 200,
  quantity: 10,
};
test.each([
  order,
  { kind: "set", marketId: "e", quantity: 1 },
  { kind: "cancelAll", marketId: "e" },
] satisfies PendingCommand[])(
  "reuses the pending key for a legacy $kind command",
  (action) => {
    const { marketId, ...fields } = action;
    const legacy = {
      cmd: JSON.stringify({ ...fields, event: marketId }),
      key: "old-key",
    };
    expect(prepareRequest(action, [legacy])).toEqual({
      key: "old-key",
      rows: [legacy],
    });
    expect(normalizeMarketCommand({ ...action, event: marketId })).toEqual(
      action,
    );
    expect(
      normalizeMarketCommand({ ...action, event: "different" }),
    ).toBeNull();
  },
);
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
      { kind: "set", marketId: "e", quantity: 1 },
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
test("own levels, shared prices and zero bids remain executable", () => {
  const choice = {
    id: "c",
    price: null,
    levels: [
      ["SELL", 300, 2],
      ["SELL", 500, 3],
      ["BUY", 0, 4],
    ],
  } as Choice;
  expect(bestPrice(choice, "BUY")).toBe(300);
  expect(bestPrice(choice, "SELL")).toBe(0);
});
