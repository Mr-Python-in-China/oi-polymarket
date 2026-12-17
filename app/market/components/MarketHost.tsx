"use client";
import { useLocation } from "react-router";

import { marketAction } from "~/functions/market";
import type { Book } from "~/market/types";

import { MarketApp } from "./MarketApp";
export default function MarketHost({
  initial,
  eventId,
}: {
  initial: Book;
  eventId?: string;
}) {
  const { search } = useLocation();
  return (
    <MarketApp
      initialSearch={search}
      initial={initial}
      eventId={eventId}
      execute={marketAction}
    />
  );
}
