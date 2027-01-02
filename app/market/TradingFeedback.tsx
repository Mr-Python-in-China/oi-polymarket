import { pendingLabel } from "~/trading/pendingRequests";

import { Icon } from "./art";
import type { useTradingBook } from "./useTradingBook";

type TradingState = ReturnType<typeof useTradingBook>;

export function PendingReceipts({
  pending,
  actions: { busy },
  book: { viewer },
  receipt,
  lookup,
}: TradingState) {
  return pending.length > 0 && !busy && viewer ? (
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
  ) : null;
}

export function TradingNotice({
  notice,
  error,
  setError,
  modal,
}: TradingState & { modal?: string }) {
  return (
    <>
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
    </>
  );
}
