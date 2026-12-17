import { useId, useMemo, useState } from "react";

import type { Point } from "~/market/contracts/book";

import { pct, timeText } from "./format";
const paths = {
  minus: "M5 12h14",
  calendar:
    "M5 5h14a2 2 0 0 1 2 2v13H3V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M3 10h18M8 14h2m4 0h2M8 17h2",
  search: "M20.5 20.5l-5-5 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
  trophy:
    "M6 3h12v5a6 6 0 0 1-12 0V3Z M6 5H2a6 6 0 0 0 5 6 M18 5h4a6 6 0 0 1-5 6 M12 14v4m-4 3h8l-1-3H9Z",
  target:
    "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  up: "M2 17l7-7 5 4 8-9 M15 5h7v7",
  bookmark: "M6 3h12a1 1 0 0 1 1 1v17l-7-5-7 5V4a1 1 0 0 1 1-1Z",
  plus: "M12 5v14 M5 12h14",
  close: "M5 5l14 14 M19 5 5 19",
  down: "M6 9l6 6 6-6",
  chart: "M4 20V10 M10 20V4 M16 20v-8 M22 20V7",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v5l3 2",
  settings:
    "M3 7h10m4 0h4M3 17h4m4 0h10M17 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  portfolio: "M12 3a9 9 0 1 0 9 9h-9V3Z M16 2.5V8h5.5A8.5 8.5 0 0 0 16 2.5Z",
  spark: "m12 2-2.5 7.5L2 12l7.5 2.5L12 22l2.5-7.5L22 12l-7.5-2.5L12 2Z",
  book: "M3 4h7a2 2 0 0 1 2 2v15a3 3 0 0 0-3-3H3V4ZM21 4h-7a2 2 0 0 0-2 2v15a3 3 0 0 1 3-3h6V4Z",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5 M12 7.5v.5",
  check: "m4 12 5 5L20 6",
  sort: "M4 6h16 M4 12h11 M4 18h6",
  home: "M3 10 12 3l9 7v11h-6v-7H9v7H3z",
  fire: "M12 2c1 6-6 6-4 11-2-1-3-3-3-3-4 8 3 12 7 12s10-3 8-11C19 8 16 5 12 2Z M12 21c-5-2-2-5 1-8 1 4 4 5-1 8Z",
  back: "M19 12H5 M11 6l-6 6 6 6",
  user: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 1 1 16 0",
  list: "M4 5h16M4 12h16M4 19h16",
};
export function Icon({
  name,
  size = 18,
  solid = false,
}: {
  name: keyof typeof paths;
  size?: number;
  solid?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={solid ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Brand() {
  return (
    <a href="/" className="brand" aria-label="OI Market 首页">
      <svg viewBox="0 0 38 38" width="35" height="35" aria-hidden="true">
        <rect width="38" height="38" rx="10" fill="#175cf6" />
        <path d="M6 24 15 9l6 10L30 5v9l-9 15-6-10-5 9H6Z" fill="white" />
        <path d="m24 28 7-11v11Z" fill="#92d4ff" />
      </svg>
      OI Market
    </a>
  );
}
export function Coin() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" aria-label="金牌">
      <circle cx="12" cy="12" r="10.8" fill="#f3a51c" />
      <circle
        cx="12"
        cy="12"
        r="8.4"
        fill="#ffca42"
        stroke="#ffe794"
        strokeWidth="1.6"
      />
      <path
        d="m12 5 2.1 4.3 4.7.8-3.4 3.4.9 4.7-4.3-2.3-4.3 2.3.9-4.7-3.4-3.4 4.7-.8Z"
        fill="#fff3bc"
      />
    </svg>
  );
}
export function Badge({
  category,
  size = 46,
  index = 0,
}: {
  category: string;
  size?: number;
  index?: number;
}) {
  const key =
    category === "NOI"
      ? index === 5
        ? "medal"
        : index === 12
          ? "graph"
          : "noi"
      : category === "Codeforces"
        ? index === 6
          ? "speed"
          : "cf"
        : category === "ICPC"
          ? "icpc"
          : category === "AtCoder"
            ? "at"
            : category === "训练赛"
              ? "code"
              : "graph";
  const color = {
    noi: "#1136a9",
    cf: "#f2f6fc",
    icpc: "#112c52",
    at: "#221f35",
    code: "#6a36d7",
    speed: "#e05628",
    medal: "#c63048",
    graph: "#047676",
  }[key];
  const id = useId().replaceAll(":", "");
  return (
    <svg
      className="badge"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x2="1" y2="1">
          <stop stopColor={color} />
          <stop offset="1" stopColor={key === "noi" ? "#398afa" : color} />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill={"url(#" + id + ")"} />
      {key === "noi" && (
        <>
          <path
            d="M0 55 26 10l15 24L55 9l9 14v34L0 64Z"
            fill="#fff"
            opacity=".12"
          />
          <path
            d="M6 47 25 15l10 17 6-9 17 24H47l-7-11-6 9-9-15-10 17Z"
            fill="white"
          />
          <path
            fill="#ffc447"
            d="m45 9 2 5 6 .3-4.5 3.7 1 6-4.5-3.5-5 3.5 1.6-6-4.6-3.7 6-.3Z"
          />
        </>
      )}
      {key === "cf" && (
        <>
          <rect x="10" y="22" width="13" height="27" rx="3" fill="#f7c342" />
          <rect x="26" y="12" width="13" height="37" rx="3" fill="#2480cb" />
          <rect x="42" y="28" width="13" height="21" rx="3" fill="#de4437" />
        </>
      )}
      {key === "icpc" && (
        <>
          <path
            stroke="#e0edf9"
            strokeWidth="1.5"
            fill="none"
            d="M17 34q1 10 16 21M31 23l2 32M47 36Q45 49 33 55"
          />
          {[
            [17, 27, "#ef3655"],
            [31, 18, "#ffcb31"],
            [46, 28, "#279dfa"],
          ].map(([x, y, v]) => (
            <g key={x} transform={"translate(" + x + " " + y + ")"}>
              <ellipse rx="9" ry="11" fill={String(v)} />
              <path
                d="M-5 0q0-6 5-7"
                fill="none"
                stroke="white"
                strokeWidth="2"
                opacity=".8"
              />
            </g>
          ))}
        </>
      )}
      {key === "at" && (
        <>
          <path d="M12 48 29 13h6l17 35H41l-9-21-9 21Z" fill="white" />
          <circle cx="32" cy="43" r="5" fill="#e3bc7b" />
          <path d="m45 10 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#e3bc7b" />
        </>
      )}
      {key === "code" && (
        <path
          d="m21 20-12 12 12 12m22-24 12 12-12 12M37 13 26 51"
          fill="none"
          stroke="white"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {key === "speed" && (
        <path d="m37 5-25 31h16l-4 23 28-35H35Z" fill="#ffe297" />
      )}
      {key === "medal" && (
        <>
          <path d="m10 8 17 30h10L54 8H40l-8 13-8-13Z" fill="#fff" />
          <circle cx="32" cy="40" r="15" fill="#ffd753" />
          <path
            d="M32 29 35 37 43 38 37 43 39 51 32 46 25 51 27 43 21 38 29 37Z"
            fill="#e9930b"
          />
        </>
      )}
      {key === "graph" && (
        <g fill="#b3ffdb" stroke="#fff" strokeWidth="3">
          <path d="M15 22 44 14 49 46 23 50 15 22 49 46" fill="none" />
          {[
            [15, 22],
            [44, 14],
            [49, 46],
            [23, 50],
          ].map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="6" />
          ))}
        </g>
      )}
    </svg>
  );
}
export function Trend({
  points,
  mini = false,
  formatPrice,
}: {
  points: Point[];
  mini?: boolean;
  formatPrice?: (v: number) => string;
}) {
  if (points.length < 2)
    return mini ? null : (
      <div className="quietChart">
        {points.length ? "再成交一笔即可显示价格走势" : "暂无成交记录"}
      </div>
    );
  return <Plot points={points} mini={mini} formatPrice={formatPrice} />;
}

function Plot({
  points,
  mini,
  formatPrice,
}: {
  points: Point[];
  mini: boolean;
  formatPrice?: (v: number) => string;
}) {
  const [focus, setFocus] = useState<number | null>(null);
  const uid = useId().replaceAll(":", "");
  // Moving the crosshair only changes the cursor, not the SVG geometry.
  const { ys, low, high, X, Y, d, xs } = useMemo(() => {
    const ys = points.map((p) => p[1]),
      t0 = points[0][0],
      t1 = points.at(-1)![0];
    const low = Math.max(0, Math.floor((Math.min(...ys) - 25) / 50) * 50),
      high = Math.min(1000, Math.ceil((Math.max(...ys) + 25) / 50) * 50);
    const X = (i: number) =>
      t1 === t0
        ? (600 * i) / (points.length - 1)
        : (600 * (points[i][0] - t0)) / (t1 - t0);
    const Y = (v: number) => 6 + (142 * (high - v)) / Math.max(1, high - low);
    const d = points
      .map(
        (p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p[1]).toFixed(1),
      )
      .join(" ");
    return { ys, low, high, X, Y, d, xs: points.map((_, i) => X(i)) };
  }, [points]);
  const stroke = mini
    ? ys[ys.length - 1] >= ys[0]
      ? "#09ac74"
      : "#f25463"
    : "#2168f7";
  const pick = focus == null ? null : Math.min(focus, points.length - 1);
  return (
    <div
      className={mini ? "sparkline" : "plot"}
      onPointerLeave={() => setFocus(null)}
      onPointerMove={
        mini
          ? undefined
          : (e) => {
              const box = e.currentTarget.getBoundingClientRect(),
                x = (600 * (e.clientX - box.left)) / box.width;
              let left = 0,
                right = xs.length - 1;
              while (left < right) {
                const mid = (left + right) >>> 1;
                if (xs[mid] < x) left = mid + 1;
                else right = mid;
              }
              const nearest =
                left && x - xs[left - 1] <= xs[left] - x ? left - 1 : left;
              if (nearest !== focus) setFocus(nearest);
            }
      }
    >
      <svg
        viewBox="0 0 600 155"
        preserveAspectRatio="none"
        aria-label={formatPrice ? "成交价对应的预测值走势" : "成交价格走势"}
      >
        <defs>
          <linearGradient id={uid} x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={stroke} stopOpacity={mini ? ".14" : ".18"} />
            <stop offset="1" stopColor={stroke} stopOpacity=".008" />
          </linearGradient>
        </defs>
        {!mini &&
          [6, 53, 101, 148].map((y) => (
            <path
              key={y}
              d={"M0 " + y + "H600"}
              stroke="#e1e6ef"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        <path d={d + "L600 155H0Z"} fill={"url(#" + uid + ")"} />
        <path
          d={d}
          fill="none"
          stroke={stroke}
          strokeWidth={mini ? 1.7 : 2.45}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {!mini && (
        <>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="yAxis" style={{ top: 4 + i * 30.5 + "%" }}>
              {formatPrice
                ? formatPrice(high - ((high - low) * i) / 3)
                : Math.round((high - ((high - low) * i) / 3) / 10) + "%"}
            </span>
          ))}
          <span
            className="endDot"
            style={{ top: (Y(ys.at(-1)!) * 100) / 155 + "%" }}
          />
          {pick != null && (
            <>
              <span className="hair" style={{ left: X(pick) / 6 + "%" }} />
              <div
                className="tip"
                style={{ left: Math.min(82, Math.max(18, X(pick) / 6)) + "%" }}
              >
                {timeText(points[pick][0]).slice(5)}　
                {(formatPrice ?? pct)(points[pick][1])}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
