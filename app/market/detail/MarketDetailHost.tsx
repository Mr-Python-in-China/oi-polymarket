"use client";

import { useLocation } from "react-router";

import type { Book } from "../types";
import { MarketDetail } from "./MarketDetail";

export default function MarketDetailHost({
  initial,
  marketId,
}: {
  initial: Book;
  marketId: string;
}) {
  const { search } = useLocation();
  return (
    <MarketDetail
      initial={initial}
      initialSearch={search}
      marketId={marketId}
    />
  );
}
