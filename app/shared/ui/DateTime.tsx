"use client";

import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import { useSyncExternalStore } from "react";

dayjs.extend(utc);

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

export function DateTime({ value }: { value: number | Date }) {
  const local = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const date = local ? dayjs(value) : dayjs.utc(value);

  return (
    <time dateTime={date.toISOString()}>
      {date.format("YYYY/MM/DD HH:mm")} <sup>{date.format("Z")}</sup>
    </time>
  );
}
