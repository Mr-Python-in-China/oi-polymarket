"use client";

import { Leaderboard } from "./Leaderboard";
import { PendingReceipts, TradingNotice } from "./TradingFeedback";
import type { Book } from "./types";
import { useTradingBook } from "./useTradingBook";

export function LeaderboardPage({ initial }: { initial: Book }) {
  const trading = useTradingBook(initial);
  return (
    <div className="oi">
      <main className="wrap">
        <PendingReceipts {...trading} />
        <Leaderboard
          book={trading.book}
          portfolio={() => location.assign("/profile")}
        />
      </main>
      <TradingNotice {...trading} />
    </div>
  );
}
