import { useMemo } from "react";
import { Link } from "react-router";

import type { Book } from "~/market/contracts/book";

import { type Bookmarks } from "../hooks/useBookmarks";
import { type MarketNavigation } from "../hooks/useMarketNavigation";
import { Icon } from "../shared/art";
import { choicesFor, Pick } from "../shared/Fields";
import { status } from "../shared/marketLinks";
import { Card } from "./Card";
import { Featured } from "./Featured";

export function MarketList({
  book,
  view,
  bookmarks,
}: {
  book: Book;
  view: MarketNavigation;
  bookmarks: Bookmarks;
}) {
  const { markets, now, viewer } = book;
  const {
    category,
    query,
    filter,
    sort,
    changeFilter,
    setSort,
    dialog,
    limit,
    home,
    loadMore,
  } = view;
  const { marks, toggle } = bookmarks;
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
        <div className="filters">
          {["全部", "进行中", "待结算", "已结算", "数值预测", "独立判断"].map(
            (f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => changeFilter(f)}
              >
                {f}
              </button>
            ),
          )}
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
            <Link to="/admin/events">
              <Icon name="settings" size={18} />
              管理市场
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
            {category === "收藏" ? "还没有收藏的市场" : "没有符合条件的市场"}
          </h2>
          <button onClick={() => home()} className="soft">
            浏览全部市场
          </button>
        </div>
      )}
      {rows.length > limit && (
        <button className="soft more" onClick={loadMore}>
          加载更多
        </button>
      )}
    </>
  );
}
