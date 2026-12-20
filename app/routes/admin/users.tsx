import ManageUsersPage from "~/admin/ManageUsersPage";
import { listAdminGrants, listUsers } from "~/admin/server/adminUsers";

import type { Route } from "./+types/users";

export async function loader({ url }: Route.LoaderArgs) {
  const params = url.searchParams;
  const page = Number(params.get("page") ?? 1);
  if (params.get("view") === "history") return listAdminGrants({ page });
  return listUsers({
    page,
    name: params.get("name") ?? "",
    id: params.get("id")?.trim() ?? "",
    role: params.get("role") ?? "ALL",
  });
}

export function ServerComponent({ loaderData }: Route.ServerComponentProps) {
  return <ManageUsersPage data={loaderData} />;
}
