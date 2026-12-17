import type { Market } from "~/market/contracts/book";

import { Icon } from "./art";
import { timeText } from "./format";
import { status } from "./marketLinks";

export function Star({
  active,
  change,
}: {
  active: boolean;
  change: () => void;
}) {
  return (
    <button
      aria-pressed={active}
      onClick={change}
      className={"icon star " + (active ? "saved" : "")}
      aria-label={active ? "移出收藏" : "收藏市场"}
      data-tip={active ? "移出收藏" : "收藏市场"}
    >
      <Icon name="bookmark" size={17} solid={active} />
    </button>
  );
}
export function DateLine({ m, now }: { m: Market; now: number }) {
  const d = timeText(m.deadline);
  return (
    <span className="inline" data-tip={d + " 北京时间"}>
      <Icon name="clock" size={14} />
      {status(m, now) === "进行中"
        ? Number(d.slice(5, 7)) + "月" + Number(d.slice(8, 10)) + "日截止"
        : status(m, now)}
    </span>
  );
}
