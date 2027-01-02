import { Breadcrumb } from "antd";
import { useEffect, useMemo, useState, type MouseEvent } from "react";

import { OrderPanel, Orders } from "~/trading/Trading";

import { Icon, Badge, Trend } from "../art";
import { Comparison } from "../Comparison";
import { settled, implied, marketValue, quoteText } from "../contracts";
import { MarketForm, Pick, Stepper } from "../Fields";
import { exchangeMarketShares } from "../server/trading";
import { Sheet } from "../Surface";
import { PendingReceipts, TradingNotice } from "../TradingFeedback";
import {
  type Book,
  type Choice,
  type Market,
  type Side,
  number,
  compact,
  timeText,
} from "../types";
import { useTradingBook } from "../useTradingBook";

import "./detail.css";
const status = (m: Market, t: number) =>
  settled(m) ? "已结算" : m.deadline <= t ? "待结算" : "进行中";
const link = (m: Market, i = 0) =>
  "/market/" + m.id + (i ? "?outcome=" + i : "");
function Star({ active, change }: { active: boolean; change: () => void }) {
  return (
    <button
      aria-pressed={active}
      onClick={change}
      className={"icon star " + (active ? "saved" : "")}
      aria-label={active ? "移出收藏" : "收藏市场"}
      data-tip={active ? "移出收藏" : "收藏市场"}
    >
      <Icon name="bookmark" size={17} solid={active} />
    </button>
  );
}
function DateLine({ m, now }: { m: Market; now: number }) {
  const d = timeText(m.deadline);
  return (
    <span className="inline" data-tip={d + " 北京时间"}>
      <Icon name="clock" size={14} />
      {status(m, now) === "进行中"
        ? Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日截止"
        : status(m, now)}
    </span>
  );
}
function History({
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
function readView(book: Book, search: string, marketId?: string) {
  const p = new URLSearchParams(search);
  const requested = Number(p.get("outcome"));
  const market = marketId
    ? book.markets.find((m) => m.id === marketId)
    : undefined;
  return {
    marketId,
    choice:
      Number.isInteger(requested) && market?.choices[requested] ? requested : 0,
    modal: "",
  };
}

export function MarketDetail({
  initial,
  initialSearch = "",
  marketId: initialMarket,
}: {
  initial: Book;
  initialSearch?: string;
  marketId: string;
}) {
  const [first] = useState(() =>
    readView(initial, initialSearch, initialMarket),
  );
  const [marketId, setMarketId] = useState(first.marketId);
  const [modal, setModal] = useState(first.modal),
    [marks, setMarks] = useState<string[]>([]),
    [choice, setChoice] = useState(first.choice);
  const [priceHint, setHint] = useState<{ side: Side; price: number } | null>(
    null,
  );
  const trading = useTradingBook(initial, () => setModal(""));
  const { book, live, actions, error, setError, submitTracked } = trading;
  const { viewer, markets, now } = book;
  const m = marketId ? markets.find((v) => v.id === marketId) : undefined;
  function showView(next: ReturnType<typeof readView>) {
    setMarketId(next.marketId);
    setChoice(next.choice);
    setHint(null);
    setError("");
    setModal(next.modal);
  }
  // The private client has a complete book already. Keep ordinary links usable
  // in new tabs and leave authentication and unknown routes to the browser.
  function navigate(path: string, data = book) {
    const url = new URL(path, location.href);
    const id = url.pathname.split("/")[2];
    if (!id || !data.preview) {
      location.assign(path);
      return;
    }
    if (url.href !== location.href) {
      if (data.preview) history.pushState(null, "", url);
      else history.replaceState(history.state, "", url);
    }
    showView(readView(data, url.search, id));
    window.scrollTo(0, 0);
  }
  function follow(e: MouseEvent<HTMLDivElement>) {
    if (
      !book.preview ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const a = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (
      !a ||
      a.target ||
      a.hasAttribute("download") ||
      a.origin !== location.origin ||
      a.hash
    )
      return;
    if (a.pathname !== "/" && !/^\/market\/\d+$/.test(a.pathname)) return;
    e.preventDefault();
    navigate(a.pathname + a.search);
  }
  useEffect(() => {
    if (!initial.preview) return;
    function restore() {
      showView(
        readView(
          live.current,
          location.search,
          location.pathname.split("/")[2],
        ),
      );
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [initial.preview]);
  useEffect(() => {
    try {
      const a = JSON.parse(localStorage.getItem("oim:bookmarks") ?? "[]");
      if (Array.isArray(a) && a.length) setMarks(a);
    } catch {}
  }, []);
  function toggle(id: string) {
    const a = marks.includes(id)
      ? marks.filter((x) => x !== id)
      : [...marks, id];
    setMarks(a);
    try {
      localStorage.setItem("oim:bookmarks", JSON.stringify(a));
    } catch {}
  }
  const choose = (i: number) => {
    setChoice(i);
    setError("");
    setHint(null);
  };
  const family = useMemo(
    () =>
      m?.family
        ? markets
            .filter((v) => v.family?.id === m.family?.id)
            .sort((a, b) => +a.id - +b.id)
        : [],
    [m, markets],
  );
  const related = useMemo(
    () => family.map((v) => ({ ...v.choices[0], title: v.family!.option })),
    [family],
  );
  const selected = m?.choices[choice] ?? m?.choices[0];
  function dialog(s: string) {
    setError("");
    setModal(s);
  }
  return (
    <div className="oi market-detail" onClick={follow}>
      <main className="wrap">
        <PendingReceipts {...trading} />
        {m && selected ? (
          <>
            <Breadcrumb
              aria-label="面包屑"
              className="crumb"
              items={[{ title: "全部市场", href: "/" }, { title: m.category }]}
            />
            <div className="detail">
              <div className="left">
                <section className="panel focus">
                  <div className="eventrow">
                    <Badge index={+m.id} size={56} category={m.category} />
                    <div className="grow">
                      <h1>{m.title}</h1>
                      <div className="meta">
                        <span>{compact(m.volume)} 金牌成交额</span>
                        <DateLine m={m} now={now} />
                      </div>
                    </div>
                    <Star
                      active={marks.includes(m.id)}
                      change={() => toggle(m.id)}
                    />
                  </div>
                  {m.examAt && (
                    <div className="examLine">
                      <Icon name="clock" size={15} />
                      {m.examAt <= now ? "已开考" : "开考"} ·{" "}
                      {timeText(m.examAt)}
                    </div>
                  )}
                  {m.family ? (
                    <>
                      <p className="familyCaption">
                        各项可同时成立，点击图例可隐藏或显示「是」的走势。
                      </p>
                      <Comparison
                        key={m.family.id}
                        choices={related}
                        now={now}
                      />
                    </>
                  ) : m.choices.length > 2 ? (
                    <Comparison key={m.id} choices={m.choices} now={now} />
                  ) : (
                    <>
                      <History c={selected} now={now} m={m} index={choice} />
                      <div className="legend">
                        {m.choices.map((c, i) => (
                          <button
                            key={c.id}
                            aria-pressed={i === choice}
                            onClick={() => choose(i)}
                          >
                            <i />
                            {c.title} <b>{quoteText(m, c.price)}</b>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </section>
                <section className="panel box">
                  {m.choices.length > 2 && (
                    <div className="marketPicks" aria-label="选择盘口">
                      {m.choices.map((v, i) => (
                        <button
                          key={v.id}
                          aria-pressed={i === choice}
                          onClick={() => choose(i)}
                        >
                          {v.title} {quoteText(m, v.price)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="row">
                    <h2>订单簿</h2>
                    <span className="muted">{selected.title} · 每份金牌数</span>
                  </div>
                  <div className="depth">
                    {(["BUY", "SELL"] as Side[]).map((side) => {
                      const levels = selected.levels
                        .filter(([s]) => s === side)
                        .sort((a, b) =>
                          side === "BUY" ? b[1] - a[1] : a[1] - b[1],
                        )
                        .slice(0, 8);
                      const max = Math.max(1, ...levels.map((v) => v[2]));
                      return (
                        <div key={side}>
                          <div className="row">
                            <strong
                              className={side === "BUY" ? "green" : "red"}
                            >
                              {side === "BUY" ? "买价" : "卖价"}
                            </strong>
                            <span>份数</span>
                          </div>
                          {levels.map(([, price, q]) => (
                            <button
                              key={price}
                              className={
                                "level " + (side === "BUY" ? "green" : "red")
                              }
                              onClick={() => {
                                setHint({
                                  price,
                                  side: side === "BUY" ? "SELL" : "BUY",
                                });
                                document
                                  .getElementById("trade")
                                  ?.scrollIntoView({ block: "nearest" });
                              }}
                              disabled={m.deadline <= now}
                            >
                              <i style={{ width: (q / max) * 100 + "%" }} />
                              {price}
                              <span>{number(q)}</span>
                            </button>
                          ))}
                          {!levels.length && <p className="muted">暂无挂单</p>}
                        </div>
                      );
                    })}
                  </div>
                </section>
                <section className="panel box">
                  <h2>结算规则</h2>
                  <p className="desc">{m.description}</p>
                  <p className="muted">截止于 {timeText(m.deadline)}</p>
                  <p>
                    {m.numeric ? (
                      <>
                        {m.numeric.min} 至 {m.numeric.max} {m.numeric.unit}
                        。每份看高按最终结果在区间中的位置，从 0 到 1,000
                        金牌等比例兑付，四舍五入取整。每份看低兑付余下的金牌，两份合计
                        1,000 金牌。
                      </>
                    ) : (
                      <>
                        {m.family ? "本项单独结算，其他选项可以同时成立。" : ""}
                        胜出选项每份兑付 1,000 金牌，其他份额归零。
                      </>
                    )}
                    未成交的委托将在结算时自动撤销。
                  </p>
                </section>
              </div>
              <aside>
                <OrderPanel
                  {...actions}
                  key={"trade-" + m.id}
                  choice={choice}
                  choose={choose}
                  hint={priceHint}
                  m={m}
                  book={book}
                  openSet={() => dialog("set")}
                  subjects={
                    m.family && (
                      <div className="subjectChooser">
                        <b>交易对象</b>
                        <div className="siblings" aria-label="选择独立市场">
                          {family.map((v) => (
                            <a
                              key={v.id}
                              href={link(v)}
                              aria-current={v.id === m.id ? "page" : undefined}
                            >
                              <strong>{v.family!.option}</strong>
                              {v.winner && (
                                <span>
                                  已结算 ·{" "}
                                  {v.choices[0].id === v.winner ? "是" : "否"}
                                </span>
                              )}
                            </a>
                          ))}
                        </div>
                      </div>
                    )
                  }
                />
                {viewer && (
                  <Orders
                    key={"orders-" + m.id}
                    {...actions}
                    book={book}
                    current={m}
                  />
                )}
              </aside>
            </div>
          </>
        ) : (
          <div className="empty">
            未找到该市场。<a href="/">返回首页</a>
          </div>
        )}
      </main>
      <TradingNotice {...trading} modal={modal} />
      {modal && (
        <Sheet title="管理全套份额" close={() => dialog("")}>
          {m && modal === "set" && (
            <MarketForm
              className="stack"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const input = {
                  marketId: m.id,
                  quantity:
                    Number(form.get("quantity")) *
                    Number(form.get("direction")),
                };
                void submitTracked({ kind: "set", ...input }, (key) =>
                  exchangeMarketShares({ ...input, key }),
                );
              }}
            >
              <p>
                每套包含全部 {m.choices.length} 个选项各一份。拆分需要 1,000
                金牌，合并一套返还 1,000 金牌。
              </p>
              <div className="controlField">
                <div className="controlLabel">管理方式</div>
                <Pick
                  name="direction"
                  label="管理方式"
                  options={[
                    { key: "1", text: "拆分金牌，获取份额" },
                    { key: "-1", text: "合并份额，取回金牌" },
                  ]}
                />
              </div>
              <div className="controlField">
                <div className="controlLabel">套数</div>
                <Stepper name="quantity" min={1} max={1000000} label="套数" />
              </div>
              <button className="primary" disabled={actions.busy}>
                确认兑换
              </button>
            </MarketForm>
          )}
          {error && (
            <p className="red" role="alert">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </div>
  );
}
