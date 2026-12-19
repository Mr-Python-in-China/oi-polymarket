import type { FC } from "react";

import CreateMarketPage from "~/admin/CreateMarketPage";

import type { Route } from "./+types/create";

export const ServerComponent: FC<Route.ServerComponentProps> = async () => {
  return <CreateMarketPage />;
};
