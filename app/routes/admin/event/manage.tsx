import ManageEventsPage from "~/market/components/management/ManageEventsPage";
import { readBook } from "~/market/server/queries/book";

import type { Route } from "./+types/manage";

export async function ServerComponent({ params }: Route.ServerComponentProps) {
  const initial = await readBook(true);
  if (!initial.markets.some((market) => market.id === params.eventId))
    throw new Response("找不到市场", { status: 404 });
  return <ManageEventsPage initial={initial} eventId={params.eventId} />;
}
