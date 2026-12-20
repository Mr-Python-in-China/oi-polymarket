"use client";
import { useRef, useState } from "react";

import { Brand } from "~/market/art";
import { createMarket } from "~/market/server/management";
import type { CreateMarketInput } from "~/market/types";

import { CreateForm } from "./MarketForms";

export default function CreateMarketPage() {
  const [busy, waiting] = useState(false);
  const [error, fail] = useState("");
  const retry = useRef<{ body: string; key: string } | null>(null);
  async function submit(input: CreateMarketInput) {
    if (busy) return false;
    const body = JSON.stringify(input);
    const key =
      retry.current?.body === body ? retry.current.key : crypto.randomUUID();
    retry.current = { body, key };
    waiting(true);
    fail("");
    try {
      const response = await createMarket({ ...input, key });
      if (response.committed) {
        location.assign("/market/" + response.created);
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
        <CreateForm busy={busy} create={submit} />
        {error && (
          <p className="red" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
