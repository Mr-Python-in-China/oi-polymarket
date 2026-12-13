import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEventHandler,
} from "react";
import { createPortal } from "react-dom";

import { Icon } from "./art";
import { ScrollArea } from "./Surface";

type Entry = { key: string; text: string; hint?: string };
type PickProps = {
  label: string;
  name?: string;
  options: readonly Entry[];
  value?: string;
  change?: (value: string) => void;
  compact?: boolean;
};
export const choicesFor = (names: readonly string[]) =>
  names.map((text) => ({ key: text, text }));

export function Pick({
  label,
  name,
  options,
  value,
  change,
  compact,
}: PickProps) {
  const [local, setLocal] = useState(options[0].key);
  const active = value ?? local;
  const index = Math.max(
    0,
    options.findIndex((o) => o.key === active),
  );
  const [point, highlight] = useState<number | null>(null);
  const open = point !== null;
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const typed = useRef({ word: "", at: 0 });
  const select = (i: number) => {
    const next = options[i].key;
    if (next !== active) {
      setLocal(next);
      change?.(next);
    }
    highlight(null);
    trigger.current?.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!,
      panel = pop.current!;
    function place() {
      const r = button.getBoundingClientRect();
      const width = Math.min(
        Math.max(r.width, compact ? 178 : 196),
        innerWidth - 24,
      );
      const lower = innerHeight - r.bottom - 18,
        upper = r.top - 18;
      const above =
        lower < Math.min(316, panel.scrollHeight + 12) && upper > lower;
      panel.style.width = width + "px";
      panel.style.left =
        Math.min(
          innerWidth - width - 12,
          Math.max(12, compact ? r.right - width : r.left),
        ) + "px";
      panel.style.top = above ? "auto" : r.bottom + 6 + "px";
      panel.style.bottom = above ? innerHeight - r.top + 6 + "px" : "auto";
      panel.style.setProperty(
        "--space",
        Math.max(64, Math.min(324, (above ? upper : lower) - 10)) + "px",
      );
      panel.dataset.side = above ? "above" : "below";
    }
    function outside(e: Event) {
      if (!host.current?.contains(e.target as Node)) highlight(null);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      highlight(null);
      button.focus({ preventScroll: true });
    }
    function moved(e: Event) {
      if (!(e.target instanceof Node && panel.contains(e.target)))
        highlight(null);
    }
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", moved, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", moved, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, compact]);
  useLayoutEffect(() => {
    if (point === null) return;
    const item = document.getElementById(id + "-" + point);
    const container = item?.closest<HTMLElement>(".scrollBody");
    if (!item || !container) return;
    const rect = item.getBoundingClientRect(),
      box = container.getBoundingClientRect();
    if (rect.bottom > box.bottom)
      container.scrollTop += rect.bottom - box.bottom;
    if (rect.top < box.top) container.scrollTop -= box.top - rect.top;
  }, [id, point]);
  return (
    <div className={"pickControl" + (compact ? " sortPick" : "")} ref={host}>
      {name && <input type="hidden" name={name} value={active} />}
      <button
        type="button"
        role="combobox"
        className="pickTrigger"
        ref={trigger}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="listbox"
        aria-activedescendant={point === null ? undefined : id + "-" + point}
        onClick={() => highlight(open ? null : index)}
        onKeyDown={(e) => {
          const key = e.key;
          if (key === "Tab") {
            highlight(null);
            return;
          }
          if (e.altKey || e.metaKey || e.ctrlKey) return;
          if (key === "Enter" || key === " ") {
            e.preventDefault();
            if (point === null) highlight(index);
            else select(point);
            return;
          }
          if (
            key === "ArrowDown" ||
            key === "ArrowUp" ||
            key === "Home" ||
            key === "End"
          ) {
            e.preventDefault();
            const n = options.length;
            highlight(
              key === "Home"
                ? 0
                : key === "End"
                  ? n - 1
                  : point === null
                    ? index
                    : (point + (key === "ArrowDown" ? 1 : -1) + n) % n,
            );
            return;
          }
          if (key.length === 1) {
            const now = Date.now(),
              q =
                (now - typed.current.at > 600 ? "" : typed.current.word) +
                key.toLowerCase();
            typed.current = { word: q, at: now };
            const i = options.findIndex((o) =>
              o.text.toLowerCase().startsWith(q),
            );
            if (i >= 0) {
              e.preventDefault();
              highlight(i);
            }
          }
        }}
      >
        {compact && <Icon name="sort" size={17} />}
        <span>{options[index].text}</span>
        <Icon name="down" size={16} />
      </button>
      {open && (
        <div ref={pop} className="pickPop">
          <ScrollArea>
            <div id={id} role="listbox" aria-label={label}>
              {options.map((o, i) => (
                <div
                  key={o.key}
                  id={id + "-" + i}
                  className="pickOption"
                  role="option"
                  aria-selected={i === index}
                  data-point={i === point}
                  onPointerMove={(e) => {
                    if (e.pointerType === "mouse" && point !== i) highlight(i);
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => select(i)}
                >
                  <div>
                    <span>{o.text}</span>
                    {o.hint && <small>{o.hint}</small>}
                  </div>
                  {i === index && <Icon name="check" size={17} />}
                </div>
              ))}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  );
}
type FormProps = {
  children: ReactNode;
  className?: string;
  onSubmit: SubmitEventHandler<HTMLFormElement>;
};
const fieldNames: Record<string, string> = {
  title: "市场标题",
  description: "结算规则",
  unit: "单位",
  min: "下限",
  max: "上限",
  quantity: "套数",
};
function issueFor(el: HTMLInputElement | HTMLTextAreaElement) {
  const v = el.validity;
  const label = el.getAttribute("aria-label") || fieldNames[el.name] || "该项";
  if (v.badInput) return label + "需要填写有效数字。";
  if (el.required && !el.value.trim()) return "请填写" + label + "。";
  if (el instanceof HTMLInputElement) {
    if (v.rangeOverflow || v.rangeUnderflow)
      return label + "应在 " + el.min + " 至 " + el.max + " 之间。";
    if (v.stepMismatch)
      return (
        label +
        (el.step === "0.00001"
          ? "最多保留五位小数。"
          : el.step === "0.01"
            ? "最多保留两位小数。"
            : "需要填写整数。")
      );
  }
  return v.valid ? "" : "请检查" + label + "。";
}
// Browser validation still provides the constraints. All messages are rendered in the form.
export function MarketForm({ children, onSubmit, className }: FormProps) {
  const [error, setError] = useState<{ text: string; host: Element } | null>(
    null,
  );
  const warning = useId();
  const last = useRef<HTMLElement | null>(null);
  const reset = () => {
    last.current?.removeAttribute("aria-invalid");
    last.current?.removeAttribute("aria-errormessage");
    last.current = null;
    setError(null);
  };
  return (
    <form
      autoComplete="off"
      noValidate
      className={className}
      onInput={reset}
      onClick={(e) => {
        if (
          last.current &&
          e.target instanceof Element &&
          (last.current.contains(e.target) ||
            e.target.closest("button[data-date],.oiStep button,[role=option]"))
        )
          reset();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        reset();
        const form = e.currentTarget;
        const fields = form.querySelectorAll<
          HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement
        >('input:not([type="hidden"]),textarea,button[data-date]');
        const data = new FormData(form);
        for (const el of fields) {
          if (el.disabled) continue;
          let msg = "";
          if (el instanceof HTMLButtonElement) {
            const date = el.dataset.date!;
            const raw = String(data.get(date) ?? "");
            if (!raw && date === "deadline") msg = "请选择截止时间。";
            if (raw && Date.parse(raw + ":00+08:00") <= Date.now())
              msg =
                (date === "examAt" ? "开考" : "截止") + "时间须晚于当前时间。";
            if (
              raw &&
              date === "examAt" &&
              data.get("deadline") &&
              raw > String(data.get("deadline"))
            )
              msg = "开考时间不能晚于截止时间。";
          } else msg = issueFor(el);
          if (!msg) continue;
          last.current = el;
          setError({
            text: msg,
            host:
              el.closest(".schedule") ??
              el.closest(".controlField,.field,label,.row") ??
              form,
          });
          el.setAttribute("aria-invalid", "true");
          el.setAttribute("aria-errormessage", warning);
          el.focus({ preventScroll: true });
          el.scrollIntoView({ block: "center", behavior: "instant" });
          return;
        }
        onSubmit(e);
      }}
    >
      {error &&
        createPortal(
          <div className="formWarning" id={warning} role="alert">
            <Icon name="info" size={16} />
            {error.text}
          </div>,
          error.host,
        )}
      {children}
    </form>
  );
}

export function Stepper({
  label,
  min,
  max,
  value,
  update,
  name,
  initial = 1,
}: {
  label: string;
  min: number;
  max: number;
  value?: string;
  update?: (n: string) => void;
  name?: string;
  initial?: number;
}) {
  const [local, set] = useState(String(initial));
  const raw = value ?? local;
  const change = update ?? set;
  const number = Number(raw);
  function step(delta: number) {
    const base = raw && Number.isFinite(number) ? Math.round(number) : initial;
    change(String(Math.min(max, Math.max(min, base + delta))));
  }
  return (
    <div className="oiStep">
      <button
        type="button"
        aria-label={"减少" + label}
        disabled={!!raw && number <= min}
        onClick={() => step(-1)}
      >
        <Icon name="minus" size={16} />
      </button>
      <input
        name={name}
        aria-label={label}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        required
        value={raw}
        onChange={(e) => change(e.currentTarget.value)}
      />
      <button
        type="button"
        aria-label={"增加" + label}
        disabled={!!raw && number >= max}
        onClick={() => step(1)}
      >
        <Icon name="plus" size={16} />
      </button>
    </div>
  );
}

export function RulesInput() {
  return (
    <textarea
      name="description"
      maxLength={2000}
      required
      placeholder="说明结果来源和判定方法"
      rows={2}
      onInput={(e) => {
        const el = e.currentTarget;
        el.style.height = "auto";
        el.style.height = el.scrollHeight + 2 + "px";
      }}
    />
  );
}
