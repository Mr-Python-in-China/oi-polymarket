import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  ScrollRestoration,
} from "react-router";

import type { Route } from "./+types/root";
import { getUser } from "./auth/server/getUser";
import { sessionMiddleware } from "./auth/server/sessions";
import { UserContextProvider } from "./auth/ui/userContext";
import { contextStorageMiddleware } from "./context";
import { PageChrome } from "./market/Surface";
import { DesignProvider, SiteLayout } from "./shared/ui/DesignProvider";

import controls from "./market/controls.css?url";
import stylesheet from "./market/theme.css?url";

export const middleware: Route.MiddlewareFunction[] = [
  contextStorageMiddleware,
  sessionMiddleware,
];

export const links: Route.LinksFunction = () => [
  { rel: "stylesheet", href: stylesheet },
  { rel: "stylesheet", href: controls },
];

export const Layout = ({ children }: { children: React.ReactNode }) => {
  return (
    <html lang="zh-CN">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>OI Market · 竞赛预测</title>
        <Meta />
        <Links />
      </head>
      <body>
        <DesignProvider>
          <SiteLayout>{children}</SiteLayout>
          <PageChrome />
        </DesignProvider>
        <ScrollRestoration />
      </body>
    </html>
  );
};

export const ServerComponent = async () => {
  const user = await getUser();
  return (
    <UserContextProvider
      value={
        user
          ? {
              status: "authenticated",
              id: user.id,
              name: user.username,
              role: user.role,
            }
          : { status: "unauthenticated" }
      }
    >
      <Outlet />
    </UserContextProvider>
  );
};

export const ErrorBoundary = ({ error }: Route.ErrorBoundaryProps) => {
  let message = "暂时无法加载";
  let details = "请刷新后重试。";
  let stack: string | undefined;

  if (isRouteErrorResponse(error)) {
    message = String(error.status);
    details =
      error.status === 404
        ? "没有找到这个页面"
        : error.status === 401
          ? "请先登录并确认你有相应权限。"
          : error.status === 403
            ? "当前账号没有操作权限。"
            : error.status === 400
              ? "请求无效或已过期，请重新操作。"
              : error.statusText || details;
  } else if (import.meta.env.DEV && error && error instanceof Error) {
    details = error.message;
    stack = error.stack;
  }

  return (
    <main className="authbox">
      <a href="/">返回市场</a>
      <h1>{message}</h1>
      <p>{details}</p>
      {stack && (
        <pre>
          <code>{stack}</code>
        </pre>
      )}
    </main>
  );
};
