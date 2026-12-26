import ManageUsersPage from "~/admin/users/ManageUsersPage";
import { listAdminGrants, listUsers } from "~/admin/users/server/adminUsers";
import UserGrantHistory from "~/admin/users/UserGrantHistory";
import UserManagementLayout from "~/admin/users/UserManagementLayout";

import type { Route } from "./+types/users";

export async function loader({ url }: Route.LoaderArgs) {
  const params = url.searchParams;
  return {
    view: params.get("view"),
    page: Number(params.get("page") ?? 1),
    name: params.get("name") ?? "",
    id: params.get("id")?.trim() ?? "",
    role: params.get("role") ?? "ALL",
    actor: params.get("actor") ?? "",
    target: params.get("target") ?? "",
    start: params.get("start") ?? "",
    end: params.get("end") ?? "",
  };
}

export async function ServerComponent({
  loaderData,
}: Route.ServerComponentProps) {
  const { view, page, name, id, role, actor, target, start, end } = loaderData;
  if (view === "history") {
    const data = await listAdminGrants({ page, actor, target, start, end });
    return (
      <UserManagementLayout view="history">
        <UserGrantHistory data={data} />
      </UserManagementLayout>
    );
  }

  const data = await listUsers({ page, name, id, role });
  return (
    <UserManagementLayout view="users">
      <ManageUsersPage data={data} />
    </UserManagementLayout>
  );
}
