import { getUser } from "~/auth/server/getUser";

export async function requireAdmin() {
  const user = await getUser();
  if (!user || user.role !== "ADMIN")
    throw new Response("Unauthorized", { status: user ? 403 : 401 });
  return user.id;
}
