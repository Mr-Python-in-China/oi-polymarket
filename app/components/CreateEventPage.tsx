"use client";
import { useRef, useState } from "react";

import { marketAction } from "~/functions/market";
import { CreateForm } from "~/market/components/management/CreateForm";
import { Brand } from "~/market/components/shared/art";
import type { Action } from "~/market/contracts/market";

export default function CreateEventPage() {
  const [busy, waiting] = useState(false);
  const [error, fail] = useState("");
  const retry = useRef<{ body: string; key: string } | null>(null);
  async function submit(action: Action) {
    if (busy || action.kind !== "create") return false;
    const body = JSON.stringify(action);
    const key =
      retry.current?.body === body ? retry.current.key : crypto.randomUUID();
    retry.current = { body, key };
    waiting(true);
    fail("");
    try {
      const response = await marketAction({ ...action, key });
      if (response.created) {
        location.assign("/event/" + response.created);
        return true;
      }
      fail(response.error ?? "创建未成功，请核对信息。");
    } catch {
      fail("连接中断，请重试。");
    }
    waiting(false);
    return false;
  }
  return (
    <main className="oi adminPage">
      <Brand />
      <section className="panel box">
        <h1>创建市场</h1>
        <CreateForm busy={busy} send={submit} />
        {error && (
          <p className="red" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
