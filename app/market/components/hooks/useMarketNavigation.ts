import { useEffect, useState, type MouseEvent, type RefObject } from "react";

import type { Book, Side } from "~/market/contracts/book";

function readView(book: Book, search: string, eventId?: string) {
  const p = new URLSearchParams(search);
  const requested = Number(p.get("outcome"));
  const market = eventId
    ? book.markets.find((m) => m.id === eventId)
    : undefined;
  return {
    eventId,
    mode: eventId
      ? "detail"
      : p.has("leaderboard")
        ? "leaderboard"
        : p.has("portfolio") && book.viewer
          ? "portfolio"
          : "home",
    filter:
      p.get("type") === "numeric"
        ? "数值预测"
        : p.get("type") === "independent"
          ? "独立判断"
          : "全部",
    query: p.get("q") ?? "",
    category: p.get("category") ?? "热门",
    choice:
      Number.isInteger(requested) && market?.choices[requested] ? requested : 0,
    modal: p.has("create") && book.viewer?.admin ? "create" : "",
  };
}

export type MarketNavigation = ReturnType<typeof useMarketNavigation>;
export function useMarketNavigation(
  book: Book,
  live: RefObject<Book>,
  initialSearch: string,
  initialEvent?: string,
) {
  const { viewer } = book;
  const [first] = useState(() => readView(book, initialSearch, initialEvent));
  const [eventId, setEventId] = useState(first.eventId),
    [query, setQuery] = useState(first.query),
    [category, setCategory] = useState(first.category),
    [filter, setFilter] = useState(first.filter),
    [sort, setSort] = useState("默认排序");
  const [mode, setMode] = useState(first.mode),
    [modal, setModal] = useState(first.modal),
    [error, setError] = useState(""),
    [choice, setChoice] = useState(first.choice),
    [limit, setLimit] = useState(12);
  const [priceHint, setHint] = useState<{ side: Side; price: number } | null>(
    null,
  );
  function showView(next: ReturnType<typeof readView>) {
    setEventId(next.eventId);
    setMode(next.mode);
    setChoice(next.choice);
    setCategory(next.category);
    setQuery(next.query);
    setFilter(next.filter);
    setSort("默认排序");
    setLimit(12);
    setHint(null);
    setError("");
    setModal(next.modal);
  }
  // The private client has a complete book already. Keep ordinary links usable
  // in new tabs and leave authentication and unknown routes to the browser.
  function navigate(path: string, data = book) {
    const url = new URL(path, location.href);
    const id = url.pathname.split("/")[2];
    if (!data.preview && (eventId || id)) {
      location.assign(path);
      return;
    }
    if (url.href !== location.href) {
      if (data.preview && mode === "home" && query.trim())
        history.replaceState(null, "", "/?q=" + encodeURIComponent(query));
      if (data.preview) history.pushState(null, "", url);
      else history.replaceState(history.state, "", url);
    }
    showView(readView(data, url.search, id));
    window.scrollTo(0, 0);
  }
  function follow(e: MouseEvent<HTMLDivElement>) {
    if (
      !book.preview ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.ctrlKey ||
      e.metaKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const a = (e.target as Element).closest<HTMLAnchorElement>("a[href]");
    if (
      !a ||
      a.target ||
      a.hasAttribute("download") ||
      a.origin !== location.origin ||
      a.hash
    )
      return;
    if (a.pathname !== "/" && !/^\/event\/\d+$/.test(a.pathname)) return;
    e.preventDefault();
    navigate(a.pathname + a.search);
  }
  useEffect(() => {
    if (!book.preview) return;
    function restore() {
      showView(
        readView(
          live.current,
          location.search,
          location.pathname.split("/")[2],
        ),
      );
    }
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [book.preview]);
  function home(cat = "热门") {
    navigate(cat === "热门" ? "/" : "/?category=" + encodeURIComponent(cat));
  }
  function leaderboard() {
    navigate("/?leaderboard=1");
  }
  function portfolio() {
    if (!viewer) location.assign("/login");
    else navigate("/?portfolio=1");
  }
  const choose = (i: number) => {
    setChoice(i);
    setError("");
    setHint(null);
  };
  function dialog(s: string) {
    setError("");
    setModal(s);
  }
  function search(value: string) {
    setQuery(value);
    if (!eventId) {
      if (mode !== "home" || location.search)
        history.replaceState(history.state, "", "/");
      setMode("home");
      setCategory("热门");
      setFilter("全部");
    }
    setLimit(12);
  }
  function changeFilter(f: string) {
    const url = new URL(location.href);
    const kind =
      f === "数值预测" ? "numeric" : f === "独立判断" ? "independent" : "";
    if (kind) url.searchParams.set("type", kind);
    else url.searchParams.delete("type");
    history.replaceState(history.state, "", url);
    setFilter(f);
    setLimit(12);
  }
  return {
    eventId,
    mode,
    query,
    category,
    filter,
    sort,
    limit,
    choice,
    priceHint,
    modal,
    error,
    navigate,
    follow,
    home,
    leaderboard,
    portfolio,
    choose,
    dialog,
    search,
    changeFilter,
    setQuery,
    setSort,
    loadMore: () => setLimit((n) => n + 12),
    setHint,
    setModal,
    setError,
  };
}
