"use client";

import type { FC } from "react";
import { clientOnly$ } from "vite-env-only/macros";

import oauthStateZ from "~/utils/oauthState";

const LoginPage: FC<{
  clientId: string;
  oauthNonce: string;
  redirectTo: string;
}> = ({ clientId, oauthNonce, redirectTo }) => {
  const onClickLogin = clientOnly$(
    () =>
      (window.location.href =
        "https://codeforces.com/oauth/authorize?" +
        new URLSearchParams({
          response_type: "code",
          client_id: clientId,
          redirect_uri: `${window.location.origin}/oauth/callback`,
          scope: "openid",
          state: Array.from(
            new TextEncoder().encode(
              oauthStateZ.encode({
                nonce: oauthNonce,
                to: redirectTo,
                origin: window.location.origin,
              }),
            ),
            (byte) => byte.toString(16).padStart(2, "0"),
          ).join(""),
        }).toString()),
  );

  return (
    <div className="authbox">
      <h1>登录</h1>
      <button className="authAction" type="button" onClick={onClickLogin}>
        使用 Codeforces 登录
      </button>
    </div>
  );
};

export default LoginPage;
