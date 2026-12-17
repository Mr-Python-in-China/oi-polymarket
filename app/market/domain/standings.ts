import type { Standing } from "../contracts/book";

export function score(
  name: string,
  cash: number,
  profit: number,
  initial: number | null,
  me: boolean,
): Standing {
  // Six percentage decimals let a one-gold change count at typical starting balances.
  const rate =
    initial && initial > 0
      ? Math.round((profit * 100000000) / initial) / 1000000
      : null;
  return {
    name,
    cash,
    profit,
    rate,
    me,
  };
}

export type Metric = "cash" | "rate" | "profit";
export function rank(rows: Standing[], metric: Metric = "cash") {
  const sorted = rows
    .filter((r) => r[metric] !== null)
    .sort(
      (a, b) =>
        (b[metric] ?? 0) - (a[metric] ?? 0) ||
        (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
    );
  let place = 0;
  return sorted.map((r, i) => {
    if (i === 0 || r[metric] !== sorted[i - 1][metric]) place = i + 1;
    return { ...r, place };
  });
}
