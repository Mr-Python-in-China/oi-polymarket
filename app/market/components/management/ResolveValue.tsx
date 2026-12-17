import { useState } from "react";

import type { Market } from "~/market/contracts/book";
import { payout, validValue } from "~/market/domain/numeric";

import { MarketForm } from "../shared/Fields";
import { type TradingControls } from "../trading/controls";

export function ResolveValue({
  m,
  send,
  busy,
}: TradingControls & { m: Market }) {
  const [value, set] = useState("");
  const b = m.numeric;
  if (!b) return null;
  const x = Number(value);
  const pay =
    value && validValue(x) && x >= b.min && x <= b.max ? payout(b, x) : null;
  return (
    <MarketForm
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (pay && !busy)
          void send({ kind: "resolveValue", event: m.id, value: x });
      }}
    >
      <b>{m.title}</b>
      <label>
        最终结果（{b.min} 至 {b.max} {b.unit}）
        <input
          type="number"
          required
          min={b.min}
          max={b.max}
          step="0.01"
          value={value}
          onChange={(e) => set(e.target.value)}
          aria-label="最终结果"
        />
      </label>
      {pay && (
        <div className="payPreview">
          <b>每份兑付</b>
          <p>
            看高 {pay[0]} 金牌 · 看低 {pay[1]} 金牌
          </p>
        </div>
      )}
      <p>未成交挂单将退还，所有持仓按上方金额兑付。结算后无法撤销。</p>
      <button type="submit" className="primary" disabled={busy || !pay}>
        {pay ? "确认按 " + x + b.unit + " 结算" : "录入有效结果后结算"}
      </button>
    </MarketForm>
  );
}
