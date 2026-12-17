import { useRef, useState } from "react";

import {
  beijingDate,
  clockValue,
  monthDays,
  moveDay,
  moveMonth,
  two,
} from "~/market/dates";

import { Icon } from "./art";
import { Sheet } from "./Surface";

function Part({
  value,
  set,
  label,
  base,
}: {
  value: string;
  set: (s: string) => void;
  label: string;
  base: number;
}) {
  const n = Number(value);
  const adjust = (offset: number) =>
    set(two(((n || 0) + offset + base) % base));
  return (
    <div className="clockPart">
      <input
        type="text"
        aria-label={label}
        inputMode="numeric"
        maxLength={2}
        autoComplete="off"
        value={value}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => set(e.target.value.replace(/\D/g, ""))}
        onBlur={() => {
          if (value && n < base) set(two(n));
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            adjust(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
      />
      <div>
        {[1, -1].map((n) => (
          <button
            key={n}
            type="button"
            aria-label={(n > 0 ? "增加" : "减少") + label}
            onClick={() => adjust(n)}
          >
            <Icon name="down" size={13} />
          </button>
        ))}
      </div>
    </div>
  );
}

type FieldName = "deadline" | "examAt";
function Calendar({
  initial,
  label,
  confirm,
  close,
  optional,
}: {
  initial: string;
  label: string;
  confirm: (v: string) => void;
  close: () => void;
  optional: boolean;
}) {
  const today = beijingDate(Date.now());
  const [chosen, setChosen] = useState(
    initial.slice(0, 10) || moveDay(today, 1),
  );
  const [view, show] = useState(chosen);
  const [hour, hours] = useState(
    initial.slice(11, 13) || (optional ? "08" : "18"),
  );
  const [minute, minutes] = useState(
    initial.slice(14, 16) || (optional ? "30" : "00"),
  );
  const days = monthDays(view);
  const first = days.find(
    (d) => d >= today && d.slice(0, 7) === view.slice(0, 7),
  );
  const pivot = chosen.slice(0, 7) === view.slice(0, 7) ? chosen : first;
  const grid = useRef<HTMLDivElement>(null);
  const value = clockValue(chosen, hour, minute);
  const problem = !value
    ? "请输入 00:00 至 23:59 之间的时间"
    : Date.parse(value + ":00+08:00") <= Date.now()
      ? "请选择晚于当前的时间"
      : "";
  function pick(key: string, focus = false) {
    if (key < today) return;
    setChosen(key);
    show(key);
    if (focus)
      requestAnimationFrame(() =>
        grid.current
          ?.querySelector<HTMLButtonElement>('[data-day="' + key + '"]')
          ?.focus({ preventScroll: true }),
      );
  }
  function accept() {
    if (!problem) confirm(value);
  }
  return (
    <Sheet title={label} close={close} compact>
      <div
        className="calendar"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target instanceof HTMLInputElement) {
            e.preventDefault();
            accept();
          }
        }}
      >
        <div className="calNav">
          <strong aria-live="polite">
            {view.slice(0, 4)} 年 {Number(view.slice(5, 7))} 月
          </strong>
          <button
            type="button"
            className="todayBtn"
            onClick={() => pick(today)}
          >
            今天
          </button>
          <button
            type="button"
            className="prevMonth"
            aria-label="上个月"
            disabled={view.slice(0, 7) <= today.slice(0, 7)}
            onClick={() => show(moveMonth(view, -1))}
          >
            <Icon name="down" size={16} />
          </button>
          <button
            type="button"
            className="nextMonth"
            aria-label="下个月"
            disabled={view.startsWith("9999-12")}
            onClick={() => show(moveMonth(view, 1))}
          >
            <Icon name="down" size={16} />
          </button>
        </div>
        <div ref={grid} className="days" role="group" aria-label="选择日期">
          {Array.from("一二三四五六日").map((s) => (
            <span key={s}>{s}</span>
          ))}
          {days.map((d) => (
            <button
              type="button"
              key={d}
              data-day={d}
              aria-label={d}
              data-muted={d.slice(0, 7) !== view.slice(0, 7)}
              disabled={d < today}
              tabIndex={d === pivot ? 0 : -1}
              aria-pressed={d === chosen}
              aria-current={d === today ? "date" : undefined}
              onClick={() => pick(d)}
              onKeyDown={(e) => {
                const offset = (
                  {
                    ArrowLeft: -1,
                    ArrowRight: 1,
                    ArrowUp: -7,
                    ArrowDown: 7,
                  } as Record<string, number>
                )[e.key];
                if (offset) {
                  e.preventDefault();
                  pick(moveDay(d, offset), true);
                }
                if (e.key === "PageUp" || e.key === "PageDown") {
                  e.preventDefault();
                  pick(moveMonth(d, e.key === "PageUp" ? -1 : 1), true);
                }
              }}
            >
              {Number(d.slice(-2))}
            </button>
          ))}
        </div>
        <div className="clockRow">
          <span>
            <Icon name="clock" size={16} />
            北京时间
          </span>
          <Part label="小时" value={hour} set={hours} base={24} />
          <b>:</b>
          <Part label="分钟" value={minute} set={minutes} base={60} />
        </div>
        <div className="calResult" role="status">
          {problem || value.replace("T", "  ")}
        </div>
        <div className="calFoot">
          {optional && initial && (
            <button
              className="clearDate"
              type="button"
              onClick={() => confirm("")}
            >
              清空
            </button>
          )}
          <button type="button" className="soft" onClick={close}>
            取消
          </button>
          <button
            type="button"
            className="primary"
            disabled={!!problem}
            onClick={accept}
          >
            确定
          </button>
        </div>
      </div>
    </Sheet>
  );
}
export function DateField({ name }: { name: FieldName }) {
  const [value, set] = useState("");
  const [open, display] = useState(false);
  const optional = name === "examAt";
  const label = optional ? "开考时间" : "截止时间";
  return (
    <div className="controlField">
      <div className="controlLabel">
        {label}
        {optional && <span>选填</span>}
      </div>
      <input type="hidden" name={name} value={value} />
      <button
        type="button"
        data-date={name}
        className={"dateTrigger" + (!value ? " emptyDate" : "")}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          label + "（北京时间）" + (value ? " " + value.replace("T", " ") : "")
        }
        onClick={() => display(true)}
      >
        <Icon name="calendar" />
        <span>{value ? value.replace("T", " ") : "选择日期和时间"}</span>
      </button>
      {open && (
        <Calendar
          initial={value}
          label={label}
          optional={optional}
          close={() => display(false)}
          confirm={(v) => {
            set(v);
            display(false);
          }}
        />
      )}
    </div>
  );
}
