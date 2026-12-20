import {
  type RouteConfig,
  route,
  prefix,
  layout,
} from "@react-router/dev/routes";

export default [
  route("/logout", "routes/logout.tsx"),
  route("/login", "routes/login.tsx"),
  route("/oauth/callback", "routes/oauthCallback.tsx"),
  route("/register-confirmation", "routes/registerConfirmation.tsx"),
  route("/", "routes/index.tsx"),
  route("/market/:marketId", "routes/market.tsx"),
  ...prefix("/admin", [
    layout("routes/admin/layout.tsx", [
      route("/users", "routes/admin/users.tsx"),
      route("/markets", "routes/admin/markets.tsx"),
      route("/market/:marketId/manage", "routes/admin/market/manage.tsx"),
      route("/market/create", "routes/admin/market/create.tsx"),
    ]),
  ]),
] satisfies RouteConfig;
