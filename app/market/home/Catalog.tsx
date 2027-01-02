import {
  Button,
  Card as AntCard,
  Empty,
  Segmented,
  Select,
  Tooltip,
} from "antd";
import { useMemo, useState } from "react";
import { Link } from "react-router";

import { Badge, Icon, Trend } from "../art";
import { Comparison } from "../Comparison";
import { settled, marketValue, quoteText, implied } from "../contracts";
import {
  compact,
  pct,
  timeText,
  type Book,
  type Choice,
  type Market,
} from "../types";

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
    <Tooltip title={active ? "移出收藏" : "收藏市场"}>
      <Button
        type="text"
        aria-pressed={active}
        onClick={change}
        className={"star " + (active ? "saved" : "")}
        aria-label={active ? "移出收藏" : "收藏市场"}
        icon={<Icon name="bookmark" size={17} solid={active} />}
      />
    </Tooltip>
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
    <AntCard className="card" styles={{ body: { padding: 0 } }}>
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
    </AntCard>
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
        <Segmented
          aria-label="时间范围"
          size="small"
          value={range}
          options={[
            { label: "1天", value: 1 },
            { label: "1周", value: 7 },
            { label: "1月", value: 30 },
            { label: "全部", value: 0 },
          ]}
          onChange={set}
        />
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
      <AntCard className="focus panel" styles={{ body: { padding: 0 } }}>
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
            <Comparison key={m.id} choices={m.choices} now={now} home />
            <a className="viewbtn" href={link(m)}>
              查看盘口
            </a>
          </>
        ) : (
          <>
            <History c={c} now={now} m={m} index={i} />
            <div className="legend">
              {m.choices.slice(0, 3).map((v, j) => (
                <Button
                  key={v.id}
                  aria-pressed={i === j}
                  onClick={() => set(j)}
                >
                  <i />
                  {v.title} <b>{quoteText(m, v.price)}</b>
                </Button>
              ))}
              <a className="viewbtn" href={link(m, i)}>
                查看盘口
              </a>
            </div>
          </>
        )}
      </AntCard>
      <AntCard className="hot panel" styles={{ body: { padding: 0 } }}>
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
      </AntCard>
    </div>
  );
}

export function Catalog({
  book,
  category,
  query,
  filter,
  marks,
  toggle,
  updateFilter,
  reset,
}: {
  book: Book;
  category: string;
  query: string;
  filter: string;
  marks: string[];
  toggle: (id: string) => void;
  updateFilter: (filter: string) => void;
  reset: () => void;
}) {
  const { viewer, markets, now } = book;
  const [sort, setSort] = useState("默认排序");
  const limitKey = JSON.stringify([category, query, filter]);
  const [pagination, setPagination] = useState({ key: limitKey, limit: 12 });
  const limit = pagination.key === limitKey ? pagination.limit : 12;
  if (pagination.key !== limitKey) setPagination({ key: limitKey, limit: 12 });
  const setLimit = (next: number) =>
    setPagination({ key: limitKey, limit: next });
  const ranked = useMemo(
    () =>
      category === "热门" && !query && filter === "全部" && sort === "默认排序"
        ? markets
            .filter((v) => status(v, now) === "进行中")
            .sort((a, b) => b.volume - a.volume)
        : [],
    [markets, category, query, filter, sort, now],
  );
  const showFeature = ranked.length >= 4;
  const rows = useMemo(() => {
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
  }, [markets, category, marks, query, filter, sort, now]);
  return (
    <>
      {showFeature && (
        <Featured m={ranked[0]} now={now} rank={ranked.slice(1, 6)} />
      )}
      <div className="toolbar">
        <div className="home-filters">
          <Segmented
            aria-label="市场状态与类型"
            value={filter}
            options={[
              "全部",
              "进行中",
              "待结算",
              "已结算",
              "数值预测",
              "独立判断",
            ]}
            onChange={updateFilter}
          />
        </div>
        <div className="tools">
          <Select
            aria-label="排序方式"
            value={sort}
            onChange={setSort}
            className="home-sort"
            options={["默认排序", "成交额最高", "即将截止", "最新发布"].map(
              (label) => ({ label, value: label }),
            )}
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
        <Empty
          description={
            category === "收藏" ? "还没有收藏的市场" : "没有符合条件的市场"
          }
        >
          <Button onClick={reset}>浏览全部市场</Button>
        </Empty>
      )}
      {rows.length > limit && (
        <Button className="more" onClick={() => setLimit(limit + 12)}>
          加载更多
        </Button>
      )}
    </>
  );
}
