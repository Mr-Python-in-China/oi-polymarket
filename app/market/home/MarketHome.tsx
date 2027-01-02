"use client";

import { Alert, Button } from "antd";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import {
  loadPending,
  pendingLabel,
  savePending,
  type Pending,
} from "~/trading/pendingRequests";

import { getMarketBook, getMarketReceipt } from "../server/queries";
import type { Book } from "../types";
import { Catalog } from "./Catalog";

import "./home.css";

function readFilters(search: string) {
  const params = new URLSearchParams(search);
  const kind = params.get("type");
  return {
    category: params.get("category") ?? "热门",
    query: params.get("q") ?? "",
    filter:
      kind === "numeric"
        ? "数值预测"
        : kind === "independent"
          ? "独立判断"
          : "全部",
  };
}

export default function MarketHome({ initial }: { initial: Book }) {
  const [book, setBook] = useState(initial);
  const { key, search } = useLocation();
  const [filters, setFilters] = useState(() => readFilters(search));
  useEffect(() => {
    setFilters(readFilters(location.search));
    resetCatalog((value) => value + 1);
  }, [key]);
  const [catalogKey, resetCatalog] = useState(0);
  const [marks, setMarks] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [checking, setChecking] = useState<string | null>(null);
  const [receipt, setReceipt] = useState("");
  const [offline, setOffline] = useState(false);
  const { viewer, markets, now } = book;
  const userName = viewer?.name;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("oim:bookmarks") ?? "[]");
      if (Array.isArray(saved)) setMarks(saved);
    } catch {}
    function restore() {
      setFilters(readFilters(location.search));
      resetCatalog((key) => key + 1);
    }
    function syncSearch() {
      setFilters(readFilters(location.search));
    }
    window.addEventListener("popstate", restore);
    window.addEventListener("oi:home-search", syncSearch);
    return () => {
      window.removeEventListener("popstate", restore);
      window.removeEventListener("oi:home-search", syncSearch);
    };
  }, []);

  useEffect(() => {
    setPending(userName ? loadPending(userName) : []);
    setReceipt("");
  }, [userName]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("oi:viewer", { detail: viewer }));
  }, [viewer]);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    let lastRead = Date.now();
    async function refresh(force = false) {
      if (
        document.hidden ||
        refreshing ||
        (!force && Date.now() - lastRead < 3500)
      )
        return;
      refreshing = true;
      try {
        const next = await getMarketBook();
        if (active) {
          setBook(next);
          setOffline(false);
          lastRead = Date.now();
        }
      } catch {
        if (active) setOffline(true);
      } finally {
        refreshing = false;
      }
    }
    const check = () => void refresh();
    const sync = () => void refresh(true);
    const timer = window.setInterval(check, 30000);
    window.addEventListener("focus", check);
    window.addEventListener("oi:boundary", sync);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("oi:boundary", sync);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);

  useEffect(() => {
    let next = Infinity;
    for (const market of markets) {
      for (const time of [market.examAt, market.deadline]) {
        if (time && time > now && time < next) next = time;
      }
    }
    if (next - now > 31000) return;
    const timer = setTimeout(
      () => window.dispatchEvent(new Event("oi:boundary")),
      next - now + 50,
    );
    return () => clearTimeout(timer);
  }, [markets, now]);

  function selectCategory(category = "热门") {
    const path =
      category === "热门" ? "/" : "/?category=" + encodeURIComponent(category);
    if (location.pathname + location.search !== path)
      history.pushState(history.state, "", path);
    setFilters(readFilters(new URL(path, location.href).search));
    resetCatalog((key) => key + 1);
    window.dispatchEvent(new Event("oi:home-search"));
    window.scrollTo(0, 0);
  }

  function updateFilter(filter: string) {
    const url = new URL(location.href);
    if (filter === "数值预测") url.searchParams.set("type", "numeric");
    else if (filter === "独立判断") url.searchParams.set("type", "independent");
    else url.searchParams.delete("type");
    history.replaceState(history.state, "", url);
    setFilters((current) => ({ ...current, filter }));
  }

  function toggle(id: string) {
    const next = marks.includes(id)
      ? marks.filter((mark) => mark !== id)
      : [...marks, id];
    setMarks(next);
    try {
      localStorage.setItem("oim:bookmarks", JSON.stringify(next));
    } catch {}
  }

  async function lookup(entry: Pending) {
    if (checking) return;
    setChecking(entry.key);
    try {
      const result = await getMarketReceipt(entry.key);
      if ("found" in result && result.found) {
        const remaining = pending.filter((row) => row.key !== entry.key);
        setPending(remaining);
        const saved = userName && savePending(userName, remaining);
        setReceipt(
          !saved && remaining.length
            ? "当前浏览器无法保存待确认操作，请保持页面打开"
            : result.message || "已收到原操作回执",
        );
      } else {
        setReceipt(
          "found" in result && result.found === false
            ? "暂未查到回执，按原参数重试将沿用原编号"
            : "暂时无法核对，请稍后重试",
        );
      }
    } catch {
      setReceipt("暂时无法核对，请稍后重试");
    } finally {
      setChecking(null);
      window.dispatchEvent(new Event("oi:boundary"));
    }
  }

  return (
    <div className="oi market-home">
      <main className="wrap">
        {offline && (
          <Alert type="warning" showIcon message="连接中断，正在尝试刷新行情" />
        )}
        {(pending.length > 0 || receipt) && (
          <Alert
            type="info"
            showIcon
            message={receipt || "有操作待确认，请先核对结果"}
            description={pending.map((entry) => (
              <div className="row" key={entry.key}>
                <span>{pendingLabel(entry.cmd)}</span>
                <Button
                  disabled={checking !== null}
                  loading={checking === entry.key}
                  onClick={() => void lookup(entry)}
                >
                  核对结果
                </Button>
              </div>
            ))}
          />
        )}
        <Catalog
          key={catalogKey}
          book={book}
          {...filters}
          marks={marks}
          toggle={toggle}
          updateFilter={updateFilter}
          reset={() => selectCategory()}
        />
      </main>
    </div>
  );
}
