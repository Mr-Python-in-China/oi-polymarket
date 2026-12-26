import { Outlet } from "react-router";

import AdminLayout from "~/admin/layout";
import { getUser } from "~/auth/server/getUser";

export const loader = async () => {
  const user = await getUser();
  if (user?.role !== "ADMIN")
    throw new Response("Unauthorized", { status: 401 });
};

export const ServerComponent = () => (
  <AdminLayout>
    <Outlet />
  </AdminLayout>
);
