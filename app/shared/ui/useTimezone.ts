import dayjs, { type Dayjs } from "dayjs";
import { useSyncExternalStore } from "react";

const subscribe = () => () => {};
const getSnapshot = () => true;
const getServerSnapshot = () => false;

export function useTimezone() {
  const local = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return (...values: (Dayjs | null | undefined)[]) => {
    if (!local) return "UTC+00:00";
    const offsets = values.filter((value): value is Dayjs => value != null);
    return [
      ...new Set(
        (offsets.length ? offsets : [dayjs()]).map(
          (value) => `UTC${value.format("Z")}`,
        ),
      ),
    ].join(" / ");
  };
}
