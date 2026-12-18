import ManageMarketsPage from "~/components/ManageMarketsPage";
import { readBook } from "~/market/postgres";

import type { Route } from "./+types/manage";

export async function ServerComponent({ params }: Route.ServerComponentProps) {
  const initial = await readBook(true);
  if (!initial.markets.some((market) => market.id === params.marketId))
    throw new Response("找不到市场", { status: 404 });
  return <ManageMarketsPage initial={initial} marketId={params.marketId} />;
}
