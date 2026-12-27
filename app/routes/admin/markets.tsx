import ManageMarketsPage from "~/admin/markets/ManageMarketsPage";
import { listMarkets } from "~/admin/markets/server/queries";

import type { Route } from "./+types/markets";
export function loader({ url }: Route.LoaderArgs) {
  const params = url.searchParams;
  return {
    q: params.get("q") ?? undefined,
    type: params.get("type") ?? undefined,
    status: params.get("status") ?? undefined,
    visibility: params.get("visibility") ?? undefined,
    page: params.get("page") ?? undefined,
  };
}
export async function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  return <ManageMarketsPage data={await listMarkets(loaderData)} />;
}
