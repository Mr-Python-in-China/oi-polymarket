import { startTransition, useEffect, useRef, useState } from "react";

import type { Book } from "~/market/contracts/book";
import type { Execute } from "~/market/contracts/market";

export type MarketFeed = ReturnType<typeof useMarketBook>;

export function useMarketBook(initial: Book, execute: Execute) {
  const [book, setBook] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const { markets, now } = book;
  const lock = useRef(false);
  const version = useRef(0);
  const live = useRef(initial);
  const lastRead = useRef(0);

  // Ignore snapshots requested before a write, even if they arrive after it finishes.
  function begin(kind: "receipt" | "write") {
    if (lock.current) return false;
    lock.current = true;
    if (kind === "write") version.current++;
    setBusy(true);
    return true;
  }
  function end() {
    lock.current = false;
    setBusy(false);
  }
  function accept(next: Book) {
    lastRead.current = Date.now();
    live.current = next;
    setBook(next);
  }
  useEffect(() => {
    let pending = false,
      disposed = false;
    lastRead.current = Date.now();
    async function refresh(force = false) {
      if (
        document.hidden ||
        lock.current ||
        pending ||
        (!force && Date.now() - lastRead.current < 3500)
      )
        return;
      const v = version.current;
      pending = true;
      try {
        const r = await execute();
        if (disposed || version.current !== v || lock.current) return;
        if (r.error || (!r.book && !r.checkedAt)) throw new Error();
        const next = r.book ?? { ...live.current, now: r.checkedAt! };
        live.current = next;
        lastRead.current = Date.now();
        startTransition(() => {
          setBook(next);
          setNotice((s) => (s.startsWith("连接中断") ? "" : s));
        });
      } catch {
        if (!disposed && version.current === v)
          setNotice("连接中断，正在尝试刷新行情");
      } finally {
        pending = false;
      }
    }
    const check = () => void refresh();
    const sync = () => void refresh(true);
    const timer = setInterval(check, 30000);
    window.addEventListener("focus", check);
    window.addEventListener("oi:boundary", sync);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      window.removeEventListener("focus", check);
      window.removeEventListener("oi:boundary", sync);
      document.removeEventListener("visibilitychange", check);
      clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    let next = Infinity;
    for (const market of markets) {
      for (const t of [market.examAt, market.deadline])
        if (t && t > now && t < next) next = t;
    }
    if (!Number.isFinite(next) || next - now > 31000) return;
    const timer = setTimeout(
      () => window.dispatchEvent(new Event("oi:boundary")),
      next - now + 50,
    );
    return () => clearTimeout(timer);
  }, [markets, now]);
  useEffect(() => {
    if (notice && !notice.startsWith("连接中断")) {
      const id = setTimeout(() => setNotice(""), 3600);
      return () => clearTimeout(id);
    }
  }, [notice]);
  return { book, live, busy, notice, setNotice, begin, end, accept };
}
