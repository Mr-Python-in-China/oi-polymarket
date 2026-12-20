import {
  startTransition,
  useEffect,
  useMemo,
  useState,
  useRef,
  type MouseEvent,
} from "react";
import { Link } from "react-router";

import { CreateForm, ResolveValue } from "~/admin/MarketForms";
import {
  pendingLabel,
  loadPending,
  savePending,
  prepareRequest,
  type Pending,
  type PendingCommand,
} from "~/trading/pendingRequests";
import { OrderPanel, Portfolio, Orders } from "~/trading/Trading";

import { Icon, Badge, Coin, Brand, Trend } from "./art";
import { Comparison } from "./Comparison";
import { settled, implied, marketValue, quoteText } from "./contracts";
import { choicesFor, MarketForm, Pick, Stepper } from "./Fields";
import { Leaderboard } from "./Leaderboard";
import {
  createMarket,
  resolveMarketValue,
  settleMarket,
} from "./server/management";
import { getMarketBook, getMarketReceipt } from "./server/queries";
import {
  cancelMarketOrder,
  cancelMarketOrders,
  exchangeMarketShares,
  placeMarketOrder,
  setMarketPreference,
} from "./server/trading";
import { PageChrome, Sheet, CategoryNav } from "./Surface";
import {
  type Book,
  type Choice,
  type MutationResult,
  type Market,
  type MarketOrderInput,
  type Side,
  categories,
  number,
  compact,
  pct,
  timeText,
} from "./types";
const status = (m: Market, t: number) =>
  settled(m) ? "已结算" : m.deadline <= t ? "待结算" : "进行中";
