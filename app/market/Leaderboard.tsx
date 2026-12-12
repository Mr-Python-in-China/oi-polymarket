import { useRef, useState } from "react";

import { Coin, Icon } from "./art";
import { type Book, number, timeText } from "./types";
import { type Metric, rank } from "./valuation";

const rateText = (n: number | null) =>
  n === null
    ? "—"
    : (n > 0 ? "+" : "") +
      n.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits:
          Math.abs(n) >= 1 ? 2 : Math.abs(n) >= 0.01 ? 3 : 6,
      }) +
      "%";
const tone = (n: number | null) =>
  n === null || n === 0 ? "" : n > 0 ? "green" : "red";

function Podium() {
  return (
    <svg
      className="podium"
      aria-hidden="true"
      width="104"
      height="76"
      viewBox="0 0 104 76"
    >
      <path d="M6 38h30v30H6a3 3 0 0 1-3-3V41a3 3 0 0 1 3-3Z" fill="#87b1ff" />
      <path d="M68 46h30a3 3 0 0 1 3 3v16a3 3 0 0 1-3 3H68Z" fill="#aecaff" />
      <rect x="33" y="26" width="38" height="42" rx="4" fill="#2367ed" />
      <path
        d="m52 1 3.8 7.2 8.2 1.1-6 5.7 1.6 8-7.6-3.8-7.6 3.8 1.6-8-6-5.7 8.2-1.1Z"
        fill="#ffb224"
      />
      <path d="m52 1 1.9 9.5L40 9.3l8.2-1.1Z" fill="#ffdd66" />
      <path
        d="M18 14v10m-5-5h10m64 4v10m-5-5h10"
        stroke="#76a6fb"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <g
        fill="none"
        stroke="white"
        strokeWidth="3.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M48 42l5-4v16M15 49c1-5 10-4 8 1-1 2-5 5-8 8h9M82 52h8l-5 4c8-1 6 9-3 6" />
      </g>
    </svg>
  );
}

function Place({ n }: { n: number }) {
  if (n > 3) return <span>{n}</span>;
  return (
    <span className={"medal medal" + n}>
      <svg width="28" height="32" viewBox="0 0 28 32" aria-hidden="true">
        <path
          d="M6 17h16l4 13-7-2-3 4-2-7-2 7-3-4-7 2Z"
          fill="currentColor"
          opacity=".72"
        />
        <circle cx="14" cy="13" r="12.5" fill="currentColor" />
        <circle
          cx="14"
          cy="13"
          r="10"
          fill="white"
          fillOpacity=".52"
          stroke="white"
          strokeWidth="1"
        />
      </svg>
      <b>{n}</b>
    </span>
  );
}

