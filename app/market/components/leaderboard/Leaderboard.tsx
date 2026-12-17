import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { Book } from "~/market/contracts/book";
import type { Execute } from "~/market/contracts/market";
import { type Metric, rank } from "~/market/domain/standings";

import { Coin, Icon } from "../shared/art";
import { number, timeText } from "../shared/format";

const pageSize = 25;
const labels = { cash: "金牌余额", profit: "已结算盈利", rate: "收益率" };
function profitText(n: number | null) {
  return n == null ? "—" : (n > 0 ? "+" : "") + number(n);
}
const rates = [2, 3, 6].map(
  (maximumFractionDigits) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits,
    }),
);
const rateText = (n: number | null) =>
  n === null
    ? "—"
    : (n > 0 ? "+" : "") +
      rates[Math.abs(n) >= 1 ? 0 : Math.abs(n) >= 0.01 ? 1 : 2].format(n) +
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

function RankingHelp() {
  const [open, setOpen] = useState(false);
  const id = useId();
  const note = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      const target = e.target as Node;
      if (!note.current?.contains(target) && !trigger.current?.contains(target))
        setOpen(false);
    }
    function dismiss(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        trigger.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", dismiss);
    };
  }, [open]);
  return (
    <div className="rankingTitle">
      <h1>资产排行榜</h1>
      <button
        type="button"
        ref={trigger}
        className="rankingHint"
        aria-label="查看排名规则"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="info" size={18} />
      </button>
      {open && (
        <div
          ref={note}
          className="rankingNote"
          id={id}
          role="region"
          aria-label="排名规则"
        >
          <dl>
            <dt>金牌余额</dt>
            <dd>可用金牌 + 未成交买单冻结的金牌</dd>
            <dt>已结算盈利</dt>
            <dd>各已结算市场的净收益之和，包含交易和最终兑付。</dd>
            <dt>收益率</dt>
            <dd>已结算盈利 ÷ 初始金牌。初始金额缺失或为零时不参与此项排名。</dd>
          </dl>
          <p>未结算持仓只在个人页估值。成绩相同的选手并列。</p>
        </div>
      )}
    </div>
  );
}

