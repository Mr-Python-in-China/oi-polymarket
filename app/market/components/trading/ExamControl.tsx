import type { Market } from "~/market/contracts/book";

import { timeText } from "../shared/format";
import { type TradingProps } from "./controls";

export function ExamControl({
  book,
  send,
  busy,
  market: m,
}: TradingProps & { market?: Market }) {
  const viewer = book.viewer;
  if (!viewer || (m && (!m.examAt || m.examAt <= book.now))) return null;
  const enabled = m?.autoCancel ?? viewer.autoCancel;
  return (
    <div className={m ? "examPref" : "panel box examPref"}>
      <label className="row">
        <strong>{m ? "开考时自动撤单" : "开考时默认自动撤单"}</strong>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          disabled={busy}
          onChange={(e) =>
            void send({
              kind: "preference",
              event: m?.id,
              enabled: e.target.checked,
            })
          }
        />
      </label>
      <small>
        {m?.examAt
          ? timeText(m.examAt) + " · 北京时间"
          : "适用于设有开考时间的市场，单独设置优先。"}
      </small>
      {m && (
        <div className="row">
          <small>
            {m.autoCancel == null ? "跟随个人设置" : "本市场单独设置"}
          </small>
          {m.autoCancel != null && (
            <button
              type="button"
              disabled={busy}
              className="blue"
              onClick={() =>
                void send({ kind: "preference", event: m.id, enabled: null })
              }
            >
              恢复默认
            </button>
          )}
        </div>
      )}
      <p>
        {enabled
          ? "只撤销开考前未成交的部分，保留已成交持仓。"
          : "开考前的挂单会保留，直到成交、撤销或结算。"}
      </p>
    </div>
  );
}
