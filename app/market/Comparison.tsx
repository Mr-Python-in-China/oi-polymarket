import { Button } from "antd";
import { useMemo, useState } from "react";

import { type Choice, type Point, pct, timeText } from "./types";

const inks = [
  "#1762f5",
  "#db720e",
  "#009466",
  "#9653dd",
  "#d04369",
  "#0794ad",
  "#aa531c",
  "#5968d5",
  "#938300",
  "#1279a0",
  "#a23fab",
  "#296548",
  "#ad4146",
  "#5f6c80",
  "#298386",
  "#6939ae",
];
const windows = [
  ["1天", 1],
  ["1周", 7],
  ["1月", 30],
  ["全部", 0],
] as const;
const y = (price: number) => 146 - price * 0.139;
function priceAt(points: Point[], time: number) {
  let lo = 0,
    hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid][0] <= time) lo = mid + 1;
    else hi = mid;
  }
  return points[lo - 1]?.[1] ?? null;
}
export function Comparison({
  choices,
  now,
  home = false,
}: {
  choices: Choice[];
  now: number;
  home?: boolean;
}) {
  const ChartButton = home ? Button : "button";
  const [days, setDays] = useState(7);
  const [hidden, setHidden] = useState<string[]>([]);
  const [hover, focus] = useState<number | null>(null);
  const { first, last, series } = useMemo(() => {
    const from = days ? now - days * 86400000 : 0;
    const parts = choices.map((c) => c.history.filter((p) => p[0] >= from));
    const first = Math.min(...parts.map((a) => a[0]?.[0] ?? Infinity));
    const last = Math.max(...parts.map((a) => a.at(-1)?.[0] ?? -Infinity));
    const x = (t: number) =>
      first === last ? 300 : (600 * (t - first)) / (last - first);
    const series = choices.map((c, i) => {
      const points = parts[i],
        end = points.at(-1);
      const path = points
        .map(
          ([t, p], j) =>
            (j ? "L" : "M") + x(t).toFixed(2) + " " + y(p).toFixed(2),
        )
        .join(" ");
      return {
        c,
        points,
        path,
        endX: end ? x(end[0]) : 0,
        endY: end ? y(end[1]) : 0,
        color: inks[i % inks.length],
      };
    });
    return { first, last, series };
  }, [choices, days, now]);
  const stamp = hover === null ? null : first + (last - first) * hover;
  const any = series.some((s) => s.points.length && !hidden.includes(s.c.id));
  return (
    <div className="compare">
      <div className="chartTop">
        <b>{stamp === null || !any ? "概率走势" : timeText(stamp).slice(5)}</b>
        <div className="ranges" aria-label="时间范围">
          {windows.map(([label, n]) => (
            <ChartButton
              key={n}
              aria-pressed={n === days}
              onClick={() => {
                setDays(n);
                focus(null);
              }}
            >
              {label}
            </ChartButton>
          ))}
        </div>
      </div>
      <div className="graph">
        {!any ? (
          <div className="quietChart">所选时段暂无成交记录</div>
        ) : (
          <>
            <div
              className="plot"
              onPointerLeave={() => focus(null)}
              onPointerMove={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                focus(
                  Math.min(
                    1,
                    Math.max(0, Math.round(e.clientX - box.left) / box.width),
                  ),
                );
              }}
            >
              <svg
                role="img"
                aria-label="各选项成交概率走势"
                viewBox="0 0 600 155"
                preserveAspectRatio="none"
              >
                {[0, 250, 500, 750, 1000].map((n) => (
                  <path
                    key={n}
                    d={"M0 " + y(n) + "H600"}
                    stroke="#dfe6f0"
                    strokeDasharray="3 4"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
                {series.map(
                  (s) =>
                    s.points.length > 0 &&
                    !hidden.includes(s.c.id) && (
                      <path
                        key={s.c.id}
                        d={s.path}
                        fill="none"
                        stroke={s.color}
                        strokeWidth="2.25"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    ),
                )}
              </svg>
              {[0, 250, 500, 750, 1000].map((n) => (
                <span
                  className="yAxis"
                  key={n}
                  style={{ top: (y(n) * 100) / 155 + "%" }}
                >
                  {n / 10}%
                </span>
              ))}
              {series.map(
                (s) =>
                  s.points.length > 0 &&
                  !hidden.includes(s.c.id) && (
                    <i
                      className="compareDot"
                      key={s.c.id}
                      style={{
                        top: (s.endY * 100) / 155 + "%",
                        left: s.endX / 6 + "%",
                        background: s.color,
                      }}
                    />
                  ),
              )}
              {hover !== null && (
                <span className="hair" style={{ left: hover * 100 + "%" }} />
              )}
            </div>
            <div className="xAxis">
              {(first === last ? [0] : [0, 1, 2, 3, 4]).map((i) => (
                <span key={i}>
                  {timeText(first + ((last - first) * i) / 4).slice(
                    ...(last - first <= 86400000
                      ? ([11, 16] as const)
                      : ([5, 10] as const)),
                  )}
                </span>
              ))}
            </div>
          </>
        )}
      </div>
      <div className="seriesKeys" aria-label="切换走势">
        {series.map((s) => {
          const visible = !hidden.includes(s.c.id);
          return (
            <ChartButton
              key={s.c.id}
              aria-pressed={visible}
              aria-label={(visible ? "隐藏" : "显示") + s.c.title + "走势"}
              disabled={visible && hidden.length === series.length - 1}
              onClick={() =>
                setHidden(
                  visible
                    ? [...hidden, s.c.id]
                    : hidden.filter((id) => id !== s.c.id),
                )
              }
            >
              <i style={{ background: s.color }} />
              {s.c.title}{" "}
              <b>
                {pct(stamp === null ? s.c.price : priceAt(s.points, stamp))}
              </b>
            </ChartButton>
          );
        })}
      </div>
    </div>
  );
}
