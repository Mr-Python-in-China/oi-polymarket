import type { FC } from "react";

import CreateEventPage from "~/market/components/management/CreateEventPage";

import type { Route } from "./+types/create";

export const ServerComponent: FC<Route.ServerComponentProps> = async () => {
  return <CreateEventPage />;
};