const shortTitle = (m: Market) =>
  m.sample
    ? ((
        {
          "8": "ICPC 亚洲区域赛会有队伍 AK 吗？",
          "11": "冬季集训首场均分超 150 吗？",
          "4": "ABC G 题通过人数超 500 吗？",
          "7": "模拟赛哪类题最多？",
        } as Record<string, string>
      )[m.id] ?? m.title)
    : m.title;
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
function Card({
  m,
  now,
  marked,
  toggle,
}: {
  m: Market;
  now: number;
  marked: boolean;
  toggle: () => void;
}) {
  const first = m.choices[0],
    p = first.price ?? 0;
  return (
    <article className="card">
      <a className="cardlead" href={link(m)}>
        <Badge index={+m.id} category={m.category} />
        <strong>{m.title}</strong>
        {m.numeric ? (
          <div className="valueMark">
            <b>{marketValue(m)}</b>
            <small>{settled(m) ? "最终结果" : "预测值"}</small>
          </div>
        ) : (
          m.choices.length === 2 && (
            <div className="meter">
              <svg viewBox="0 0 64 37">
                <path
                  d="M4 33a28 28 0 0 1 56 0"
                  fill="none"
                  stroke="#e8edf3"
                  strokeWidth="6"
                  strokeLinecap="round"
                />
                <path
                  d="M4 33a28 28 0 0 1 56 0"
                  fill="none"
                  stroke={p >= 500 ? "#13ae74" : "#f16b75"}
                  strokeWidth="6"
                  strokeLinecap="round"
                  pathLength="1000"
                  strokeDasharray={p + " 1000"}
                />
              </svg>
              <b>{pct(first.price)}</b>
              <small>{first.title}</small>
            </div>
          )
        )}
      </a>
      <div className={"pickrow " + (m.choices.length > 2 ? "multi" : "")}>
        {m.choices.slice(0, 2).map((c, i) => (
          <a
            key={c.id}
            href={link(m, i)}
            className={
              (i ? "no" : "yes") +
              (m.winner && m.winner !== c.id ? " lost" : "")
            }
          >
            <span>{c.title}</span>
            {(m.choices.length > 2 || c.price != null) && (
              <b>{quoteText(m, c.price)}</b>
            )}
          </a>
        ))}
      </div>
      <footer>
        <span className="inline">
          <Icon name="chart" size={14} />
          {compact(m.volume)} 成交额
        </span>
        <DateLine m={m} now={now} />
        {m.choices.length > 2 && (
          <a className="blue" href={link(m)}>
            +{m.choices.length - 2}
          </a>
        )}
        <Star active={marked} change={toggle} />
      </footer>
    </article>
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
function Featured({
  m,
  now,
  rank,
}: {
  m: Market;
  now: number;
  rank: Market[];
}) {
  const [i, set] = useState(0);
  const c = m.choices[i] ?? m.choices[0];
  return (
    <div className="featured">
      <section className="focus panel">
        <div className="eventrow">
          <Badge category={m.category} index={+m.id} size={52} />
          <div className="grow">
            <h2>
              <a href={link(m)}>{m.title}</a>
            </h2>
            <div className="meta">
              <span>{m.category}</span>
              <span>{compact(m.volume)} 金牌成交额</span>
              <DateLine m={m} now={now} />
            </div>
          </div>
        </div>
        {m.choices.length > 2 ? (
          <>
            <Comparison key={m.id} choices={m.choices} now={now} />
            <a className="viewbtn" href={link(m)}>
              查看盘口
            </a>
          </>
        ) : (
          <>
            <History c={c} now={now} m={m} index={i} />
            <div className="legend">
              {m.choices.slice(0, 3).map((v, j) => (
                <button
                  key={v.id}
                  aria-pressed={i === j}
                  onClick={() => set(j)}
                >
                  <i />
                  {v.title} <b>{quoteText(m, v.price)}</b>
                </button>
              ))}
              <a className="viewbtn" href={link(m, i)}>
                查看盘口
              </a>
            </div>
          </>
        )}
      </section>
      <section className="hot panel">
        <h2>
          <Icon name="fire" size={21} />
          热门市场
        </h2>
        <div className="ranklist">
          {rank.map((v, i) => (
            <a className="rank" key={v.id} href={link(v)}>
              <span className="place">{i + 1}</span>
              <Badge category={v.category} index={+v.id} size={33} />
              <div className="grow">
                <strong data-tip={v.title}>{shortTitle(v)}</strong>
                <small>{compact(v.volume)} 金牌成交额</small>
              </div>
              <Trend points={v.choices[0].history.slice(-45)} mini />
              <b>{marketValue(v)}</b>
            </a>
          ))}
        </div>
      </section>
    </div>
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
    mode: marketId
      ? "detail"
      : p.has("leaderboard")
        ? "leaderboard"
        : p.has("portfolio") && book.viewer
          ? "portfolio"
          : "home",
    filter:
      p.get("type") === "numeric"
        ? "数值预测"
        : p.get("type") === "independent"
          ? "独立判断"
          : "全部",
    query: p.get("q") ?? "",
    category: p.get("category") ?? "热门",
    choice:
      Number.isInteger(requested) && market?.choices[requested] ? requested : 0,
    modal: p.has("create") && book.viewer?.admin ? "create" : "",
  };
}

export function MarketApp({
  initial,
  initialSearch = "",
  marketId: initialMarket,
}: {
  initial: Book;
  initialSearch?: string;
  marketId?: string;
}) {
  const [first] = useState(() =>
    readView(initial, initialSearch, initialMarket),
  );
  const [book, setBook] = useState(initial),
    [marketId, setMarketId] = useState(first.marketId),
    [query, setQuery] = useState(first.query),
    [category, setCategory] = useState(first.category),
    [filter, setFilter] = useState(first.filter),
    [sort, setSort] = useState("默认排序");
  const [mode, setMode] = useState(first.mode),
    [modal, setModal] = useState(first.modal),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [marks, setMarks] = useState<string[]>([]),
    [choice, setChoice] = useState(first.choice),
    [limit, setLimit] = useState(12);
  const [priceHint, setHint] = useState<{ side: Side; price: number } | null>(
    null,
  );
  const input = useRef<HTMLInputElement>(null),
    lock = useRef(false),
    version = useRef(0);
  const { viewer, markets, now } = book;
  const m = marketId ? markets.find((v) => v.id === marketId) : undefined;
  const live = useRef(initial);
  const lastRead = useRef(0);
  function showView(next: ReturnType<typeof readView>) {
    setMarketId(next.marketId);
    setMode(next.mode);
    setChoice(next.choice);
    setCategory(next.category);
    setQuery(next.query);
    setFilter(next.filter);
    setSort("默认排序");
    setLimit(12);
    setHint(null);
    setError("");
    setModal(next.modal);
  }
  // The private client has a complete book already. Keep ordinary links usable
  // in new tabs and leave authentication and unknown routes to the browser.
  function navigate(path: string, data = book) {
    const url = new URL(path, location.href);
    const id = url.pathname.split("/")[2];
    if (!data.preview && (marketId || id)) {
      location.assign(path);
      return;
    }
    if (url.href !== location.href) {
      if (data.preview && mode === "home" && query.trim())
        history.replaceState(null, "", "/?q=" + encodeURIComponent(query));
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
    function hotkey(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        input.current?.focus();
      }
    }
    window.addEventListener("keydown", hotkey);
    let pending = false,
      disposed = false;
    lastRead.current = Date.now();
    async function refresh(force = false) {
      if (
        document.hidden ||
        lock.current ||
        pending ||
        (!force && Date.now() - lastRead.current < 3500)
      )
        return;
      const v = version.current;
      pending = true;
      try {
        const next = await getMarketBook();
        if (disposed || version.current !== v || lock.current) return;
        live.current = next;
        lastRead.current = Date.now();
        startTransition(() => {
          setBook(next);
          setNotice((s) => (s.startsWith("连接中断") ? "" : s));
        });
      } catch {
        if (!disposed && version.current === v)
          setNotice("连接中断，正在尝试刷新行情");
      } finally {
        pending = false;
      }
    }
    const check = () => void refresh();
    const sync = () => void refresh(true);
    const timer = setInterval(check, 30000);
    window.addEventListener("focus", check);
    window.addEventListener("oi:boundary", sync);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      window.removeEventListener("focus", check);
      window.removeEventListener("oi:boundary", sync);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
      window.removeEventListener("keydown", hotkey);
    };
  }, []);
  useEffect(() => {
    let next = Infinity;
    for (const market of markets) {
      for (const t of [market.examAt, market.deadline])
        if (t && t > now && t < next) next = t;
    }
    if (!Number.isFinite(next) || next - now > 31000) return;
    const timer = setTimeout(
      () => window.dispatchEvent(new Event("oi:boundary")),
      next - now + 50,
    );
    return () => clearTimeout(timer);
  }, [markets, now]);
  useEffect(() => {
    if (notice && !notice.startsWith("连接中断")) {
      const id = setTimeout(() => setNotice(""), 3600);
      return () => clearTimeout(id);
    }
  }, [notice]);
  function toggle(id: string) {
    const a = marks.includes(id)
      ? marks.filter((x) => x !== id)
      : [...marks, id];
    setMarks(a);
    try {
      localStorage.setItem("oim:bookmarks", JSON.stringify(a));
    } catch {}
  }
  function home(cat = "热门") {
    navigate(cat === "热门" ? "/" : "/?category=" + encodeURIComponent(cat));
  }
  function leaderboard() {
    navigate("/?leaderboard=1");
  }
  function portfolio() {
    if (!viewer) location.assign("/login");
    else navigate("/?portfolio=1");
  }
  const [pending, setPending] = useState<Pending[]>([]);
  const [receipt, setReceipt] = useState("");
  const userName = viewer?.name;
  useEffect(() => {
    setPending(userName ? loadPending(userName) : []);
    setReceipt("");
  }, [userName]);
  function persist(rows: Pending[]) {
    setPending(rows);
    if (userName && !savePending(userName, rows) && rows.length)
      setReceipt("当前浏览器无法保存待确认操作，请保持页面打开");
  }
  async function lookup(entry: Pending) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await getMarketReceipt(entry.key);
      if ("found" in r && r.found) {
        persist(pending.filter((p) => p.key !== entry.key));
        setNotice(r.message || "已收到原操作回执");
        setReceipt("");
      } else
        setReceipt(
          "found" in r && r.found === false
            ? "暂未查到回执，按原参数重试将沿用原编号"
            : "暂时无法核对，请稍后重试",
        );
    } catch {
      setReceipt("暂时无法核对，请稍后重试");
    } finally {
      lock.current = false;
      setBusy(false);
      window.dispatchEvent(new Event("oi:boundary"));
    }
  }
  async function submit<Result extends MutationResult>(
    apply: () => Promise<Result>,
    {
      request,
      closeModal = true,
      onRefresh,
    }: {
      request?: ReturnType<typeof prepareRequest>;
      closeModal?: boolean;
      onRefresh?: (result: Result, book: Book) => void;
    } = {},
  ) {
    if (lock.current) return false;
    lock.current = true;
    version.current++;
    setBusy(true);
    setError("");
    if (request) persist(request.rows);
    const finish = () => {
      if (request)
        persist(request.rows.filter((entry) => entry.key !== request.key));
      setReceipt("");
    };
    try {
      const res = await apply();
      if (!res.committed) {
        if (res.uncertain) throw Error();
        finish();
        setError(res.error);
        return false;
      }
      finish();
      if (closeModal) setModal("");
      if (!res.book) {
        setError(
          (res.message || "操作成功") + "。行情未刷新，请刷新页面，勿重复提交",
        );
        return true;
      }
      lastRead.current = Date.now();
      live.current = res.book;
      setBook(res.book);
      setNotice(res.message || "操作已完成");
      onRefresh?.(res, res.book);
      return true;
    } catch {
      setError("未收到操作确认，请先核对结果。");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function submitTracked<Result extends MutationResult>(
    command: PendingCommand,
    apply: (key: string) => Promise<Result>,
    onRefresh?: (result: Result, book: Book) => void,
  ) {
    if (lock.current) return Promise.resolve(false);
    const request = prepareRequest(command, pending);
    return submit(() => apply(request.key), { request, onRefresh });
  }
  const choose = (i: number) => {
    setChoice(i);
    setError("");
    setHint(null);
  };
  const actions = {
    busy,
    placeOrder: (input: MarketOrderInput) =>
      submitTracked({ kind: "order", ...input }, (key) =>
        placeMarketOrder({ ...input, key }),
      ),
    cancelOrder: (id: string) => submit(() => cancelMarketOrder({ id })),
    cancelOrders: (marketId: string) =>
      submitTracked({ kind: "cancelAll", marketId }, (key) =>
        cancelMarketOrders({ marketId, key }),
      ),
    setPreference: (input: { marketId?: string; enabled: boolean | null }) =>
      submit(() => setMarketPreference(input), { closeModal: false }),
  };
  const ranked = useMemo(
    () =>
      mode === "home" &&
      category === "热门" &&
      !query &&
      filter === "全部" &&
      sort === "默认排序"
        ? markets
            .filter((v) => status(v, now) === "进行中")
            .sort((a, b) => b.volume - a.volume)
        : [],
    [markets, mode, category, query, filter, sort, now],
  );
  const showFeature = ranked.length >= 4;
  const rows = useMemo(() => {
    if (mode !== "home") return [];
    const term = query.toLowerCase().trim();
    const rows = markets.filter(
      (v) =>
        (category === "热门" ||
          (category === "收藏" && marks.includes(v.id)) ||
          category === v.category) &&
        (!query ||
          (
            v.title +
            " " +
            v.category +
            " " +
            v.choices.map((c) => c.title).join(" ")
          )
            .toLowerCase()
            .includes(term)) &&
        (filter === "全部" ||
          status(v, now) === filter ||
          (filter === "数值预测" && !!v.numeric) ||
          (filter === "独立判断" && !!v.family)),
    );
    if (sort === "成交额最高") rows.sort((a, b) => b.volume - a.volume);
    if (sort === "即将截止")
      rows.sort(
        (a, b) =>
          (a.deadline <= now ? Infinity : a.deadline) -
          (b.deadline <= now ? Infinity : b.deadline),
      );
    if (sort === "最新发布") rows.sort((a, b) => +b.id - +a.id);
    return rows;
  }, [mode, markets, category, marks, query, filter, sort, now]);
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
    <div className="oi" onClick={follow}>
      {book.preview && <PageChrome />}
      <header>
        <div className="wrap top">
          <div className="brandEnd">
            <Brand />
            {book.preview && (
              <button className="trial" onClick={() => dialog("rules")}>
                模拟盘
              </button>
            )}
          </div>
          <div className="search">
            <Icon name="search" size={20} />
            <input
              ref={input}
              autoComplete="off"
              spellCheck="false"
              placeholder="搜索市场或关键词"
              aria-label="搜索市场"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!marketId) {
                  if (mode !== "home" || location.search)
                    history.replaceState(history.state, "", "/");
                  setMode("home");
                  setCategory("热门");
                  setFilter("全部");
                }
                setLimit(12);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && marketId)
                  navigate("/?q=" + encodeURIComponent(query));
                if (e.key === "Escape") setQuery("");
              }}
            />
            {query ? (
              <button
                aria-label="清空搜索"
                className="icon"
                onClick={() => setQuery("")}
              >
                <Icon name="close" size={16} />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
            {marketId && query && (
              <div className="suggestions">
                {markets
                  .filter((v) =>
                    v.title.toLowerCase().includes(query.toLowerCase()),
                  )
                  .slice(0, 5)
                  .map((v) => (
                    <a key={v.id} href={link(v)}>
                      {v.title}
                    </a>
                  ))}
                <a className="blue" href={"/?q=" + encodeURIComponent(query)}>
                  查看搜索结果
                </a>
              </div>
            )}
          </div>
          <div className="account">
            {viewer ? (
              <>
                <button className="funds" onClick={portfolio}>
                  <span>可用金牌</span>
                  <b>
                    <Coin />
                    {number(viewer.balance)}
                  </b>
                </button>
                <button
                  className={
                    "walletBtn " + (mode === "portfolio" ? "selected" : "")
                  }
                  onClick={portfolio}
                >
                  <Icon name="portfolio" />
                  我的资产
                </button>
                <button
                  aria-label="账户菜单"
                  className="avatar"
                  data-tip={viewer.name}
                  onClick={() => dialog("account")}
                >
                  {viewer.name[0]?.toUpperCase()}
                </button>
              </>
            ) : (
              <a
                className="primary"
                href={
                  "/login?redirectTo=" +
                  encodeURIComponent(
                    marketId
                      ? "/market/" + marketId
                      : mode === "leaderboard"
                        ? "/?leaderboard=1"
                        : "/",
                  )
                }
              >
                登录
              </a>
            )}
          </div>
        </div>
        <CategoryNav>
          {["热门", "资产榜", ...categories, "收藏"].map((x) => (
            <button
              key={x}
              onClick={() => (x === "资产榜" ? leaderboard() : home(x))}
              aria-pressed={
                x === "资产榜"
                  ? mode === "leaderboard"
                  : mode === "home" && category === x
              }
            >
              {x === "热门" && <Icon name="up" />}
              {x === "资产榜" && <Icon name="trophy" size={17} />}
              {x === "收藏" && <Icon name="bookmark" size={16} />}
              {x}
            </button>
          ))}
          <button onClick={() => dialog("rules")} className="help">
            <Icon name="book" size={16} />
            玩法说明
          </button>
        </CategoryNav>
      </header>
      <main className="wrap">
        {!!pending.length && !busy && userName && (
          <section className="panel box pendingReceipt" role="status">
            <strong>{receipt || "有操作待确认，请先核对结果"}</strong>
            {pending.map((entry) => (
              <div className="row" key={entry.key}>
                <span>{pendingLabel(entry.cmd)}</span>
                <button className="soft" onClick={() => void lookup(entry)}>
                  核对结果
                </button>
              </div>
            ))}
          </section>
        )}
        {mode === "home" ? (
          <>
            {showFeature && (
              <Featured m={ranked[0]} now={now} rank={ranked.slice(1, 6)} />
            )}
            <div className="toolbar">
              <div className="filters">
                {[
                  "全部",
                  "进行中",
                  "待结算",
                  "已结算",
                  "数值预测",
                  "独立判断",
                ].map((f) => (
                  <button
                    key={f}
                    aria-pressed={filter === f}
                    onClick={() => {
                      const url = new URL(location.href);
                      const kind =
                        f === "数值预测"
                          ? "numeric"
                          : f === "独立判断"
                            ? "independent"
                            : "";
                      if (kind) url.searchParams.set("type", kind);
                      else url.searchParams.delete("type");
                      history.replaceState(history.state, "", url);
                      setFilter(f);
                      setLimit(12);
                    }}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <div className="tools">
                <Pick
                  compact
                  label="排序方式"
                  value={sort}
                  change={setSort}
                  options={choicesFor([
                    "默认排序",
                    "成交额最高",
                    "即将截止",
                    "最新发布",
                  ])}
                />
                {viewer?.admin && (
                  <Link to="/admin/markets">
                    <Icon name="settings" size={18} />
                    管理市场
                  </Link>
                )}
                {viewer?.admin && !book.preview && (
                  <Link to="/admin/users">
                    <Icon name="user" size={18} />
                    用户管理
                  </Link>
                )}
                {viewer?.admin && (
                  <button className="primary" onClick={() => dialog("create")}>
                    <Icon name="plus" size={18} />
                    创建市场
                  </button>
                )}
              </div>
            </div>
            {query && (
              <h2 className="searchtext">
                “{query}” 的搜索结果 · {rows.length}
              </h2>
            )}
            <section className="cards">
              {rows.slice(0, limit).map((v) => (
                <Card
                  m={v}
                  key={v.id}
                  now={now}
                  marked={marks.includes(v.id)}
                  toggle={() => toggle(v.id)}
                />
              ))}
            </section>
            {!rows.length && (
              <div className="empty panel">
                <Icon name="search" size={30} />
                <h2>
                  {category === "收藏"
                    ? "还没有收藏的市场"
                    : "没有符合条件的市场"}
                </h2>
                <button onClick={() => home()} className="soft">
                  浏览全部市场
                </button>
              </div>
            )}
            {rows.length > limit && (
              <button
                className="soft more"
                onClick={() => setLimit((n) => n + 12)}
              >
                加载更多
              </button>
            )}
          </>
        ) : mode === "leaderboard" ? (
          <Leaderboard book={book} portfolio={portfolio} />
        ) : mode === "portfolio" && viewer ? (
          <Portfolio {...actions} book={book} leaderboard={leaderboard} />
        ) : m && selected ? (
          <>
            <div className="crumb">
              <button onClick={() => home()}>
                <Icon name="back" size={16} />
                全部市场
              </button>
              <span>/</span>
              {m.category}
            </div>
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
                      {timeText(m.examAt)}（北京时间）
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
                  <p className="muted">
                    截止于 {timeText(m.deadline)}（北京时间）
                  </p>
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
                  openSettle={() => dialog("settle")}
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
      <div className="wrap sitefoot">
        <span>
          {book.preview ? "私有试用 · 示例行情与模拟挂单 · " : ""}
          仅使用虚拟金牌，不可充值或提现
        </span>
        <button onClick={() => dialog("rules")}>
          <Icon name="info" size={15} />
          玩法说明
        </button>
      </div>
      {notice && !error && (
        <div role="status" className="toast">
          <Icon name="check" />
          {notice}
        </div>
      )}
      {error && !modal && (
        <button role="alert" className="toast bad" onClick={() => setError("")}>
          {error}
          <Icon name="close" />
        </button>
      )}
      {modal && (
        <Sheet
          title={
            (
              {
                create: "创建市场",
                account: "我的账户",
                set: "管理全套份额",
                settle: "确认结算",
                rules: "玩法说明",
              } as Record<string, string>
            )[modal]
          }
          close={() => dialog("")}
        >
          {modal === "create" && viewer?.admin && (
            <CreateForm
              busy={busy}
              create={(input) =>
                submitTracked(
                  { kind: "create", ...input },
                  (key) => createMarket({ ...input, key }),
                  (result, book) => {
                    if (result.committed)
                      navigate("/market/" + result.created, book);
                  },
                )
              }
            />
          )}
          {modal === "account" && viewer && (
            <div className="stack">
              <strong>
                {viewer.name} · {viewer.admin ? "管理员" : "用户"}
              </strong>
              <p>{number(viewer.balance)} 可用金牌</p>
              <button
                className="primary"
                onClick={() => {
                  dialog("");
                  portfolio();
                }}
              >
                查看我的资产
              </button>
              <button
                className="soft"
                onClick={() => {
                  dialog("");
                  home("收藏");
                }}
              >
                我的收藏
              </button>
              {!book.preview && (
                <form action="/logout" method="post">
                  <button className="soft">退出登录</button>
                </form>
              )}
            </div>
          )}
          {modal === "rules" && (
            <div className="stack rules">
              <h3>价格与概率</h3>
              <p>
                每份价格为 0 至 1,000 金牌。最新成交价为 680 时显示
                68%。暂无交易的选项显示为「—」。各选项独立撮合，报价之和可能不等于
                100%。
              </p>
              <h3>数值预测</h3>
              <p>
                输入分数或排名即可换算限价。比如 0 至 600 分的市场，最终结果为
                450 分，每份看高兑付 750 金牌，每份看低兑付 250
                金牌。图表把成交价换算为预测值。
              </p>
              <h3>独立判断</h3>
              <p>
                每个选项都有自己的「是 /
                否」盘口，独立交易和结算，可以同时有多个正确答案。
              </p>
              <h3>买入和卖出</h3>
              <p>
                以限价下单，优先匹配更有利的价格，同价时按时间排序。未成交部分保留在订单簿，可在「我的资产」撤销。卖出前需要持有该选项。
              </p>
              <h3>如何提供第一笔报价？</h3>
              <p>
                在市场中使用 1,000
                金牌拆分一套份额，每个选项各获得一份，然后单独卖出。截止前可以将完整的一套合并回
                1,000 金牌。
              </p>
              <h3>开考时自动撤单</h3>
              <p>
                在「我的资产」切换默认设置，也可在下单区单独设置。到点只撤销此前挂单的未成交部分，退回金牌或份额，开考后可继续下单直至截止。
              </p>
              <h3>资产榜</h3>
              <p>
                金牌余额包含未成交买单冻结的金牌。盈利只统计已结算市场，收益率为已结算盈利除以初始金牌。未结算持仓的参考估值仅本人可见。
              </p>
              <h3>结算</h3>
              <p>
                截止后由管理员确认结果。互斥选项和独立判断按每份胜出选项兑换
                1,000 金牌，其他份额归零。金牌仅供模拟使用，无现金价值。
              </p>
              {book.preview && (
                <p>
                  当前为个人试用空间，示例市场、历史行情和对手挂单均为模拟数据。新建市场默认没有对手挂单。
                </p>
              )}
            </div>
          )}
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
              <button className="primary" disabled={busy}>
                确认兑换
              </button>
            </MarketForm>
          )}
          {m &&
            modal === "settle" &&
            selected &&
            (m.numeric ? (
              <ResolveValue
                m={m}
                busy={busy}
                resolve={(input) => submit(() => resolveMarketValue(input))}
              />
            ) : (
              <div className="stack">
                <p>
                  {m.title} · 确认「{selected.title}
                  」为胜出选项？未成交挂单将退还，所有持仓将兑付或归零。此操作不可撤销。
                </p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() =>
                    submit(() =>
                      settleMarket({
                        marketId: m.id,
                        choice: selected.id,
                      }),
                    )
                  }
                >
                  确认结算「{selected.title}」
                </button>
              </div>
            ))}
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
