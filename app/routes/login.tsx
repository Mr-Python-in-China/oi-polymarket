import type { FC } from "react";
import { redirect } from "react-router";

import { getUser } from "~/auth/server/getUser";
import { getSession } from "~/auth/server/sessions";
import LoginPage from "~/auth/ui/LoginPage";

import type { Route } from "./+types/login";

export const loader = async ({ url }: Route.LoaderArgs) => {
  const target = url.searchParams.get("redirectTo") ?? "/";
  const redirectTo =
    target.startsWith("/") &&
    !target.startsWith("//") &&
    !target.includes("\\") &&
    new URL(target, url).origin === url.origin
      ? target
      : "/";
  const user = await getUser();
  if (user) throw redirect(redirectTo, { status: 302 });
  const oauthNonce = crypto.randomUUID();
  getSession().set("oauthNonce", oauthNonce);
  return { redirectTo, oauthNonce };
};

export const ServerComponent: FC<Route.ServerComponentProps> = ({
  loaderData: { oauthNonce, redirectTo },
}) => {
  const clientId = process.env.CODEFORCES_OAUTH_CLIENT_ID;
  if (!clientId || !process.env.CODEFORCES_OAUTH_CLIENT_SECRET) {
    return (
      <div className="authbox">
        <h1>登录暂未开放</h1>
        <p>管理员尚未配置 Codeforces 授权。你仍可查看市场和成交行情。</p>
        <a href="/">返回市场</a>
      </div>
    );
  }

  return (
    <LoginPage
      clientId={clientId}
      oauthNonce={oauthNonce}
      redirectTo={redirectTo}
    />
  );
};
