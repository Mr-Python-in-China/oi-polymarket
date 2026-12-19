import { redirect } from "react-router";

import { getSession } from "~/auth/server/sessions";

import type { Route } from "./+types/logout";
export async function action({ request }: Route.ActionArgs) {
  if (
    request.method !== "POST" ||
    request.headers.get("origin") !==
      (process.env.APP_ORIGIN ?? new URL(request.url).origin)
  )
    throw new Response("Forbidden", { status: 403 });
  const session = getSession();
  session.unset("user");
  session.unset("registerConfirmation");
  session.unset("oauthNonce");
  return redirect("/");
}
