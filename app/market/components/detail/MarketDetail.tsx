import { useMemo } from "react";

import { quoteText } from "~/market/contracts";
import {
  type Book,
  type Choice,
  type Market,
  type Side,
  number,
  compact,
  timeText,
} from "~/market/types";

import { type Bookmarks } from "../hooks/useBookmarks";
import { type MarketNavigation } from "../hooks/useMarketNavigation";
import { Icon, Badge } from "../shared/art";
import { link } from "../shared/marketLinks";
import { Star, DateLine } from "../shared/MarketMeta";
import { type TradingActions } from "../trading/controls";
import { OrderPanel } from "../trading/OrderPanel";
import { Orders } from "../trading/Orders";
import { Comparison } from "./Comparison";
import { History } from "./History";

export function MarketDetail({
  book,
  market: m,
  selected,
  view,
  bookmarks,
  actions,
}: {
  book: Book;
  market: Market;
  selected: Choice;
  view: MarketNavigation;
  bookmarks: Bookmarks;
  actions: TradingActions;
}) {
  const { markets, now, viewer } = book;
  const { home, choice, choose, setHint, priceHint, dialog } = view;
  const { marks, toggle } = bookmarks;
  const family = useMemo(
    () =>
      m.family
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
  return (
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
              <Star active={marks.includes(m.id)} change={() => toggle(m.id)} />
            </div>
            {m.examAt && (
              <div className="examLine">
                <Icon name="clock" size={15} />
                {m.examAt <= now ? "已开考" : "开考"} · {timeText(m.examAt)}
                （北京时间）
              </div>
            )}
            {m.family ? (
              <>
                <p className="familyCaption">
                  各项可同时成立，点击图例可隐藏或显示「是」的走势。
                </p>
                <Comparison key={m.family.id} choices={related} now={now} />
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
                  .sort((a, b) => (side === "BUY" ? b[1] - a[1] : a[1] - b[1]))
                  .slice(0, 8);
                const max = Math.max(1, ...levels.map((v) => v[2]));
                return (
                  <div key={side}>
                    <div className="row">
                      <strong className={side === "BUY" ? "green" : "red"}>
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
            <p className="muted">截止于 {timeText(m.deadline)}（北京时间）</p>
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
  );
}
