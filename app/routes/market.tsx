import MarketDetailHost from "~/market/detail/MarketDetailHost";
import { readPublicBook } from "~/market/publicBook";

import type { Route } from "./+types/market";
export function loader({ params }: Route.LoaderArgs) {
  if (!/^[1-9]\d{0,18}$/.test(params.marketId))
    throw new Response("找不到市场", { status: 404 });
}
export async function ServerComponent({ params }: Route.ServerComponentProps) {
  const initial = await readPublicBook();
  if (!initial.markets.some((e) => e.id === params.marketId))
    throw new Response("找不到市场", { status: 404 });
  return <MarketDetailHost initial={initial} marketId={params.marketId} />;
}
