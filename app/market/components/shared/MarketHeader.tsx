import { useEffect, useRef } from "react";

import type { Book } from "~/market/contracts/book";
import { categories } from "~/market/domain/markets";

import { type MarketNavigation } from "../hooks/useMarketNavigation";
import { Icon, Coin, Brand } from "./art";
import { number } from "./format";
import { link } from "./marketLinks";
import { CategoryNav } from "./Surface";

export function MarketHeader({
  book,
  view,
}: {
  book: Book;
  view: MarketNavigation;
}) {
  const { viewer, markets } = book;
  const {
    dialog,
    query,
    setQuery,
    search,
    navigate,
    eventId,
    portfolio,
    mode,
    leaderboard,
    home,
    category,
  } = view;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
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
    return () => window.removeEventListener("keydown", hotkey);
  }, []);
  return (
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
            placeholder="搜索赛事或关键词"
            aria-label="搜索市场"
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && eventId)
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
          {eventId && query && (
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
                  eventId
                    ? "/event/" + eventId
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
  );
}
