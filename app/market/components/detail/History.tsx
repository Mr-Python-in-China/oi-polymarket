import { useMemo, useState } from "react";

import type { Choice, Market } from "~/market/contracts/book";
import { implied } from "~/market/domain/numeric";

import { Trend } from "../shared/art";
import { marketValue, timeText } from "../shared/format";

export function History({
  c,
  now,
  m,
  index,
}: {
  c: Choice;
  now: number;
  m: Market;
  index: number;
}) {
  const b = m.numeric;
  const [range, set] = useState(7);
  const points = useMemo(
    () =>
      range
        ? c.history.filter(([t]) => t >= now - range * 86400000 - 10000)
        : c.history,
    [c.history, now, range],
  );
  const series = useMemo(
    () =>
      b && index === 1
        ? points.map(([t, v]): [number, number] => [t, 1000 - v])
        : points,
    [b, index, points],
  );
  const delta = series.length > 1 ? series.at(-1)![1] - series[0][1] : 0;
  const shownDelta = b
    ? Math.abs(Number(((delta * (b.max - b.min)) / 1000).toFixed(5)))
    : Math.abs(delta) / 10;
  return (
    <>
      <div className="chartTop">
        <div className={"quote" + (b ? " numericQuote" : "")}>
          <b>{marketValue(m, index)}</b>
          <span
            data-tip="所选区间的成交变化"
            className={delta >= 0 ? "green" : "red"}
          >
            {shownDelta === 0
              ? ""
              : (delta > 0 ? "▲ " : "▼ ") +
                shownDelta +
                (b ? b.unit : " 个百分点")}
          </span>
        </div>
        <div className="ranges" aria-label="时间范围">
          {(
            [
              ["1天", 1],
              ["1周", 7],
              ["1月", 30],
              ["全部", 0],
            ] as const
          ).map(([label, d]) => (
            <button
              key={label}
              aria-pressed={d === range}
              onClick={() => set(d)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className={"graph" + (b ? " numGraph" : "")}>
        <Trend
          points={series}
          formatPrice={b ? (v) => implied(b, v) + b.unit : undefined}
        />
        {points.length >= 2 && (
          <div className="xAxis">
            {[0, 1, 2, 3, 4, 5].map((i) => {
              const t =
                points[0][0] + ((points.at(-1)![0] - points[0][0]) * i) / 5;
              return (
                <span key={i}>
                  {timeText(t).slice(
                    ...(range === 1 ? ([11, 16] as const) : ([5, 10] as const)),
                  )}
                </span>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
