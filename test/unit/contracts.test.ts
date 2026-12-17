import { test, expect } from "vitest";

import { marketValue } from "../../app/market/components/shared/format";
import type { Market } from "../../app/market/contracts/book";
import {
  payout,
  implied,
  validBounds,
  quotePrice,
} from "../../app/market/domain/numeric";
test("linear settlement rounds once and conserves the full set", () => {
  const b = { min: 0, max: 600, unit: "分" };
  expect(payout(b, 0)).toEqual([0, 1000]);
  expect(payout(b, 480)).toEqual([800, 200]);
  expect(payout(b, 600)).toEqual([1000, 0]);
  expect(implied(b, 800)).toBe(480);
  expect(implied(b, 200, 1)).toBe(480);
  const ranks = { min: 1, max: 101, unit: "名" };
  expect(payout(ranks, 1)).toEqual([0, 1000]);
  expect(payout(ranks, 50.55)).toEqual([496, 504]);
  for (let i = 0; i <= 1000; i++) {
    const [a, c] = payout(ranks, implied(ranks, i));
    expect(a + c).toBe(1000);
    expect(a).toBe(i);
  }
  expect(validBounds({ ...b, min: 600 })).toBe(false);
  for (const n of [-1, 601, NaN, Infinity, 0.005])
    expect(() => payout(b, n)).toThrow("结果须在设定区间内");
});

test("all 1,001 limits round trip on both sides even for negative, one-cent and extreme spans", () => {
  for (const [min, max] of [
    [0, 0.01],
    [0, 1],
    [0, 5],
    [0, 10],
    [0, 600],
    [-0.01, 0],
    [-5, 1],
    [-1000000, 1000000],
    [999999.99, 1000000],
  ]) {
    const b = { min, max, unit: "分" };
    for (const side of [0, 1]) {
      const changed = [];
      for (let p = 0; p <= 1000; p++)
        if (quotePrice(b, implied(b, p, side), side) !== p) changed.push(p);
      expect(changed).toEqual([]);
    }
  }
  const small = { min: 0, max: 0.01, unit: "分" };
  expect(implied(small, 500)).toBe(0.005);
  expect(quotePrice(small, 0.005)).toBe(500);
  expect(() => quotePrice(small, 0.000001)).toThrow(/五位小数/);
  expect(() => payout(small, 0.005)).toThrow(/两位小数/);
});
test("a direction with no trades never borrows a quote from its opposite", () => {
  const m = {
    numeric: { min: 0, max: 600, unit: "分", result: null },
    choices: [{ price: null }, { price: 200 }],
  } as Market;
  expect(marketValue(m, 0)).toBe("—");
  expect(marketValue(m, 1)).toBe("480分");
  expect(marketValue({ ...m, numeric: { ...m.numeric!, result: 0 } }, 0)).toBe(
    "0分",
  );
});
