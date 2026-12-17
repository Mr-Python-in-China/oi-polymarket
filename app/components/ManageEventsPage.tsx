"use client";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { marketAction } from "~/functions/market";
import { Brand, Icon } from "~/market/components/shared/art";
import { timeText } from "~/market/components/shared/format";
import { Sheet } from "~/market/components/shared/Surface";
import type { Book, Market } from "~/market/contracts/book";
import type { Action } from "~/market/contracts/market";
import { settled } from "~/market/domain/markets";
import { payout, validValue } from "~/market/domain/numeric";

import "./management.css";

const groupFor = (markets: Market[], market: Market) =>
  market.family
    ? markets.filter((item) => item.family?.id === market.family!.id)
    : [market];
const kindText = (market: Market) =>
  market.family ? "独立判断" : market.numeric ? "数值预测" : "互斥选项";

export default function ManageEventsPage({
  initial,
  eventId,
}: {
  initial: Book;
  eventId?: string;
}) {
  const [book, setBook] = useState(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [visibility, setVisibility] = useState("all");
  const [confirm, setConfirm] = useState<{
    action: Action;
    title: string;
    detail: string;
  } | null>(null);
  async function refresh() {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await marketAction({ kind: "manage" });
      if (!result.book) throw new Error(result.error ?? "刷新失败");
      setBook(result.book);
      setStale(false);
    } catch {
      setError("无法刷新，请稍后重试。");
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  async function send(action: Action) {
    if (active.current || stale) return false;
    active.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await marketAction(action);
      if (!result.committed) {
        setError(result.error ?? "未收到确认，请刷新核对操作结果。");
        if (result.uncertain) setStale(true);
        return false;
      }
      setNotice(result.message ?? "操作成功");
      const updated = await marketAction({ kind: "manage" }).catch(() => null);
      if (updated?.book) setBook(updated.book);
      else {
        setStale(true);
        setError("操作已完成，但未能刷新数据。请刷新后继续操作。");
      }
      setConfirm(null);
      return true;
    } catch {
      setStale(true);
      setError("连接中断，请刷新核对操作结果后再继续。");
      return false;
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  const market = book.markets.find((item) => item.id === eventId);
  const group = market ? groupFor(book.markets, market) : [];
  const groups = book.markets.filter(
    (item, index, items) =>
      !item.family ||
      items.findIndex((peer) => peer.family?.id === item.family!.id) === index,
  );
  const rows = groups.filter((item) => {
    const peers = groupFor(book.markets, item);
    const done = peers.every(settled);
    return (
      (!query.trim() ||
        peers.some((peer) =>
          (peer.title + " " + peer.description)
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
        )) &&
      (type === "all" ||
        type ===
          (item.family
            ? "independent"
            : item.numeric
              ? "numeric"
              : "single")) &&
      (status === "all" || (status === "settled" ? done : !done)) &&
      (visibility === "all" ||
        (visibility === "hidden" ? item.hidden : !item.hidden))
    );
  });
  return (
    <main className="oi management">
      <header className="managementHeader">
        <Brand />
        <nav aria-label="管理导航">
          <Link to="/admin/events">
            <Icon name="list" />
            市场管理
          </Link>
          <Link to="/admin/event/create">
            <Icon name="plus" />
            创建市场
          </Link>
          <button type="button" onClick={refresh} disabled={busy}>
            刷新
          </button>
        </nav>
      </header>
      <div className="managementHeading">
        <div>
          <p className="managementMeta">管理员</p>
          <h1>
            {market ? (market.family?.title ?? market.title) : "市场管理"}
          </h1>
        </div>
        {market && !market.hidden && (
          <Link to={"/event/" + market.id}>查看公开页面</Link>
        )}
      </div>
      {notice && (
        <p className="managementNotice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="red" role="alert">
          {error}
        </p>
      )}
      {eventId && !market && <p role="alert">找不到市场，请返回管理列表。</p>}
      {!eventId && (
        <>
          <div className="managementFilters">
            <label>
              搜索
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="标题或描述"
              />
            </label>
            <label>
              类型
              <select
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                <option value="all">全部类型</option>
                <option value="single">互斥选项</option>
                <option value="numeric">数值预测</option>
                <option value="independent">独立判断</option>
              </select>
            </label>
            <label>
              结算状态
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="all">全部状态</option>
                <option value="open">未全部结算</option>
                <option value="settled">已全部结算</option>
              </select>
            </label>
            <label>
              可见性
              <select
                value={visibility}
                onChange={(event) => setVisibility(event.target.value)}
              >
                <option value="all">全部市场</option>
                <option value="visible">公开</option>
                <option value="hidden">已隐藏</option>
              </select>
            </label>
          </div>
          <p className="managementMeta">{rows.length} 个市场</p>
          <div className="managementList">
            {rows.map((item) => {
              const peers = groupFor(book.markets, item);
              return (
                <Link
                  className="managementRow"
                  key={item.id}
                  to={"/admin/event/" + item.id + "/manage"}
                >
                  <div>
                    <strong>{item.family?.title ?? item.title}</strong>
                    <span className="managementMeta">
                      {kindText(item)} · {item.category} · #{item.id}
                    </span>
                  </div>
                  <span>
                    {peers.filter(settled).length}/{peers.length} 已结算
                  </span>
                  <span>{item.hidden ? "已隐藏" : "公开"}</span>
                  <span className="managementMeta">
                    {timeText(item.deadline)}
                  </span>
                  <Icon name="settings" />
                </Link>
              );
            })}
            {!rows.length && (
              <p className="managementEmpty">没有符合条件的市场</p>
            )}
          </div>
        </>
      )}
      {market && (
        <>
          <div className="managementSummary">
            <span>{kindText(market)}</span>
            <span>
              {group.filter(settled).length}/{group.length} 已结算
            </span>
            <span>截止 {timeText(market.deadline)}</span>
            <span>{market.hidden ? "已隐藏" : "公开"}</span>
            <button
              type="button"
              disabled={busy || stale || !group.every(settled)}
              onClick={() =>
                setConfirm({
                  action: {
                    kind: "setHidden",
                    event: market.id,
                    hidden: !market.hidden,
                  },
                  title: market.hidden ? "恢复显示" : "隐藏市场",
                  detail: market.hidden
                    ? "恢复后，市场将重新出现在公开列表和详情中。"
                    : "隐藏后，公开列表不再展示，公开详情返回不存在。历史记录和结算收益不变。",
                })
              }
            >
              {market.hidden
                ? "恢复显示"
                : market.family
                  ? "隐藏整组"
                  : "隐藏市场"}
            </button>
          </div>
          <div className="managementEditors">
            {group.map((item) => (
              <EventEditor
                key={item.id}
                market={item}
                busy={busy || stale || !ready}
                send={send}
                confirm={setConfirm}
              />
            ))}
          </div>
        </>
      )}
      {confirm && (
        <Sheet
          title={confirm.title}
          close={() => {
            if (!busy) setConfirm(null);
          }}
        >
          <p>{confirm.detail}</p>
          <div className="managementActions">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirm(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy || stale}
              onClick={() => send(confirm.action)}
            >
              {busy ? "处理中…" : "确认" + confirm.title}
            </button>
          </div>
        </Sheet>
      )}
    </main>
  );
}

function EventEditor({
  market,
  busy,
  send,
  confirm,
}: {
  market: Market;
  busy: boolean;
  send: (action: Action) => Promise<boolean>;
  confirm: (value: { action: Action; title: string; detail: string }) => void;
}) {
  const [value, setValue] = useState("");
  const [winner, setWinner] = useState(market.choices[0]?.id ?? "");
  const [revision, setRevision] = useState(0);
  const numeric = market.numeric;
  const fixedChoices = Boolean(numeric || market.family);
  const valid =
    numeric &&
    value.trim() !== "" &&
    validValue(Number(value)) &&
    Number(value) >= numeric.min &&
    Number(value) <= numeric.max;
  const paid = numeric && valid ? payout(numeric, Number(value)) : null;
  return (
    <section className="managementEditor">
      <h2>{market.family?.option ?? "市场文字"}</h2>
      <form
        key={revision}
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const saved = await send({
            kind: "edit",
            event: market.id,
            title: String(data.get("title")),
            description: String(data.get("description")),
            ...(market.family ? { subject: String(data.get("subject")) } : {}),
            choices: market.choices.map((choice) => ({
              id: choice.id,
              title: fixedChoices
                ? choice.title
                : String(data.get("choice-" + choice.id)),
            })),
          });
          if (saved) setRevision((current) => current + 1);
        }}
      >
        <fieldset disabled={busy}>
          <label>
            {market.family ? "组标题" : "标题"}
            <input
              name="title"
              defaultValue={market.family?.title ?? market.title}
              required
              maxLength={120}
            />
          </label>
          <label>
            {market.family ? "组描述" : "描述"}
            <textarea
              name="description"
              defaultValue={market.description}
              required
              maxLength={2000}
              rows={4}
            />
          </label>
          {market.family && (
            <label>
              判断项标题
              <input
                name="subject"
                defaultValue={market.family.option}
                required
                maxLength={60}
              />
            </label>
          )}
          <div className="managementChoices">
            {market.choices.map((choice, index) => (
              <label key={choice.id}>
                选项 {index + 1}
                <input
                  name={"choice-" + choice.id}
                  defaultValue={choice.title}
                  required
                  maxLength={60}
                  readOnly={fixedChoices}
                />
              </label>
            ))}
          </div>
          <div className="managementActions">
            <button className="primary" type="submit">
              <Icon name="check" />
              保存文字
            </button>
          </div>
        </fieldset>
      </form>
      <div className="managementSettlement">
        <h3>{settled(market) ? "结算结果" : "结算"}</h3>
        {settled(market) ? (
          <p>
            {numeric
              ? numeric.result + " " + numeric.unit
              : market.choices.find((choice) => choice.id === market.winner)
                  ?.title}
          </p>
        ) : (
          <>
            {numeric ? (
              <label>
                实际结果（{numeric.min}–{numeric.max} {numeric.unit}）
                <input
                  type="number"
                  step="0.01"
                  min={numeric.min}
                  max={numeric.max}
                  value={value}
                  disabled={busy}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
            ) : (
              <label>
                胜出选项
                <select
                  value={winner}
                  disabled={busy}
                  onChange={(event) => setWinner(event.target.value)}
                >
                  {market.choices.map((choice) => (
                    <option key={choice.id} value={choice.id}>
                      {choice.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {paid && (
              <p className="managementMeta">
                每份兑付：
                {(["HIGH", "LOW"] as const).map((role, index) => {
                  const choice = market.choices.find(
                    (item) => item.role === role,
                  );
                  return choice ? (
                    <span key={role}>
                      {index ? " · " : ""}
                      {choice.title} {paid[index]}
                    </span>
                  ) : null;
                })}{" "}
                金牌
              </p>
            )}
            <button
              type="button"
              disabled={busy || (numeric ? !valid : !winner)}
              onClick={() =>
                confirm({
                  title: "结算",
                  action: numeric
                    ? {
                        kind: "resolveValue",
                        event: market.id,
                        value: Number(value),
                      }
                    : { kind: "settle", event: market.id, choice: winner },
                  detail:
                    "确定将「" +
                    (market.family?.option ?? market.title) +
                    "」结算为「" +
                    (numeric
                      ? value + " " + numeric.unit
                      : market.choices.find((choice) => choice.id === winner)
                          ?.title) +
                    "」？此操作不可撤销，剩余挂单将撤销并返还担保，持仓将按结果兑付。",
                })
              }
            >
              <Icon name="check" />
              结算
            </button>
          </>
        )}
      </div>
    </section>
  );
}
