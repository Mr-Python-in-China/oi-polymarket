import type { Market } from "~/market/contracts/book";
import { settled } from "~/market/domain/markets";

import { Icon, Badge } from "../shared/art";
import { marketValue, quoteText, compact, pct } from "../shared/format";
import { link } from "../shared/marketLinks";
import { Star, DateLine } from "../shared/MarketMeta";

export function Card({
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
