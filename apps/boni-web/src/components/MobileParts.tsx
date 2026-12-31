// The phone's own pieces (docs/design-guide.md, «El móvil»): a large title, a sheet from below, a box to tick and a row that slides.

import { Check, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { DataRow, DataType } from "../core/agent.ts";
import { useBackLayer } from "../core/back.ts";
import { titleShown } from "../core/fileName.ts";
import { useStore } from "../store.ts";
import { useDialogFocus } from "./dialogFocus.ts";
import { Part } from "./Part.tsx";

/**
 * A place's large title (Apple's), with a line above it (Inicio's day) and what goes on its right (the account's
 * initial on Inicio). Deeper screens have it too: the top bar only keeps Back.
 */
export function LargeTitle({
  title,
  right,
  sub,
}: {
  title: string;
  right?: ReactNode;
  sub?: string;
}) {
  return (
    <div className="m-large">
      <div>
        {sub && <p className="m-large-sub">{sub}</p>}
        <h1>{title}</h1>
      </div>
      {right}
    </div>
  );
}

/** A menu in a sheet from below (`ActionSheet`): its title, its actions, and the last row that closes it. */
export interface Menu {
  title: string;
  items: {
    label: string;
    icon: ReactNode;
    danger?: boolean;
    /** Only with a server that knows what a page starts as it opens (AU-116), asked as the menu opens. */
    opens?: true;
    run: () => void;
  }[];
  /** The last row's label (it closes the menu): "Cancelar" unless a question needs another. */
  cancel?: string;
}

/** A record's title (its title field), or nothing. */
export const titleOf = (d: DataType, r: DataRow) => {
  const v = r.values[d.titleField];
  return typeof v === "string" ? titleShown(d, v) : "";
};

/** The box of a collection that keeps tasks (its calendar says which one, never a guess). */
export const doneOf = (def: DataType) =>
  def.done ? def.fields.find((f) => f.id === def.done) : undefined;

/**
 * A row's box, with the rule of Boni Calendar and of «Hoy» (D-140): in a collection that keeps events too, one whose box
 * holds nothing is an event, which has none to tick and is neither to do nor done.
 */
export const boxOf = (def: DataType, row: DataRow) => {
  const box = doneOf(def);
  return box && def.events && (row.values[box.id] ?? null) === null ? undefined : box;
};

/** The box that marks something done, in its row: a tap ticks it and never opens the row. */
export function Tick({ on, toggle, label }: { on: boolean; toggle: () => void; label: string }) {
  return (
    <button
      type="button"
      className={`m-tick${on ? " on" : ""}`}
      aria-pressed={on}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        toggle();
      }}
    >
      {on && <Check size={15} strokeWidth={2.6} />}
    </button>
  );
}

/**
 * What closes a sheet from its scrim: a tap that starts and ends outside the sheet, as it ends. Closed as it starts, the
 * rest of the tap would press what was under it (task 354).
 */
export function useTapOutside(close: () => void) {
  const started = useRef(false);
  const outside = (e: React.SyntheticEvent) => e.target === e.currentTarget;
  return {
    onPointerDown: (e: React.PointerEvent) => {
      started.current = outside(e);
    },
    // What is being written is left by `close`, not by the press, which would take the scrim away under the tap.
    onMouseDown: (e: React.MouseEvent) => {
      if (outside(e)) e.preventDefault();
    },
    onClick: (e: React.MouseEvent) => {
      if (started.current && outside(e)) close();
    },
  };
}

/**
 * A sheet from below (Material 3's modal bottom sheet): its grabber, a title and a close button; a tap outside or
 * Back (Esc, Android's button) closes it. It covers the whole app, wherever it is opened from. What is being written in
 * it is left first, so it is saved: a field taken off the screen is never told it was left (task 211).
 */
