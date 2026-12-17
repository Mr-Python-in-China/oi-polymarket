import { expect, test } from "vitest";

import {
  beijingDate,
  clockValue,
  monthDays,
  moveDay,
  moveMonth,
} from "../../app/market/components/shared/dates";
test("Beijing midnight is independent of the browser timezone", () => {
  const t = Date.parse("2026-12-31T16:00:00Z");
  expect(beijingDate(t - 1)).toBe("2026-12-31");
  expect(beijingDate(t)).toBe("2027-01-01");
  expect(Date.parse(clockValue("2027-01-01", "0", "0") + ":00+08:00")).toBe(t);
});
test("a calendar grid starts on Monday and includes leap and boundary days", () => {
  const days = monthDays("2024-02-15");
  expect(days).toHaveLength(42);
  expect(days[0]).toBe("2024-01-29");
  expect(days[31]).toBe("2024-02-29");
  expect(moveDay("2024-03-01", -1)).toBe("2024-02-29");
  expect(moveMonth("2024-01-31", 1)).toBe("2024-02-29");
  expect(moveMonth("2026-03-31", -1)).toBe("2026-02-28");
  expect(moveMonth("2026-12-03", 1)).toBe("2027-01-03");
});
test("time fields keep minutes and reject missing or impossible times", () => {
  const day = "2026-12-14";
  expect(clockValue(day, "8", "5")).toBe(day + "T08:05");
  expect(clockValue(day, "23", "59")).toBe(day + "T23:59");
  for (const [h, m] of [
    ["24", "0"],
    ["3", "60"],
    ["", "5"],
    ["11", ""],
    ["-1", "20"],
    ["9", "2.5"],
  ])
    expect(clockValue(day, h, m)).toBe("");
});
