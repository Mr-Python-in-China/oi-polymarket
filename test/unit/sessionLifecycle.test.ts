import { randomUUID } from "node:crypto";

import { RouterContextProvider } from "react-router";
import { beforeAll, afterAll, expect, test, vi } from "vitest";

import type { getSession as readSession } from "../../app/auth/server/sessions";
const mock = vi.hoisted(() => ({
  findUnique: vi.fn<(input: unknown) => Promise<unknown>>(),
  create: vi.fn<(input: unknown) => Promise<unknown>>(),
  update: vi.fn<(input: unknown) => Promise<unknown>>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("~/db", () => ({ default: { session: mock } }));
const context = new RouterContextProvider();
vi.mock("~/context", () => ({ getContext: () => context }));
beforeAll(() => {
  vi.stubEnv("SESSION_SECRET", randomUUID());
});
afterAll(() => {
  vi.unstubAllEnvs();
});

async function visit(
  cookie: string,
  change?: (session: ReturnType<typeof readSession>) => void,
) {
  const { sessionMiddleware, getSession } =
    await import("../../app/auth/server/sessions");
  const response = await sessionMiddleware(
    {
      request: new Request("http://localhost/", { headers: { cookie } }),
      context,
      params: {},
      url: new URL("http://localhost/"),
      pattern: "/",
    } as Parameters<typeof sessionMiddleware>[0],
    async () => {
      change?.(getSession());
      return new Response();
    },
  );
  return response instanceof Response
    ? response.headers.get("Set-Cookie")?.split(";")[0]
    : "";
}

test("missing and expired rows allow anonymous browsing and start a fresh login", async () => {
  mock.create.mockResolvedValueOnce({ id: "old-row" });
  const cookie = await visit("", (session) =>
    session.set("oauthNonce", "test"),
  );
  expect(cookie).toBeTruthy();
  mock.findUnique.mockResolvedValueOnce(null);
  await visit(cookie!, (session) =>
    expect(session.get("user")).toBeUndefined(),
  );
  expect(mock.update).not.toHaveBeenCalled();
  expect(mock.create).toHaveBeenCalledTimes(1);
  mock.findUnique.mockResolvedValueOnce({
    data: { user: { id: "1" } },
    expires: new Date(0),
  });
  mock.create.mockResolvedValueOnce({ id: "fresh-row" });
  const next = await visit(cookie!, (session) => {
    expect(session.get("user")).toBeUndefined();
    session.set("oauthNonce", "again");
  });
  expect(next).toBeTruthy();
  expect(next).not.toEqual(cookie);
  expect(mock.create).toHaveBeenCalledTimes(2);
  expect(mock.update).not.toHaveBeenCalled();
});
test("a live session is kept and clearing the final user key persists logout", async () => {
  mock.create.mockResolvedValueOnce({ id: "current-row" });
  const cookie = await visit("", (session) => session.set("user", { id: "2" }));
  mock.findUnique.mockResolvedValue({
    data: { user: { id: "2" } },
    expires: new Date(Date.now() + 60000),
  });
  await visit(cookie!, (session) =>
    expect(session.get("user")).toEqual({ id: "2" }),
  );
  await visit(cookie!, (session) => session.unset("user"));
  expect(mock.create).toHaveBeenCalledTimes(1);
  expect(mock.update).toHaveBeenCalledTimes(2);
  expect(mock.update).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: { id: "current-row" },
      data: expect.objectContaining({ data: {} }),
    }),
  );
});
