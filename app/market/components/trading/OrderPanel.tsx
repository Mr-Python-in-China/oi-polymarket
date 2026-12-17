import { useEffect, useState } from "react";

import type { Market, Side } from "~/market/contracts/book";
import { settled } from "~/market/domain/markets";
import {
  implied,
  payout,
  validQuote,
  quotePrice,
} from "~/market/domain/numeric";
import { bestPrice } from "~/market/domain/orders";

import { Coin } from "../shared/art";
import { MarketForm, Stepper } from "../shared/Fields";
import { marketValue, quoteText, number } from "../shared/format";
import { type TradingProps } from "./controls";
import { ExamControl } from "./ExamControl";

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
}: TradingProps & {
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
    [price, setPrice] = useState(String(bestPrice(m.choices[choice], "BUY"))),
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
    setPrice(String(bestPrice(m.choices[choice], side)));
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
                setPrice(String(bestPrice(m.choices[choice], s)));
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
