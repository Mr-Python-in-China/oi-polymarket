"use client";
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
  return (
    <MarketApp initial={initial} eventId={eventId} execute={marketAction} />
  );
}
