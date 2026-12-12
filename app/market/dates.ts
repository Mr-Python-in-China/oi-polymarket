const day = 86400000;
export const two = (n: number) => String(n).padStart(2, "0");
// Calendar day labels use UTC math to make the same Beijing date visible in every time zone.
export const beijingDate = (t: number) =>
  new Date(t + 8 * 3600000).toISOString().slice(0, 10);
export const moveDay = (key: string, count: number) =>
  new Date(Date.parse(key) + count * day).toISOString().slice(0, 10);
export function moveMonth(key: string, count: number) {
  const date = new Date(key);
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + count, 1);
  const last = new Date(next);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return new Date(
    next + (Math.min(date.getUTCDate(), last.getUTCDate()) - 1) * day,
  )
    .toISOString()
    .slice(0, 10);
}
export function monthDays(key: string) {
  const start = key.slice(0, 7) + "-01";
  const offset = (new Date(start).getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => moveDay(start, i - offset));
}
export function clockValue(dayKey: string, hour: string, minute: string) {
  if (
    !/^\d{1,2}$/.test(hour) ||
    !/^\d{1,2}$/.test(minute) ||
    +hour > 23 ||
    +minute > 59
  )
    return "";
  return dayKey + "T" + two(+hour) + ":" + two(+minute);
}
