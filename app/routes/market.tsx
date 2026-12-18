import MarketHost from "~/market/MarketHost";
import { readBook } from "~/market/postgres";

import type { Route } from "./+types/market";
export function loader({ params }: Route.LoaderArgs) {
  if (!/^[1-9]\d{0,18}$/.test(params.marketId))
    throw new Response("找不到市场", { status: 404 });
}
export async function ServerComponent({ params }: Route.ServerComponentProps) {
  const initial = await readBook();
  if (!initial.markets.some((e) => e.id === params.marketId))
    throw new Response("找不到市场", { status: 404 });
  return <MarketHost initial={initial} marketId={params.marketId} />;
}