export function Leaderboard({
  book,
  execute,
  portfolio,
}: {
  book: Book;
  execute: Execute;
  portfolio: () => void;
}) {
  const [metric, setMetric] = useState<Metric>("profit");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [examples, setExamples] = useState(() => {
    if (!book.preview) return false;
    try {
      return localStorage.getItem("oim:examples") !== "hide";
    } catch {
      return true;
    }
  });
  const mine = useRef<HTMLTableRowElement>(null);
  const [data, setData] = useState<{
    name: string;
    rows: Book["standings"];
    time: number;
  }>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const name = book.viewer?.name;
  useEffect(() => {
    if (!name || book.preview) return;
    let stale = false;
    setFailed(false);
    void execute({ kind: "standings" })
      .then((r) => {
        if (stale) return;
        if (!r.standings) throw Error();
        setData({ name, rows: r.standings, time: book.now });
      })
      .catch(() => {
        if (!stale) setFailed(true);
      });
    return () => {
      stale = true;
    };
  }, [name, book.preview, book.now, execute, refresh]);
  const standings = book.preview
    ? book.standings
    : data?.name === name && data
      ? data.rows
      : [];
  const { rows, index, own } = useMemo(() => {
    const rows = rank(
      examples ? standings : standings.filter((r) => !r.sample),
      metric,
    );
    return {
      rows,
      index: rows.findIndex((r) => r.me),
      own: standings.find((r) => r.me),
    };
  }, [standings, examples, metric]);
  const me = rows[index];
  const keyword = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      keyword
        ? rows.filter((r) => r.name.toLowerCase().includes(keyword))
        : rows,
    [keyword, rows],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages - 1);
  const start = current * pageSize;
  const table = useRef<HTMLDivElement>(null);
  function changePage(next: number) {
    setPage(next);
    table.current?.scrollIntoView({ block: "start" });
  }
  function locate() {
    if (index < 0) return;
    setQuery("");
    setPage(Math.floor(index / pageSize));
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
          <p className="muted">比较选手的已结算盈利、收益率和金牌余额。</p>
          <a className="primary" href="/login?redirectTo=%2F%3Fleaderboard%3D1">
            登录 Codeforces
          </a>
        </div>
      </section>
    );
  return (
    <section className="portfolio board">
      <div className="row">
        <RankingHelp />
        <button className="viewbtn boardWallet" onClick={portfolio}>
          <Icon name="portfolio" size={16} />
          我的资产
        </button>
      </div>
      {failed ? (
        <button className="blue" onClick={() => setRefresh((v) => v + 1)}>
          榜单更新失败，点击重试
        </button>
      ) : !book.preview && data?.name !== name ? (
        <p role="status">正在读取榜单…</p>
      ) : null}
      <div className="boardSummary">
        <Podium />
        <div>
          <span>我的排名</span>
          <strong className="blue">
            {me ? "#" + me.place : "—"} <small>/ {rows.length}</small>
          </strong>
        </div>
        <div>
          <span>{metric !== "cash" ? "我的净盈利" : "我的金牌"}</span>
          <strong
            className={metric !== "cash" ? tone(own?.profit ?? null) : ""}
          >
            <Coin />
            {own
              ? metric !== "cash"
                ? profitText(own.profit)
                : number(own.cash)
              : "—"}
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
          {(["profit", "rate", "cash"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={metric === key}
              onClick={() => {
                setMetric(key);
                setPage(0);
              }}
            >
              {labels[key]}
            </button>
          ))}
        </div>
        <div className="playerSearch">
          <Icon name="search" size={17} />
          <input
            aria-label="搜索选手"
            type="text"
            autoComplete="off"
            spellCheck="false"
            placeholder="搜索选手"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          {query && (
            <button
              type="button"
              aria-label="清空选手搜索"
              className="icon"
              onClick={() => {
                setQuery("");
                setPage(0);
              }}
            >
              <Icon name="close" size={15} />
            </button>
          )}
        </div>
      </div>
      {metric !== "cash" && (
        <small className="profitHint">
          仅统计已结算市场，持仓估值不参与排名。
        </small>
      )}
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
              setPage(0);
            }}
          >
            {examples ? "隐藏模拟选手" : "显示模拟选手"}
          </button>
        </div>
      )}
      <div className="panel scoreTable" ref={table}>
        <table aria-label={labels[metric] + "排名"}>
          <thead>
            <tr>
              <th scope="col">排名</th>
              <th scope="col">选手</th>
              <th
                scope="col"
                aria-sort={metric !== "rate" ? "descending" : undefined}
              >
                {metric !== "cash" ? "已结算盈利" : "金牌余额"}
                <span>（金牌）</span>
                {metric !== "rate" && " ↓"}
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
            {filtered.slice(start, start + pageSize).map((r) => (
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
                    <span data-tip={r.name}>{r.name}</span>
                    {r.me && <em>我</em>}
                  </div>
                </th>
                <td className={metric !== "cash" ? tone(r.profit) : ""}>
                  {metric !== "cash" ? profitText(r.profit) : number(r.cash)}
                </td>
                <td
                  className={tone(r.rate)}
                  data-tip={
                    r.rate === null ? "初始金牌未知或为零" : r.rate + "%"
                  }
                >
                  {rateText(r.rate)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (book.preview || data?.name === name) && (
          <div className="boardEmpty" role="status">
            <p>{query.trim() ? "没有符合条件的选手" : "暂无可比较的成绩"}</p>
            {query.trim() && (
              <button className="blue" onClick={() => setQuery("")}>
                清空搜索
              </button>
            )}
          </div>
        )}
        {pages > 1 && (
          <div className="pageNav">
            <button disabled={!current} onClick={() => changePage(current - 1)}>
              上一页
            </button>
            <span aria-live="polite">
              {current + 1} / {pages}
            </span>
            <button
              disabled={current + 1 === pages}
              onClick={() => changePage(current + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </div>
      <div className="row boardInfo">
        <span>
          {rows.length} 位选手 ·{" "}
          {timeText(book.preview ? book.now : (data?.time ?? book.now)).slice(
            11,
          )}{" "}
          更新
        </span>
        <span>每 30 秒刷新</span>
      </div>
    </section>
  );
}
