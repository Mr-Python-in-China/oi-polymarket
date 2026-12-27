"use client";

import { App, Button, Drawer, Empty, Spin } from "antd";
import { useEffect, useRef, useState } from "react";

import type { MutationResult } from "~/market/types";

import EventEditor from "./EventEditor";
import { loadEvents } from "./server/queries";

export type EventData = Awaited<ReturnType<typeof loadEvents>>[number];
export type Send = (
  apply: () => Promise<MutationResult>,
  onRefresh?: (events: EventData[]) => void,
) => Promise<boolean>;

export default function EditMarketDrawer({
  open,
  marketId,
  onClose,
}: {
  open: boolean;
  marketId: string | null;
  onClose: () => void;
}) {
  const { message } = App.useApp();
  const [events, setEvents] = useState<EventData[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const active = useRef(false);
  async function loadDetails(background = false) {
    if (!marketId) return;
    const current = ++request.current;
    if (!background) setLoading(true);
    setFailed(false);
    try {
      const result = await loadEvents(marketId);
      if (request.current === current) {
        setEvents(result);
        return result;
      }
    } catch (e) {
      if (request.current === current) setFailed(true);
      console.error("Failed to load details in EditMarketDrawer", e);
    } finally {
      if (request.current === current) setLoading(false);
    }
  }
  useEffect(() => {
    if (open && marketId) {
      setEvents([]);
      void loadDetails();
    }
    return () => {
      request.current++;
    };
  }, [open, marketId]);
  const send: Send = async (apply, onRefresh) => {
    if (active.current || loading) return false;
    active.current = true;
    setSaving(true);
    try {
      const result = await apply();
      if (!result.committed) {
        message.error(result.error);
        return false;
      }
      message.success(result.message);
      const refreshed = await loadDetails(true);
      if (refreshed) onRefresh?.(refreshed);
      return true;
    } catch (e) {
      message.error("操作结果未确认，请刷新核对后重试。");
      console.error(
        "Failed to apply server function in EditMarketDrawer",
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
      title="编辑市场"
      size={640}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      {loading ? (
        <Spin />
      ) : failed && !events.length ? (
        <Empty description="加载市场详情失败">
          <Button onClick={() => void loadDetails()}>重试</Button>
        </Empty>
      ) : events.length ? (
        <>
          {failed && (
            <div role="alert">
              刷新市场详情失败。
              <Button onClick={() => void loadDetails(true)}>重试</Button>
            </div>
          )}
          <EventEditor events={events} busy={saving} send={send} />
        </>
      ) : (
        <Empty description="找不到市场" />
      )}
    </Drawer>
  );
}
