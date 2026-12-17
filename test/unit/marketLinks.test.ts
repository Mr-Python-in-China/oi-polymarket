import { expect, test } from "vitest";

import { link, readView } from "../../app/market/components/shared/marketLinks";
import type { Book, Market } from "../../app/market/contracts/book";

const market = { id: "9007199254740993", choices: [{}, {}] } as Market;
const guest: Book = {
  markets: [market],
  viewer: null,
  orders: [],
  standings: [],
  now: 0,
};
const viewer = { name: "test", balance: 1, admin: false, autoCancel: true };

test("market links preserve string IDs and only select existing outcomes", () => {
  expect(link(market)).toBe("/event/9007199254740993");
  expect(link(market, 1)).toBe("/event/9007199254740993?outcome=1");
  expect(readView(guest, "?leaderboard=1&outcome=1", market.id)).toMatchObject({
    mode: "detail",
    choice: 1,
  });
  for (const value of ["-1", "0.5", "2", "NaN"]) {
    expect(readView(guest, "?outcome=" + value, market.id).choice).toBe(0);
  }
});

test("query flags preserve view priority and viewer restrictions", () => {
  const search = "?portfolio&create&type=numeric&q=NOI+2026&category=NOI";
  expect(readView(guest, search)).toMatchObject({
    mode: "home",
    modal: "",
    filter: "数值预测",
    query: "NOI 2026",
    category: "NOI",
  });
  const account = { ...guest, viewer };
  expect(readView(account, search)).toMatchObject({
    mode: "portfolio",
    modal: "",
  });
  expect(readView(account, search + "&leaderboard").mode).toBe("leaderboard");
  expect(
    readView(
      { ...guest, viewer: { ...viewer, admin: true } },
      "?create&type=independent",
    ),
  ).toMatchObject({ modal: "create", filter: "独立判断" });
});