const palettes = [
  "#dbe8ff",
  "#daf5ef",
  "#f0e6ff",
  "#ffebd8",
  "#ffe1eb",
  "#dcefff",
];
function initialBadge(name: string) {
  const hash = Array.from(name).reduce(
    (h, c) => (h * 31 + c.charCodeAt(0)) >>> 0,
    0,
  );
  return (
    <span
      className="playerBadge"
      aria-hidden="true"
      style={{ backgroundColor: palettes[hash % palettes.length] }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function Leaderboard({
  book,
  portfolio,
}: {
  book: Book;
  portfolio: () => void;
}) {
  const [metric, setMetric] = useState<Metric>("assets");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(25);
  const [examples, setExamples] = useState(() => {
    if (!book.preview) return false;
    try {
      return localStorage.getItem("oim:examples") !== "hide";
    } catch {
      return true;
    }
  });
  const mine = useRef<HTMLTableRowElement>(null);
  const rows = rank(
    book.standings.filter((r) => !r.sample || examples),
    metric,
  );
  const index = rows.findIndex((r) => r.me);
  const me = rows[index];
  const own = book.standings.find((r) => r.me);
  const filtered = rows.filter((r) =>
    r.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  function locate() {
    setQuery("");
    setLimit(Math.max(limit, index + 1));
    requestAnimationFrame(() =>
      mine.current?.scrollIntoView({ block: "center" }),
    );
  }
  if (!book.viewer)
    return (
      <section className="portfolio board">
        <h1>资产排行榜</h1>
        <div className="panel boardEmpty">
          <Icon name="trophy" size={38} />
          <h2>登录后查看资产榜</h2>
          <p className="muted">比较选手的虚拟金牌总资产和收益率。</p>
          <a className="primary" href="/login?redirectTo=%2F%3Fleaderboard%3D1">
            登录 Codeforces
          </a>
        </div>
      </section>
    );
  return (
    <section className="portfolio board">
      <div className="row">
        <h1>资产排行榜</h1>
        <button className="viewbtn boardWallet" onClick={portfolio}>
          <Icon name="portfolio" size={16} />
          我的资产
        </button>
      </div>
      <div className="boardSummary">
        <Podium />
        <div>
          <span>我的排名</span>
          <strong className="blue">
            {me ? "#" + me.place : "—"} <small>/ {rows.length}</small>
          </strong>
        </div>
        <div>
          <span>我的总资产</span>
          <strong>
            <Coin />
            {own ? number(own.assets) : "—"}
          </strong>
        </div>
        <div>
          <span>收益率</span>
          <strong className={tone(own?.rate ?? null)}>
            {rateText(own?.rate ?? null)}
          </strong>
        </div>
        <button className="locate" onClick={locate} disabled={!me}>
          <Icon name="target" size={16} />
          定位到我
        </button>
      </div>
      <div className="row boardControls">
        <div className="boardTabs" role="group" aria-label="排序方式">
          {(["assets", "rate"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={metric === key}
              onClick={() => {
                setMetric(key);
                setLimit(25);
              }}
            >
              {key === "assets" ? "总资产" : "收益率"}
            </button>
          ))}
        </div>
        <label className="playerSearch">
          <Icon name="search" size={17} />
          <input
            aria-label="搜索选手"
            type="search"
            placeholder="搜索选手"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(25);
            }}
          />
        </label>
      </div>
      {book.preview && (
        <div className="row boardNotice">
          <span>
            {examples
              ? "除你之外均为模拟选手，成绩固定。"
              : "当前只显示你的模拟账户。"}
          </span>
          <button
            className="blue"
            onClick={() => {
              try {
                localStorage.setItem(
                  "oim:examples",
                  examples ? "hide" : "show",
                );
              } catch {}
              setExamples(!examples);
              setQuery("");
              setLimit(25);
            }}
          >
            {examples ? "隐藏模拟选手" : "显示模拟选手"}
          </button>
        </div>
      )}
      <div className="panel scoreTable">
        <table aria-label={metric === "assets" ? "总资产排名" : "收益率排名"}>
          <thead>
            <tr>
              <th scope="col">排名</th>
              <th scope="col">选手</th>
              <th
                scope="col"
                aria-sort={metric === "assets" ? "descending" : undefined}
              >
                总资产<span>（金牌）</span>
                {metric === "assets" && " ↓"}
              </th>
              <th
                scope="col"
                aria-sort={metric === "rate" ? "descending" : undefined}
              >
                收益率{metric === "rate" && " ↓"}
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((r) => (
              <tr
                key={r.name}
                ref={r.me ? mine : undefined}
                className={r.me ? "myRow" : ""}
              >
                <td>
                  <Place n={r.place} />
                </td>
                <th scope="row">
                  <div className="player">
                    {initialBadge(r.name)}
                    <span title={r.name}>{r.name}</span>
                    {r.me && <em>我</em>}
                  </div>
                </th>
                <td>{number(r.assets)}</td>
                <td
                  className={tone(r.rate)}
                  title={r.rate === null ? "初始金牌未知或为零" : r.rate + "%"}
                >
                  {rateText(r.rate)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <div className="boardEmpty" role="status">
            <p>{query.trim() ? "没有符合条件的选手" : "暂无可比较的成绩"}</p>
            {query.trim() && (
              <button className="blue" onClick={() => setQuery("")}>
                清空搜索
              </button>
            )}
          </div>
        )}
        {filtered.length > limit && (
          <button className="more soft" onClick={() => setLimit((n) => n + 25)}>
            加载更多
          </button>
        )}
      </div>
      <div className="row boardInfo">
        <span>
          {rows.length} 位选手 · {timeText(book.now).slice(11)} 更新
        </span>
        <span>每 30 秒刷新</span>
      </div>
      <details className="boardRules">
        <summary>排名和估值规则</summary>
        <p>
          总资产 = 可用金牌 + 未成交买单冻结的金牌 +
          持仓估值。挂在卖单上的份额也计入持仓。
        </p>
        <p>
          同一市场每个选项各一份组成一套，每套值 1,000
          金牌。其余份额按最新成交价估值。仅一个选项缺价时，用 1,000
          减去其他选项价格之和，最低计 0。多个选项缺价时，缺价的零散份额暂计 0。
        </p>
        <p>
          收益率 =（总资产 − 初始金牌）÷
          初始金牌。初始金额缺失或为零时不参加收益率排名。收益率排名保留六位小数，表格简略显示。相同成绩并列，后续名次顺延。估值会随成交变化，金牌仅供模拟。
        </p>
      </details>
    </section>
  );
}