export function BottomSheet({
  title,
  close,
  back = close,
  children,
}: {
  title: string;
  close: () => void;
  /** What Back and Esc do, in a step that has another before it. */
  back?: () => void;
  children: ReactNode;
}) {
  const t = useStore((s) => s.t);
  useBackLayer();
  const box = useDialogFocus<HTMLDivElement>();
  const latest = useRef(back);
  latest.current = back;
  const shut = (how: () => void) => {
    const el = document.activeElement;
    if (el instanceof HTMLElement && box.current?.contains(el)) el.blur();
    how();
  };
  const tapOutside = useTapOutside(() => shut(close));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // A cell being written takes its own Esc, which goes back to the value before.
      if (e.target instanceof Element && e.target.closest(".db-input")) return;
      // A list opened from it is over it: that one closes first, by its own Esc (123).
      if (box.current?.querySelector(".pop-box")) return;
      e.preventDefault();
      shut(latest.current);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  return createPortal(
    <div className="m-scrim" {...tapOutside}>
      <div ref={box} className="m-bottom-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="m-grabber" aria-hidden="true" />
        <div className="m-sheet-head">
          <h2>{title}</h2>
          <button
            type="button"
            className="m-icon"
            onClick={() => shut(close)}
            aria-label={t("settings.close")}
          >
            <X size={22} strokeWidth={1.8} />
          </button>
        </div>
        <Part on={title}>{children}</Part>
      </div>
    </div>,
    document.querySelector(".m-app") ?? document.body,
  );
}

/**
 * A row that slides: dragged left it shows its actions (done, delete); held down it opens its menu. Scrolling stays
 * the list's (touch-action: pan-y), and the click a mouse sends after a drag or a hold neither opens the row nor
 * closes it.
 */
export function SwipeRow({
  children,
  actions,
  onLong,
}: {
  children: ReactNode;
  actions: { label: string; kind: "good" | "bad"; run: () => void }[];
  onLong: () => void;
}) {
  const width = actions.length * 76;
  const [x, setX] = useState(0);
  const start = useRef<{ x: number; y: number; base: number; moved: boolean } | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swallow = useRef(false);
  const stopHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => stopHold, []);
  return (
    <li className="m-item m-swipe">
      <div className="m-swipe-actions" style={{ width }} aria-hidden={x === 0}>
        {actions.map((a) => (
          <button
            key={a.label}
            type="button"
            tabIndex={x === 0 ? -1 : 0}
            className={`m-swipe-btn ${a.kind}`}
            onClick={() => {
              setX(0);
              a.run();
            }}
          >
            {a.label}
          </button>
        ))}
      </div>
      <div
        className="m-swipe-row"
        style={{ transform: `translateX(${x}px)`, transition: start.current ? "none" : undefined }}
        onPointerDown={(e) => {
          // A finger sends no click after a drag or a hold: what was kept to swallow ends here.
          swallow.current = false;
          start.current = { x: e.clientX, y: e.clientY, base: x, moved: false };
          hold.current = setTimeout(() => {
            if (start.current && !start.current.moved) {
              start.current = null;
              swallow.current = true;
              onLong();
            }
          }, 520);
        }}
        onPointerMove={(e) => {
          const s = start.current;
          if (!s) return;
          const dx = e.clientX - s.x;
          if (!s.moved && Math.abs(dx) < 8 && Math.abs(e.clientY - s.y) < 8) return;
          stopHold();
          if (!s.moved && Math.abs(e.clientY - s.y) > Math.abs(dx)) {
            start.current = null;
            return;
          }
          if (!s.moved) e.currentTarget.setPointerCapture(e.pointerId);
          s.moved = true;
          setX(Math.max(-width, Math.min(0, s.base + dx)));
        }}
        onPointerUp={() => {
          stopHold();
          const s = start.current;
          start.current = null;
          if (s?.moved) {
            swallow.current = true;
            setX((v) => (v < -width / 2 ? -width : 0));
          }
        }}
        onPointerCancel={() => {
          stopHold();
          start.current = null;
          setX(0);
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClickCapture={(e) => {
          if (swallow.current) {
            swallow.current = false;
            e.stopPropagation();
            e.preventDefault();
            return;
          }
          // A row left open closes on a tap instead of opening.
          if (x !== 0) {
            e.stopPropagation();
            setX(0);
          }
        }}
      >
        {children}
      </div>
    </li>
  );
}
