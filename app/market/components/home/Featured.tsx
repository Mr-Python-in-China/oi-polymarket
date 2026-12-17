import { useState } from "react";

import type { Market } from "~/market/contracts/book";

import { Comparison } from "../detail/Comparison";
import { History } from "../detail/History";
import { Icon, Badge, Trend } from "../shared/art";
import { marketValue, quoteText, compact } from "../shared/format";
import { link } from "../shared/marketLinks";
import { DateLine } from "../shared/MarketMeta";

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
export function Featured({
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
