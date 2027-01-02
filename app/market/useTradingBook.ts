import { startTransition, useEffect, useRef, useState } from "react";

import {
  loadPending,
  savePending,
  prepareRequest,
  type Pending,
  type PendingCommand,
} from "~/trading/pendingRequests";

import { getMarketBook, getMarketReceipt } from "./server/queries";
import {
  cancelMarketOrder,
  cancelMarketOrders,
  placeMarketOrder,
  setMarketPreference,
} from "./server/trading";
import type { Book, MarketOrderInput, MutationResult } from "./types";

export function useTradingBook(initial: Book, closeSheet?: () => void) {
  const [book, setBook] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false),
    version = useRef(0);
  const live = useRef(initial),
    lastRead = useRef(0);
  const { viewer, markets, now } = book;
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
        const next = await getMarketBook();
        if (disposed || version.current !== v || lock.current) return;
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
  const [pending, setPending] = useState<Pending[]>([]);
  const [receipt, setReceipt] = useState("");
  const userName = viewer?.name;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("oi:viewer", { detail: viewer }));
  }, [viewer]);
  useEffect(() => {
    setPending(userName ? loadPending(userName) : []);
    setReceipt("");
  }, [userName]);
  function persist(rows: Pending[]) {
    setPending(rows);
    if (userName && !savePending(userName, rows) && rows.length)
      setReceipt("当前浏览器无法保存待确认操作，请保持页面打开");
  }
  async function lookup(entry: Pending) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await getMarketReceipt(entry.key);
      if ("found" in r && r.found) {
        persist(pending.filter((p) => p.key !== entry.key));
        setNotice(r.message || "已收到原操作回执");
        setReceipt("");
      } else
        setReceipt(
          "found" in r && r.found === false
            ? "暂未查到回执，按原参数重试将沿用原编号"
            : "暂时无法核对，请稍后重试",
        );
    } catch {
      setReceipt("暂时无法核对，请稍后重试");
    } finally {
      lock.current = false;
      setBusy(false);
      window.dispatchEvent(new Event("oi:boundary"));
    }
  }
  async function submit<Result extends MutationResult>(
    apply: () => Promise<Result>,
    {
      request,
      closeModal = true,
      onRefresh,
    }: {
      request?: ReturnType<typeof prepareRequest>;
      closeModal?: boolean;
      onRefresh?: (result: Result, book: Book) => void;
    } = {},
  ) {
    if (lock.current) return false;
    lock.current = true;
    version.current++;
    setBusy(true);
    setError("");
    if (request) persist(request.rows);
    const finish = () => {
      if (request)
        persist(request.rows.filter((entry) => entry.key !== request.key));
      setReceipt("");
    };
    try {
      const res = await apply();
      if (!res.committed) {
        if (res.uncertain) throw Error();
        finish();
        setError(res.error);
        return false;
      }
      finish();
      if (closeModal) closeSheet?.();
      if (!res.book) {
        setError(
          (res.message || "操作成功") + "。行情未刷新，请刷新页面，勿重复提交",
        );
        return true;
      }
      lastRead.current = Date.now();
      live.current = res.book;
      setBook(res.book);
      setNotice(res.message || "操作已完成");
      onRefresh?.(res, res.book);
      return true;
    } catch {
      setError("未收到操作确认，请先核对结果。");
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function submitTracked<Result extends MutationResult>(
    command: PendingCommand,
    apply: (key: string) => Promise<Result>,
    onRefresh?: (result: Result, book: Book) => void,
  ) {
    if (lock.current) return Promise.resolve(false);
    const request = prepareRequest(command, pending);
    return submit(() => apply(request.key), { request, onRefresh });
  }
  const actions = {
    busy,
    placeOrder: (input: MarketOrderInput) =>
      submitTracked({ kind: "order", ...input }, (key) =>
        placeMarketOrder({ ...input, key }),
      ),
    cancelOrder: (id: string) => submit(() => cancelMarketOrder({ id })),
    cancelOrders: (marketId: string) =>
      submitTracked({ kind: "cancelAll", marketId }, (key) =>
        cancelMarketOrders({ marketId, key }),
      ),
    setPreference: (input: { marketId?: string; enabled: boolean | null }) =>
      submit(() => setMarketPreference(input), { closeModal: false }),
  };
  return {
    book,
    live,
    actions,
    submitTracked,
    pending,
    receipt,
    lookup,
    notice,
    error,
    setError,
  };
}
