"use client";
import { Button } from "antd";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type ReactNode,
} from "react";

import { Icon } from "./art";

// Leave wheel, touch, focus and page-key scrolling to the scroll container.
// The track only paints the current position and handles pointer dragging.
function Rail({ target }: { target?: RefObject<HTMLDivElement | null> }) {
  const rail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = rail.current!;
    const thumb = bar.firstElementChild as HTMLElement;
    const el = target?.current ?? document.documentElement;
    const content = target ? el.firstElementChild : document.body;
    const scroller = target ? el : window;
    let frame = 0,
      travel = 0,
      range = 0,
      drag: number | null = null;
    const paint = () => {
      frame = 0;
      const y = range
        ? Math.min(travel, Math.max(0, (el.scrollTop * travel) / range))
        : 0;
      thumb.style.transform = "translate3d(0," + y + "px,0)";
    };
    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    const measure = () => {
      const height = bar.clientHeight;
      range = Math.max(0, el.scrollHeight - el.clientHeight);
      const size = Math.min(
        height,
        Math.max(
          30,
          Math.round((height * el.clientHeight) / Math.max(1, el.scrollHeight)),
        ),
      );
      travel = height - size;
      thumb.style.height = size + "px";
      bar.dataset.visible = String(range > 1 && travel > 0);
      scroll();
    };
    const move = (e: PointerEvent) => {
      if (drag == null || !travel) return;
      const offset = e.clientY - bar.getBoundingClientRect().top - drag;
      el.scrollTop = range * Math.min(1, Math.max(0, offset / travel));
    };
    const press = (e: PointerEvent) => {
      if (e.button !== 0 || drag != null) return;
      e.preventDefault();
      bar.setPointerCapture(e.pointerId);
      const r = thumb.getBoundingClientRect();
      drag =
        e.clientY >= r.top && e.clientY <= r.bottom
          ? e.clientY - r.top
          : r.height / 2;
      bar.dataset.held = "true";
      move(e);
    };
    const end = () => {
      drag = null;
      delete bar.dataset.held;
    };
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || !target) return;
      e.preventDefault();
      el.scrollTop +=
        e.deltaY *
        (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? el.clientHeight : 1);
    };
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    resize.observe(bar);
    if (content) resize.observe(content);
    bar.addEventListener("pointerdown", press);
    bar.addEventListener("pointermove", move);
    bar.addEventListener("lostpointercapture", end);
    if (target) bar.addEventListener("wheel", wheel, { passive: false });
    scroller.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", measure);
    measure();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", measure);
      bar.removeEventListener("pointerdown", press);
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("lostpointercapture", end);
      bar.removeEventListener("wheel", wheel);
    };
  }, [target]);
  return (
    <div
      className={"oiRail" + (target ? "" : " pageRail")}
      ref={rail}
      aria-hidden="true"
    >
      <span />
    </div>
  );
}
export function ScrollArea({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div className={"scrollFrame " + className}>
      <div className="scrollBody" ref={ref}>
        <div>{children}</div>
      </div>
      <Rail target={ref} />
    </div>
  );
}

export function PageChrome() {
  const [tip, setTip] = useState<{
    label: string;
    top: number;
    left: number;
    below: boolean;
  } | null>(null);
  useEffect(() => {
    let timer = 0,
      anchor: HTMLElement | null = null;
    const clear = () => {
      clearTimeout(timer);
      anchor = null;
      setTip(null);
    };
    const enter = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerType !== "mouse") return;
      const element =
        e.target instanceof Element
          ? e.target.closest<HTMLElement>("[data-tip]")
          : null;
      if (!element || element === anchor) return;
      clear();
      anchor = element;
      timer = window.setTimeout(
        () => {
          if (!element.isConnected) return;
          const r = element.getBoundingClientRect(),
            gap = Math.min(146, innerWidth / 2);
          const below = r.top < 90;
          setTip({
            label: element.dataset.tip!,
            top: below ? r.bottom + 8 : r.top - 8,
            left: Math.max(
              gap,
              Math.min(innerWidth - gap, r.left + r.width / 2),
            ),
            below,
          });
        },
        e.type === "focusin" ? 0 : 380,
      );
    };
    const leave = (e: MouseEvent | FocusEvent) => {
      if (anchor && !anchor.contains(e.relatedTarget as Node | null)) clear();
    };
    const hide = () => {
      if (anchor) clear();
    };
    document.addEventListener("pointerover", enter);
    document.addEventListener("pointerout", leave);
    document.addEventListener("focusin", enter);
    document.addEventListener("focusout", leave);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", hide);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", enter);
      document.removeEventListener("pointerout", leave);
      document.removeEventListener("focusin", enter);
      document.removeEventListener("focusout", leave);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("keydown", hide);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);
  return (
    <>
      <Rail />
      {tip && (
        <div
          className="oiHint"
          role="tooltip"
          style={{
            top: tip.top,
            left: tip.left,
            transform: tip.below ? "translateX(-50%)" : "translate(-50%,-100%)",
          }}
        >
          {tip.label}
        </div>
      )}
    </>
  );
}

export function Sheet({
  title,
  close,
  children,
  compact = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      className={compact ? "oiSheet dateSheet" : "oiSheet"}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="sheetShell">
        <div className="sheetHead">
          <h2>{title}</h2>
          <button
            type="button"
            aria-label="关闭"
            className="icon"
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </div>
        <ScrollArea className="sheetScroll">
          <div className="dialogbox">{children}</div>
        </ScrollArea>
      </div>
    </dialog>
  );
}
export function CategoryNav({
  children,
  home = false,
}: {
  children: ReactNode;
  home?: boolean;
}) {
  const ScrollButton = home ? Button : "button";
  const ref = useRef<HTMLElement>(null);
  const [edges, set] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const sync = () =>
      set(
        (el.scrollLeft > 2 ? 1 : 0) +
          (el.scrollWidth - el.clientWidth - el.scrollLeft > 2 ? 2 : 0),
      );
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    el.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", sync);
    };
  }, []);
  const move = (by: number) => {
    const el = ref.current!;
    el.scrollBy({
      left: by * el.clientWidth * 0.65,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <div className="wrap categoryShell">
      <nav ref={ref} className="nav">
        {children}
      </nav>
      {edges & 1 ? (
        <ScrollButton
          className="moveNav startNav"
          aria-label="向左查看更多市场"
          onClick={() => move(-1)}
        >
          <Icon name="down" size={16} />
        </ScrollButton>
      ) : null}
      {edges & 2 ? (
        <ScrollButton
          className="moveNav endNav"
          aria-label="向右查看更多市场"
          onClick={() => move(1)}
        >
          <Icon name="down" size={16} />
        </ScrollButton>
      ) : null}
    </div>
  );
}
