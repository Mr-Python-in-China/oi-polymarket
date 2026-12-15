import { useEffect, useState } from "react";
import { Link } from "react-router";

import { Badge, Coin, Icon } from "./art";
import { DateField } from "./Calendar";
import {
  implied,
  marketValue,
  payout,
  quoteText,
  settled,
  validValue,
  validQuote,
  quotePrice,
} from "./contracts";
import { choicesFor, MarketForm, Pick, Stepper, RulesInput } from "./Fields";
import { bestPrice } from "./orders";
import {
  categories,
  openOrder,
  type Structure,
  number,
  timeText,
  type Execute,
  type Order,
  type Action,
  type Book,
  type Market,
  type Side,
} from "./types";
import { wallet } from "./valuation";
type Controls = { send: (action: Action) => Promise<boolean>; busy: boolean };
type Common = Controls & { book: Book };
function ExamControl({
  book,
  send,
  busy,
  market: m,
}: Common & { market?: Market }) {
  const viewer = book.viewer;
  if (!viewer || (m && (!m.examAt || m.examAt <= book.now))) return null;
  const enabled = m?.autoCancel ?? viewer.autoCancel;
  return (
    <div className={m ? "examPref" : "panel box examPref"}>
      <label className="row">
        <strong>{m ? "开考时自动撤单" : "开考时默认自动撤单"}</strong>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          disabled={busy}
          onChange={(e) =>
            void send({
              kind: "preference",
              event: m?.id,
              enabled: e.target.checked,
            })
          }
        />
      </label>
      <small>
        {m?.examAt
          ? timeText(m.examAt) + " · 北京时间"
          : "适用于设有开考时间的市场，单独设置优先。"}
      </small>
      {m && (
        <div className="row">
          <small>
            {m.autoCancel == null ? "跟随个人设置" : "本市场单独设置"}
          </small>
          {m.autoCancel != null && (
            <button
              type="button"
              disabled={busy}
              className="blue"
              onClick={() =>
                void send({ kind: "preference", event: m.id, enabled: null })
              }
            >
              恢复默认
            </button>
          )}
        </div>
      )}
      <p>
        {enabled
          ? "只撤销开考前未成交的部分，保留已成交持仓。"
          : "开考前的挂单会保留，直到成交、撤销或结算。"}
      </p>
    </div>
  );
}
export function OrderPanel({
  m,
  book,
  choice,
  choose,
  hint,
  send,
  busy,
  openSet,
  openSettle,
  subjects,
}: Common & {
  m: Market;
  choice: number;
  choose: (i: number) => void;
  hint: { price: number; side: Side } | null;
  openSet: () => void;
  openSettle: () => void;
  subjects?: React.ReactNode;
}) {
  const b = m.numeric;
  const [target, setTarget] = useState<string | null>(null);
  const [side, setSide] = useState<Side>("BUY"),
    [price, setPrice] = useState(
      String(bestPrice(m.choices[choice], "BUY", book.orders)),
    ),
    [qty, setQty] = useState("1");
  useEffect(() => {
    if (hint) {
      setTarget(null);
      setSide(hint.side);
      setPrice(String(hint.price));
    }
  }, [hint]);
  useEffect(() => {
    setTarget(null);
    setPrice(String(bestPrice(m.choices[choice], side, book.orders)));
  }, [choice]);
  const buy = side === "BUY",
    c = m.choices[choice],
    user = book.viewer,
    n = Number(qty),
    cost = Number(price) * n;
  const insufficient = user && (buy ? cost > user.balance : n > c.held);
  const closed = settled(m) || book.now >= m.deadline;
  const max = buy
    ? Number(price)
      ? Math.floor((user?.balance ?? 0) / Number(price))
      : 1000000
    : c.held;
  const unpriced =
    price === "" ||
    Number(price) < 0 ||
    Number(price) > 1000 ||
    !Number.isInteger(+price);
  return (
    <section className="panel box trading" id="trade">
      {subjects}
      {!closed ? (
        <div className="side">
          {(["BUY", "SELL"] as const).map((s) => (
            <button
              aria-pressed={side === s}
              key={s}
              onClick={() => {
                setTarget(null);
                setSide(s);
                setPrice(String(bestPrice(m.choices[choice], s, book.orders)));
              }}
            >
              {s === "BUY" ? "买入" : "卖出"}
            </button>
          ))}
          <span>限价委托</span>
        </div>
      ) : (
        <h2>{settled(m) ? "已结算" : "等待结算"}</h2>
      )}
      <div className="outcomes">
        {m.choices.map((p, i) => (
          <button
            key={p.id}
            className={i === 1 ? "negative" : ""}
            onClick={() => choose(i)}
            aria-pressed={choice === i}
          >
            {p.title} {quoteText(m, p.price)}
          </button>
        ))}
      </div>
      {closed ? (
        <div className="stack">
          {b && b.result != null ? (
            <div className="payPreview">
              <b>最终结果　{marketValue(m)}</b>
              <p>
                每份看高兑付 {payout(b, b.result)[0]} 金牌， 每份看低兑付{" "}
                {payout(b, b.result)[1]} 金牌。
              </p>
            </div>
          ) : m.winner ? (
            <p>
              胜出选项为「{m.choices.find((a) => a.id === m.winner)?.title}」
            </p>
          ) : user?.admin ? (
            <button className="primary" onClick={openSettle}>
              {b ? "录入数值结果" : "结算为「" + c.title + "」"}
            </button>
          ) : (
            <p>截止后不可下单，请等待管理员公布结果。</p>
          )}
        </div>
      ) : (
        <MarketForm
          onSubmit={(e) => {
            e.preventDefault();
            if (user && !busy && !insufficient && !unpriced)
              void send({
                kind: "order",
                event: m.id,
                choice: c.id,
                side,
                price: Number(price),
                quantity: n,
              });
          }}
        >
          {b && (
            <>
              <label className="field">
                预测值 <span>{b.unit}</span>
                <input
                  type="number"
                  min={b.min}
                  max={b.max}
                  inputMode="decimal"
                  step="0.00001"
                  required
                  aria-label="预测值"
                  value={target ?? (unpriced ? "" : implied(b, +price, choice))}
                  onChange={(e) => {
                    const raw = e.target.value;
                    const x = Number(raw);
                    setTarget(raw);
                    setPrice(
                      raw && validQuote(x) && x >= b.min && x <= b.max
                        ? String(quotePrice(b, x, choice))
                        : "",
                    );
                  }}
                />
              </label>
              <p className="numHint">
                {b.min} 至 {b.max} {b.unit} ·{" "}
                {choice === 0 ? "结果越高，兑付越多" : "结果越低，兑付越多"}
                {b.unit === "名" ? "。名次靠前对应较小数值。" : ""}
              </p>
            </>
          )}
          <div className="field">
            <div>
              限价 <span>金牌 / 份</span>
            </div>
            <Stepper
              min={0}
              max={1000}
              label="限价"
              value={price}
              update={(v) => {
                setTarget(null);
                setPrice(v);
              }}
            />
          </div>
          {b && !unpriced && (
            <p className="numHint">
              按整金牌报价，当前限价对应 {implied(b, +price, choice)} {b.unit}。
            </p>
          )}
          <div className="field">
            <div>
              数量 <span>份</span>
            </div>
            <Stepper
              min={1}
              max={1000000}
              label="数量"
              value={qty}
              update={setQty}
            />
          </div>
          <div className="increments">
            {[1, 10, 100].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() =>
                  setQty(String(Math.min(1000000, Math.max(0, n) + v)))
                }
              >
                +{v}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setQty(String(Math.min(1000000, max)))}
            >
              最大
            </button>
          </div>
          <div className="summary">
            <div className="row">
              <span>{buy ? "可用金牌" : "可卖份额"}</span>
              <strong>
                {buy ? number(user?.balance ?? 0) : number(c.held)}
              </strong>
            </div>
            <div className="row">
              <span>{buy ? "最多支付" : "全部成交至少获得"}</span>
              <b className="inline">
                <Coin />
                {number(Math.max(0, cost))}
              </b>
            </div>
            {buy && (
              <div className="row">
                <span>{b ? "最高可兑付" : "若胜出可兑付"}</span>
                <b className="green">{number(Math.max(0, n * 1000))}</b>
              </div>
            )}
          </div>
          <ExamControl book={book} market={m} busy={busy} send={send} />
          {user ? (
            <button
              className={"primary placeOrder " + (buy ? "" : "selling")}
              disabled={
                busy ||
                !!insufficient ||
                unpriced ||
                !Number.isInteger(n) ||
                n <= 0 ||
                n > 1000000
              }
            >
              {busy
                ? "提交中…"
                : insufficient
                  ? buy
                    ? "可用金牌不足"
                    : "可卖份额不足"
                  : (buy ? "买入" : "卖出") + "「" + c.title + "」"}
            </button>
          ) : (
            <a
              href={"/login?redirectTo=/event/" + m.id}
              className="primary placeOrder"
            >
              登录后下单
            </a>
          )}
          {user && (
            <button type="button" className="split" onClick={openSet}>
              拆分或合并全套份额
            </button>
          )}
        </MarketForm>
      )}
    </section>
  );
}
export function Orders({
  book,
  current,
  execute,
  busy,
  send,
}: Common & { current?: Market; execute: Execute }) {
  const [only, set] = useState(true);
  const [confirming, confirm] = useState(false);
  const count = current
    ? book.orders.filter((o) => o.event === current.id && openOrder(o)).length
    : 0;
  const [past, setPast] = useState<Order[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [before, setBefore] = useState<string>();
  const historyVersion = before ? 0 : book.now;
  useEffect(() => {
    if (only || book.preview) return;
    let stale = false;
    setLoading(true);
    setFailed(false);
    void execute({ kind: "history", event: current?.id, before })
      .then((r) => {
        if (stale) return;
        if (!r.history) throw Error();
        const history = r.history;
        setPast((old) => (before ? [...old, ...history] : history));
        setMore(!!r.more);
      })
      .catch(() => {
        if (!stale) setFailed(true);
      })
      .finally(() => {
        if (!stale) setLoading(false);
      });
    return () => {
      stale = true;
    };
  }, [
    only,
    book.preview,
    current?.id,
    before,
    attempt,
    execute,
    historyVersion,
  ]);
  const active = book.orders.filter(
    (o) => (!current || current.id === o.event) && openOrder(o),
  );
  const closed = book.preview
    ? book.orders.filter(
        (o) => (!current || current.id === o.event) && !openOrder(o),
      )
    : past;
  const rows = only ? active : [...active, ...closed];
  return (
    <section className="panel box orders">
      <div className="row">
        <h2>我的订单</h2>
        <button
          className="blue"
          onClick={() => {
            setBefore(undefined);
            setPast([]);
            setMore(false);
            setFailed(false);
            set(!only);
          }}
        >
          {only ? "查看全部" : "仅看挂单"}
        </button>
      </div>
      {current && count > 0 && (
        <div className="bulkOrder">
          {confirming ? (
            <>
              <span>撤销本市场的 {count} 笔挂单？已成交部分不受影响。</span>
              <div className="row">
                <button className="soft" onClick={() => confirm(false)}>
                  返回
                </button>
                <button
                  className="soft red"
                  disabled={busy}
                  onClick={async () => {
                    if (await send({ kind: "cancelAll", event: current.id }))
                      confirm(false);
                  }}
                >
                  确认撤销
                </button>
              </div>
            </>
          ) : (
            <button
              className="blue"
              disabled={busy}
              onClick={() => confirm(true)}
            >
              一键撤销本市场挂单（{count}）
            </button>
          )}
        </div>
      )}
      {rows.length ? (
        rows.map((o) => {
          const m = book.markets.find((v) => v.id === o.event),
            c = m?.choices.find((v) => v.id === o.choice);
          return (
            <div key={o.id} className="order">
              <div className="grow">
                {!current &&
                  (m ? (
                    <Link to={"/event/" + o.event}>
                      <strong>{m.title}</strong>
                    </Link>
                  ) : (
                    <strong>已失效的市场 #{o.event}</strong>
                  ))}
                <div>
                  <b className={o.side === "BUY" ? "green" : "red"}>
                    {o.side === "BUY" ? "买入" : "卖出"} {c?.title}
                  </b>
                  　{number(o.price)} 金牌 × {number(o.quantity)} 份
                </div>
                <small>
                  已成交 {number(o.quantity - o.remaining)} 份 ·{" "}
                  {timeText(o.time).slice(5)}
                </small>
              </div>
              {openOrder(o) ? (
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => send({ kind: "cancel", id: o.id })}
                >
                  撤单
                </button>
              ) : (
                <span className="muted">
                  {o.examCancelled
                    ? "开考自动撤单"
                    : o.state === "CANCELLED"
                      ? "已撤单"
                      : "已成交"}
                </span>
              )}
            </div>
          );
        })
      ) : (
        <p className="muted">
          {only ? "暂无未成交订单" : loading || failed ? "" : "暂无订单"}
        </p>
      )}
      {!only &&
        !book.preview &&
        (loading ? (
          <p role="status">正在读取历史订单…</p>
        ) : failed ? (
          <button className="blue" onClick={() => setAttempt((n) => n + 1)}>
            重试加载
          </button>
        ) : more ? (
          <button className="blue" onClick={() => setBefore(past.at(-1)?.id)}>
            加载更早订单
          </button>
        ) : null)}
    </section>
  );
}
export function Portfolio({
  book,
  leaderboard,
  ...actions
}: Common & { leaderboard: () => void; execute: Execute }) {
  const account = wallet(book.markets, book.orders, book.viewer?.balance ?? 0);
  const holdings = book.markets
    .flatMap((m) =>
      m.choices.map((c, i) => ({
        m,
        c,
        i,
        reserved: account.selling.get(c.id) ?? 0,
      })),
    )
    .filter((v) => v.c.held + v.reserved > 0);
  return (
    <div className="portfolio">
      <div className="row">
        <h1>我的资产</h1>
        <button className="viewbtn" onClick={leaderboard}>
          <Icon name="trophy" />
          资产排行榜
        </button>
      </div>
      <div className="panel stats">
        {[
          ["参考总资产", account.assets],
          ["可用金牌", book.viewer?.balance ?? 0],
          ["买单冻结", account.frozen],
          ["持仓估值", account.positions],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>
              <Coin />
              {number(Number(v))}
            </b>
          </div>
        ))}
      </div>
      <section className="panel box">
        <h2>我的持仓</h2>
        {holdings.length ? (
          holdings.map(({ m, c, i, reserved }) => (
            <a
              className="order"
              href={"/event/" + m.id + "?outcome=" + i}
              key={c.id}
            >
              <Badge category={m.category} index={+m.id} size={36} />
              <div className="grow">
                <strong>{m.title}</strong>
                <div className="muted">
                  {c.title} · {quoteText(m, c.price)} · 可用 {number(c.held)} 份
                  · 冻结 {number(reserved)} 份
                </div>
              </div>
              <b>{number(account.lines.get(c.id) ?? 0)}</b>
            </a>
          ))
        ) : (
          <p className="muted">
            暂时没有持仓。
            <a href="/" className="blue">
              浏览市场
            </a>
          </p>
        )}
        {holdings.length > 0 && (
          <small>
            估值包含卖单冻结份额。每套按 1,000
            金牌计入并在选项间分摊，零散份额按本选项最新成交价估算，暂无成交时暂计零。持仓估值不参与排名。
          </small>
        )}
      </section>
      <ExamControl {...actions} book={book} />
      <Orders {...actions} book={book} />
    </div>
  );
}
export function ResolveValue({ m, send, busy }: Controls & { m: Market }) {
  const [value, set] = useState("");
  const b = m.numeric;
  if (!b) return null;
  const x = Number(value);
  const pay =
    value && validValue(x) && x >= b.min && x <= b.max ? payout(b, x) : null;
  return (
    <MarketForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (pay && !busy)
          void send({ kind: "resolveValue", event: m.id, value: x });
      }}
    >
      <b>{m.title}</b>
      <label>
        最终结果（{b.min} 至 {b.max} {b.unit}）
        <input
          type="number"
          required
          min={b.min}
          max={b.max}
          step="0.01"
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-label="最终结果"
        />
      </label>
      {pay && (
        <div className="payPreview">
          <b>每份兑付</b>
          <p>
            看高 {pay[0]} 金牌 · 看低 {pay[1]} 金牌
          </p>
        </div>
      )}
      <p>未成交挂单将退还，所有持仓按上方金额兑付。结算后无法撤销。</p>
      <button type="submit" className="primary" disabled={busy || !pay}>
        {pay ? "确认按 " + x + b.unit + " 结算" : "录入有效结果后结算"}
      </button>
    </MarketForm>
  );
}
export function CreateForm({ send, busy }: Controls) {
  const [structure, change] = useState<Structure>("single");
  const [rangeError, setRangeError] = useState("");
  const [options, setOptions] = useState(["是", "否"]);
  return (
    <MarketForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        const bounds =
          structure === "numeric"
            ? {
                min: Number(data.get("min")),
                max: Number(data.get("max")),
                unit: String(data.get("unit")).trim(),
              }
            : undefined;
        if (bounds && bounds.min >= bounds.max) {
          setRangeError("上限必须大于下限。");
          return;
        }
        setRangeError("");
        void send({
          kind: "create",
          structure,
          bounds,
          title: String(data.get("title")),
          category: String(data.get("category")),
          deadline: Date.parse(String(data.get("deadline")) + ":00+08:00"),
          examAt: data.get("examAt")
            ? Date.parse(String(data.get("examAt")) + ":00+08:00")
            : undefined,
          description: String(data.get("description")),
          choices: structure === "numeric" ? ["看高", "看低"] : options,
        });
      }}
    >
      <label>
        市场标题
        <input
          name="title"
          maxLength={120}
          placeholder="输入能够明确判定结果的问题"
          required
        />
      </label>
      <div className="controlField">
        <div className="controlLabel">市场类型</div>
        <Pick
          label="市场类型"
          value={structure}
          options={[
            { key: "single", text: "互斥选项", hint: "只有一个正确结果" },
            {
              key: "independent",
              text: "独立判断",
              hint: "多个条件可同时成立",
            },
            {
              key: "numeric",
              text: "数值预测",
              hint: "按分数、排名等数值结算",
            },
          ]}
          change={(next) => {
            change(next as Structure);
            setRangeError("");
            setOptions(next === "single" ? ["是", "否"] : ["", ""]);
          }}
        />
      </div>
      <div className="controlField">
        <div className="controlLabel">赛事</div>
        <Pick label="赛事" name="category" options={choicesFor(categories)} />
      </div>
      <div className="schedule">
        <div className="controlLabel">
          交易时间 <span>北京时间</span>
        </div>
        <div className="datePair">
          <DateField name="examAt" />
          <DateField name="deadline" />
        </div>
        <small>
          设置开考时间后，系统将按用户偏好撤回考前挂单。截止后停止交易。
        </small>
      </div>
      <label>
        结算规则
        <RulesInput />
      </label>
      {structure === "numeric" ? (
        <>
          <div className="bounds">
            <label>
              下限
              <input
                type="number"
                required
                name="min"
                min="-1000000"
                max="1000000"
                step="0.01"
                defaultValue="0"
              />
            </label>
            <label>
              上限
              <input
                type="number"
                required
                name="max"
                min="-1000000"
                max="1000000"
                step="0.01"
                defaultValue="600"
              />
            </label>
            <label>
              单位
              <input
                type="text"
                required
                name="unit"
                maxLength={8}
                defaultValue="分"
              />
            </label>
          </div>
          {rangeError && (
            <p role="alert" className="red">
              {rangeError}
            </p>
          )}
          <small>
            按最终数值在区间内的位置兑付，看高与看低合计 1,000
            金牌。排名越靠前，数值越小。请说明实际结果超出区间时的处理方式。
          </small>
        </>
      ) : (
        <>
          {structure === "independent" && (
            <small>
              每个选项单独生成一个「是 /
              否」市场，可有多个「是」，也可以全部为「否」。
            </small>
          )}
          <div className="row">
            <b>选项</b>
            <button
              type="button"
              className="blue"
              disabled={options.length >= 16}
              onClick={() => setOptions([...options, ""])}
            >
              添加选项
            </button>
          </div>
          {options.map((v, i) => (
            <div className="row" key={i}>
              <input
                aria-label={"选项 " + (i + 1)}
                placeholder={
                  structure === "independent" ? "输入选手名或独立条件" : ""
                }
                maxLength={60}
                value={v}
                required
                onChange={(e) =>
                  setOptions(
                    options.map((x, j) => (i === j ? e.target.value : x)),
                  )
                }
              />
              {options.length > 2 && (
                <button
                  aria-label="移除选项"
                  type="button"
                  className="icon"
                  onClick={() => setOptions(options.filter((_, j) => j !== i))}
                >
                  <Icon name="close" />
                </button>
              )}
            </div>
          ))}
        </>
      )}
      <button className="primary" disabled={busy}>
        {busy ? "创建中…" : "确认创建"}
      </button>
    </MarketForm>
  );
}
