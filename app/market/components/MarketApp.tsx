import type { Book } from "~/market/contracts/book";
import type { Execute } from "~/market/contracts/market";

import { MarketDetail } from "./detail/MarketDetail";
import { MarketList } from "./home/MarketList";
import { useBookmarks } from "./hooks/useBookmarks";
import { useMarketBook } from "./hooks/useMarketBook";
import { useMarketCommands } from "./hooks/useMarketCommands";
import { useMarketNavigation } from "./hooks/useMarketNavigation";
import { Leaderboard } from "./leaderboard/Leaderboard";
import { MarketDialogs } from "./MarketDialogs";
import { Icon } from "./shared/art";
import { MarketHeader } from "./shared/MarketHeader";
import { PageChrome } from "./shared/Surface";
import { pendingLabel } from "./trading/pending";
import { Portfolio } from "./trading/Portfolio";

export function MarketApp({
  initial,
  initialSearch = "",
  eventId: initialEvent,
  execute,
}: {
  initial: Book;
  initialSearch?: string;
  eventId?: string;
  execute: Execute;
}) {
  const feed = useMarketBook(initial, execute);
  const { book, busy, notice, live } = feed;
  const view = useMarketNavigation(book, live, initialSearch, initialEvent);
  const {
    eventId,
    mode,
    choice,
    follow,
    dialog,
    error,
    setError,
    modal,
    portfolio,
    leaderboard,
  } = view;
  const bookmarks = useBookmarks();
  const { pending, receipt, lookup, send } = useMarketCommands(
    execute,
    feed,
    view,
  );
  const { viewer, markets } = book;
  const userName = viewer?.name;
  const m = eventId ? markets.find((v) => v.id === eventId) : undefined;
  const selected = m?.choices[choice] ?? m?.choices[0];
  const actions = { send, busy, execute };
  return (
    <div className="oi" onClick={follow}>
      {book.preview && <PageChrome />}
      <MarketHeader book={book} view={view} />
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
          <MarketList book={book} view={view} bookmarks={bookmarks} />
        ) : mode === "leaderboard" ? (
          <Leaderboard execute={execute} book={book} portfolio={portfolio} />
        ) : mode === "portfolio" && viewer ? (
          <Portfolio {...actions} book={book} leaderboard={leaderboard} />
        ) : m && selected ? (
          <MarketDetail
            book={book}
            market={m}
            selected={selected}
            view={view}
            bookmarks={bookmarks}
            actions={actions}
          />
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
        <MarketDialogs
          book={book}
          market={m}
          selected={selected}
          view={view}
          actions={actions}
        />
      )}
    </div>
  );
}
