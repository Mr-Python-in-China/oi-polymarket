"use client";

import { App, Drawer } from "antd";
import { useRef, useState } from "react";

import type { MutationResult } from "~/market/types";

import CreateMarketForm from "./CreateMarketForm";

export type Send = (apply: () => Promise<MutationResult>) => Promise<boolean>;

export default function CreateMarketDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const active = useRef(false);
  const send: Send = async (apply) => {
    if (active.current) return false;
    active.current = true;
    setSaving(true);
    try {
      const result = await apply();
      if (!result.committed) {
        message.error(result.error);
        return false;
      }
      message.success(result.message);
      onClose();
      return true;
    } catch (e) {
      message.error("未知错误");
      console.error(
        "Failed to apply server function in CreateMarketDrawer",
        e,
        apply,
      );
      return false;
    } finally {
      active.current = false;
      setSaving(false);
    }
  };
  return (
    <Drawer
      open={open}
      destroyOnHidden
      title="新建市场"
      size={640}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <CreateMarketForm busy={saving} send={send} />
    </Drawer>
  );
}
