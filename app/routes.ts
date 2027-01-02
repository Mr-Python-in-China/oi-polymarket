import {
  type RouteConfig,
  route,
  prefix,
  layout,
} from "@react-router/dev/routes";

export default [
  route("/logout", "routes/logout.tsx"),
  route("/oauth/callback", "routes/oauthCallback.tsx"),
  layout("routes/publicLayout.tsx", [
    route("/login", "routes/login.tsx"),
    route("/register-confirmation", "routes/registerConfirmation.tsx"),
    route("/", "routes/index.tsx"),
    route("/profile", "routes/profile.tsx"),
    route("/leaderboard", "routes/leaderboard.tsx"),
    route("/market/:marketId", "routes/market.tsx"),
  ]),
  ...prefix("/admin", [
    layout("routes/admin/layout.tsx", [
      route("/users", "routes/admin/users.tsx"),
      route("/markets", "routes/admin/markets.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
