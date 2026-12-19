import { timingSafeEqual } from "node:crypto";

import { redirect } from "react-router";

import oauthStateZ from "~/auth/oauthState";
import { verifyCodeforces } from "~/auth/server/codeforces";
import { getSession } from "~/auth/server/sessions";
import prisma from "~/db";

import type { Route } from "./+types/oauthCallback";

export const loader = async ({ url }: Route.LoaderArgs) => {
  const code = url.searchParams.get("code");
  if (!code) throw new Response("登录已取消", { status: 400 });
  const stateEncoded = url.searchParams.get("state");
  if (
    !stateEncoded ||
    stateEncoded.length > 8192 ||
    !/^[a-f0-9]+$/i.test(stateEncoded)
  )
    throw new Response("无效的登录请求", { status: 400 });
  const decoded = oauthStateZ.safeParse(
    Buffer.from(stateEncoded, "hex").toString("utf8"),
  );
  if (!decoded.success) throw new Response("无效的登录请求", { status: 400 });
  const state = decoded.data;
  const base = process.env.APP_ORIGIN ?? url.origin;
  if (state.origin !== base || new URL(state.to, base).origin !== base)
    throw new Response("授权地址无效", { status: 400 });
  const session = getSession();
  const sessionState = session.get("oauthNonce");
  const expectedState = Buffer.from(sessionState ?? "");
  const receivedState = Buffer.from(state.nonce);
  if (
    expectedState.length !== receivedState.length ||
    !timingSafeEqual(expectedState, receivedState)
  ) {
    throw new Response("登录已失效", { status: 400 });
  }
  session.unset("oauthNonce");

  const clientId = process.env.CODEFORCES_OAUTH_CLIENT_ID;
  const clientSecret = process.env.CODEFORCES_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret)
    throw new Error(
      "Internal error: CODEFORCES_OAUTH_CLIENT_ID or CODEFORCES_OAUTH_CLIENT_SECRET is not configured",
    );

  const tokenRequestBody = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientId,
    client_secret: clientSecret,
    code,
    redirect_uri: `${base}/oauth/callback`,
  });

  const res = await fetch("https://codeforces.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(15000),
    redirect: "error",
    body: tokenRequestBody.toString(),
  }).catch((err) => {
    // 脱敏
    console.error("Failed to fetch access token", err);
    throw new Error("Failed to fetch access token");
  });

  if (!res.ok) {
    console.error("Codeforces token endpoint returned an error", res.status);
    throw new Error("Failed to fetch access token");
  }

  const profile = await res
    .json()
    .then((body) => verifyCodeforces(body, clientId, clientSecret))
    .catch(() => {
      throw new Response("无法核验 Codeforces 身份，请重新登录", {
        status: 401,
      });
    });
  const codeforcesSub = profile.sub
    .split("")
    .map((digit) => parseInt(digit, 16).toString(2).padStart(4, "0"))
    .join("");

  const updatedUsers = await prisma.user.updateManyAndReturn({
    where: {
      codeforcesSub,
    },
    data: { username: profile.handle, avatar: profile.avatar },
  });

  if (updatedUsers.length === 0) {
    session.set("registerConfirmation", {
      codeforcesSub,
      codeforcesHandle: profile.handle,
      codeforcesRating: profile.rating ?? 0,
      codeforcesAvatar: profile.avatar,
      initialMoney: 2e7 + (profile.rating ?? 0) * 1e4,
    });
    return redirect(
      "/register-confirmation?to=" + encodeURIComponent(state.to),
      {
        status: 302,
      },
    );
  }

  if (updatedUsers.length > 1)
    throw new Error("Internal error: duplicate codeforcesSub found");

  session.set("user", { id: String(updatedUsers[0].id) });

  return redirect(state.to, { status: 302 });
};
