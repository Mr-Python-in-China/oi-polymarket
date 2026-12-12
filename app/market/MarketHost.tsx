"use client";
import { useLocation } from "react-router";

import { marketAction } from "~/functions/market";

import { MarketApp } from "./MarketApp";
import type { Book } from "./types";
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
