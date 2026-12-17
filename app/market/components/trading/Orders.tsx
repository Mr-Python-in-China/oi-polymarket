import { useEffect, useState } from "react";
import { Link } from "react-router";

import type { Market, Order } from "~/market/contracts/book";
import type { Execute } from "~/market/contracts/market";
import { openOrder } from "~/market/domain/orders";

import { number, timeText } from "../shared/format";
import { type TradingProps } from "./controls";

export function Orders({
  book,
  current,
  execute,
  busy,
  send,
}: TradingProps & { current?: Market; execute: Execute }) {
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
