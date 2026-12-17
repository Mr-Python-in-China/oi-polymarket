import MarketHost from "~/market/components/MarketHost";
import { readBook } from "~/market/server/queries/book";

import type { Route } from "./+types/event";
export function loader({ params }: Route.LoaderArgs) {
  if (!/^[1-9]\d{0,18}$/.test(params.eventId))
    throw new Response("找不到市场", { status: 404 });
}
export async function ServerComponent({ params }: Route.ServerComponentProps) {
  const initial = await readBook();
  if (!initial.markets.some((e) => e.id === params.eventId))
    throw new Response("找不到市场", { status: 404 });
  return <MarketHost initial={initial} eventId={params.eventId} />;
}
