import type { FC } from "react";

import CreateMarketPage from "~/components/CreateMarketPage";

import type { Route } from "./+types/create";

export const ServerComponent: FC<Route.ServerComponentProps> = async () => {
  return <CreateMarketPage />;
};
