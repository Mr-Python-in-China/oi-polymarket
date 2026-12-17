import { useEffect, useState } from "react";

import type { Action, Execute } from "~/market/contracts/market";

import {
  loadPending,
  savePending,
  prepareRequest,
  type Pending,
} from "../trading/pending";
import type { MarketFeed } from "./useMarketBook";
import type { MarketNavigation } from "./useMarketNavigation";

export function useMarketCommands(
  execute: Execute,
  feed: MarketFeed,
  view: MarketNavigation,
) {
  const { setNotice } = feed;
  const { navigate, setError, setModal } = view;
  const [pending, setPending] = useState<Pending[]>([]);
  const [receipt, setReceipt] = useState("");
  const userName = feed.book.viewer?.name;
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
    if (!feed.begin("receipt")) return;
    setError("");
    try {
      const r = await execute({ kind: "receipt", key: entry.key });
      if (r.found) {
        persist(pending.filter((p) => p.key !== entry.key));
        setNotice(r.message || "已收到原操作回执");
        setReceipt("");
      } else
        setReceipt(
          r.found === false
            ? "暂未查到回执，按原参数重试将沿用原编号"
            : "暂时无法核对，请稍后重试",
        );
    } catch {
      setReceipt("暂时无法核对，请稍后重试");
    } finally {
      feed.end();
      window.dispatchEvent(new Event("oi:boundary"));
    }
  }
  async function send(action: Action) {
    if (!feed.begin("write")) return false;
    setError("");
    const request = prepareRequest(action, pending);
    const { key } = request;
    persist(request.rows);
    const finish = () => {
      persist(request.rows.filter((p) => p.key !== key));
      setReceipt("");
    };
    try {
      const res = await execute({ ...action, key });
      if (res.uncertain) throw Error();
      if (res.error) {
        finish();
        setError(res.error);
        return false;
      }
      if (!res.book && !res.committed) throw Error();
      finish();
      if (action.kind !== "preference") setModal("");
      if (!res.book) {
        setError(
          (res.message || "操作成功") + "。行情未刷新，请刷新页面，勿重复提交",
        );
        return true;
      }
      feed.accept(res.book);
      setNotice(res.message || "操作已完成");
      if (res.created) navigate("/event/" + res.created, res.book);
      return true;
    } catch {
      setError("未收到操作确认，请先核对结果。");
      return false;
    } finally {
      feed.end();
    }
  }
  return { pending, receipt, lookup, send };
}
