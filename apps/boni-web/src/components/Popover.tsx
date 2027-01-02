import { ChevronLeft, ChevronRight, X } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useBackLayer } from "../core/back.ts";
import { phoneLayout } from "../host.ts";
import { useStore } from "../store.ts";
import { menuOpeners } from "./dialogFocus.ts";
import { isTyping } from "./gridKeys.ts";
import { useMenuKeys } from "./menuKeys.ts";

/**
 * A box is placed by the window, and inside something with a transform (an automation's «Probar», the bar of a step) it
 * would be placed by that, out of the screen: there it goes to the browser's top layer, still where it is in the page.
 * So it does beside Boni's floating window, which lies over the page and its blocks: the menu would be written in
 * unseen under it (D-194).
 */
function toWindow(el: HTMLElement | null) {
  if (!el || el.popover || !el.showPopover) return;
  const boni = document.querySelector(".boni-window");
  let out = !!boni && !boni.contains(el);
  for (let up = el.parentElement; up && !out; up = up.parentElement)
    out = getComputedStyle(up).transform !== "none";
  if (!out) return;
  el.popover = "manual";
  el.showPopover();
}

/** A sheet's title and its cross, on the phone. */
function SheetHead({ title, onClose }: { title: string; onClose: () => void }) {
  const t = useStore((s) => s.t);
  return (
    <div className="m-sheet-head">
      <h2>{title}</h2>
      <button type="button" className="m-icon" onClick={onClose} aria-label={t("settings.close")}>
        <X size={22} strokeWidth={1.8} />
      </button>
    </div>
  );
}
const Scrim = () => (
  <div className="pop-scrim" aria-hidden="true" onPointerDown={(e) => e.stopPropagation()} />
);

/**
 * A button that opens a small floating box (a menu or a few controls), calendar style. The box is placed under the
 * button and kept inside the window (it must fit in a widget's small window too). Outside click or Esc closes it;
 * Esc closes only it, never the screen or the panel under it.
 */
export function PopButton({
  label,
  title,
  name,
  onTyped,
  className = "icon-btn",
  align = "end",
  width,
  onOpenChange,
  initialOpen = false,
  sheet = false,
  disabled = false,
  children,
}: {
  label: ReactNode;
  title: string;
  /** What a screen reader hears of the button when it is more than its title: a cell's column and value. */
  name?: string;
  /** A letter typed on the button opens it, and starts what is searched in it. */
  onTyped?: (key: string) => void;
  className?: string;
  align?: "start" | "end";
  width?: number;
  onOpenChange?: (open: boolean) => void;
  /** Open as it appears (a chip the bar of a collection's view opens at once; task 69). */
  initialOpen?: boolean;
  /**
   * On the phone it opens as a sheet from below, with its title and what is searched in it kept in place (123); «fit»:
   * as tall as what it holds, for a menu of a few rows (456).
   */
  sheet?: boolean | "fit";
  /** Not usable now (a flow's «Probar con…» while a test runs). */
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const asSheet = sheet && phoneLayout();

  const change = (v: boolean) => {
    setOpen(v);
    onOpenChange?.(v);
  };

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const b = button.current?.getBoundingClientRect();
      // Its size as laid out: it grows in from 95 %, and measured while it did it could end out of the window.
      const el = box.current;
      if (!b || !el || asSheet) return;
      const r = { width: el.offsetWidth, height: el.offsetHeight };
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = align === "end" ? b.right - r.width : b.left;
      left = Math.max(4, Math.min(left, vw - r.width - 4));
      let top = b.bottom + 4;
      if (top + r.height > vh - 4) top = Math.max(4, b.top - r.height - 4);
      setPos({ left: Math.round(left), top: Math.round(top) });
    };
    toWindow(box.current);
    place();
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [open]);

  useBackLayer(open);
  useMenuKeys(box, open, button);
  useEffect(() => {
    if (!open) return;
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (box.current?.contains(target) || button.current?.contains(target)) return;
      // a menu opened from inside this box (a nested picker) counts as inside
      if ((target as Element).closest?.(".pop-box")) return;
      change(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      change(false);
      button.current?.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        className={`${className}${open ? " active" : ""}`}
        title={title}
        aria-label={name ?? title}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onKeyDown={(e) => {
          // A cell's value (`onTyped`): F2 opens it as a click, as every other cell's.
          if (onTyped && !open && e.key === "F2") return change(true);
          if (!onTyped || open || !isTyping(e)) return;
          e.preventDefault();
          e.stopPropagation();
          change(true);
          onTyped(e.key);
        }}
        onClick={(e) => {
          e.stopPropagation();
          change(!open);
        }}
      >
        {label}
      </button>
      {open && asSheet && <Scrim />}
      {open && (
        <div
          ref={box}
          className={`pop-box${asSheet ? " as-sheet" : ""}${asSheet && sheet === "fit" ? " fit" : ""}`}
          role="dialog"
          aria-label={title}
          style={
            asSheet
              ? undefined
              : {
                  left: pos?.left ?? 0,
                  top: pos?.top ?? 0,
                  visibility: pos ? "visible" : "hidden",
                  ...(width ? { width } : {}),
                }
          }
          onPointerDown={(e) => e.stopPropagation()}
        >
          {asSheet && <SheetHead title={title} onClose={() => change(false)} />}
          {children(() => {
            const inside = box.current?.contains(document.activeElement);
            change(false);
            // Chosen in the menu, the focus is the button's again, unless what was chosen took it.
            if (inside)
              requestAnimationFrame(() => {
                if (!document.activeElement || document.activeElement === document.body)
                  button.current?.focus({ preventScroll: true });
              });
          })}
        </div>
      )}
    </>
  );
}

/**
 * `PopButton`'s box for a button that is not React's (the text editor's own, TextRun.tsx): under it, kept inside the
 * window; an outside click or Esc closes it, Esc giving the focus back to the button.
 */
export function AnchoredBox({
  anchor,
  label,
  align = "start",
  width,
  sheet = false,
  onClose,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  align?: "start" | "end";
  width?: number;
  /** On the phone, a sheet from below as tall as what it holds (456). */
  sheet?: boolean;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const asSheet = sheet && phoneLayout();
  useLayoutEffect(() => {
    // Out of the text: the phone's keyboard goes down and leaves its room to the sheet.
    if (asSheet) return box.current?.focus({ preventScroll: true });
    const place = () => {
      const b = anchor.getBoundingClientRect();
      const el = box.current;
      if (!el) return;
      const r = { width: el.offsetWidth, height: el.offsetHeight };
      let left = align === "end" ? b.right - r.width : b.left;
      left = Math.max(4, Math.min(left, window.innerWidth - r.width - 4));
      let top = b.bottom + 4;
      if (top + r.height > window.innerHeight - 4) top = Math.max(4, b.top - r.height - 4);
      setPos({ left: Math.round(left), top: Math.round(top) });
    };
    toWindow(box.current);
    place();
    const ro = new ResizeObserver(place);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [anchor, align, asSheet]);
  useBackLayer();
  useMenuKeys(box, true, useRef(anchor));
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (box.current?.contains(target) || anchor.contains(target)) return;
      if ((target as Element).closest?.(".pop-box")) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
      anchor.focus();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [anchor, onClose]);
  return (
    <>
      {asSheet && <Scrim />}
      <div
        ref={box}
        className={`pop-box${asSheet ? " as-sheet fit" : ""}`}
        tabIndex={-1}
        role="dialog"
        aria-label={label}
        style={
          asSheet
            ? undefined
            : {
                left: pos?.left ?? 0,
                top: pos?.top ?? 0,
                visibility: pos ? "visible" : "hidden",
                ...(width ? { width } : {}),
              }
        }
        onPointerDown={(e) => e.stopPropagation()}
      >
        {asSheet && <SheetHead title={label} onClose={onClose} />}
        {children(onClose)}
      </div>
    </>
  );
}

/**
 * A menu where the pointer was (a click or a right click on a block), kept inside the window. Outside click or
 * Esc closes it. It is opened by a click, so listening for the next press can start at once. `focusBack`: it takes the
 * focus as it shows, so its keys do not scroll what is under it, and closed
 * with the focus in it (Esc, or a row that did its thing), it gives the focus back to what had it when it opened (the
 * button clicked), unless something else took it.
 */
export function PointMenu({
  x,
  y,
  label,
  width = 230,
  focusBack,
  onClose,
  children,
}: {
  x: number;
  y: number;
  label: string;
  width?: number;
  focusBack?: boolean;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // Before a field of the menu takes the focus (it does once the menu shows).
  const [opener] = useState(() => document.activeElement);
  useLayoutEffect(() => {
    // By its size as laid out, not as it grows in (from 95 %).
    const el = box.current;
    if (!el) return;
    if (opener) menuOpeners.set(el, opener);
    toWindow(el);
    setPos({
      left: Math.round(Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 4))),
      top: Math.round(Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 4))),
    });
  }, [x, y]);
  useBackLayer();
  useMenuKeys(box, true);
  useEffect(() => {
    const outside = (e: MouseEvent) => {
      if (box.current?.contains(e.target as Node)) return;
      if ((e.target as Element).closest?.(".pop-box")) return;
      onClose();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const shown = pos !== null;
  useEffect(() => {
    if (focusBack && shown && !box.current?.contains(document.activeElement))
      box.current?.focus({ preventScroll: true });
  }, [focusBack, shown]);
  // Once the menu is gone, so a field of it being left does not hear it as leaving it (it would save what Esc drops).
  useEffect(
    () => () => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (focusBack && lost && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    },
    [focusBack, opener],
  );
  return (
    <div
      ref={box}
      className="pop-box"
      tabIndex={-1}
      role="dialog"
      aria-label={label}
      style={{
        left: pos?.left ?? x,
        top: pos?.top ?? y,
        width,
        visibility: pos ? "visible" : "hidden",
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {children(onClose)}
    </div>
  );
}

/**
 * One row of a menu: a label, a tick when chosen. With `on` said, true or false, it is a choice; without it, an action,
 * and a screen reader hears it as one (task 219).
 */
export function MenuRow({
  label,
  sub,
  on,
  apart,
  danger,
  icon,
  disabled,
  onClick,
  boniAction,
}: {
  label: string;
  /** Under it, what tells it from another of its name. */
  sub?: string | undefined;
  /** Whether it is the one chosen; left out in a row that does something. */
  on?: boolean;
  /** Ticked on its own (a column shown, an option among several), not the one chosen of its group. */
  apart?: boolean;
  danger?: boolean;
  icon?: ReactNode;
  /** Not usable now (a flow's «Probar hasta aquí» while a test runs, say): shown greyed. */
  disabled?: boolean;
  onClick: (e: ReactMouseEvent) => void;
  /** The action of the list (F10) this row runs: Boni over the screen and the parity test find it by it. */
  boniAction?: string;
}) {
  const kind =
    on === undefined
      ? { role: "menuitem" }
      : { role: apart ? "menuitemcheckbox" : "menuitemradio", "aria-checked": on };
  return (
    <button
      type="button"
      {...kind}
      data-boni-action={boniAction}
      className={`menu-item${sub ? " two" : ""}${on ? " on" : ""}${danger ? " danger" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-text">
        {label}
        {sub && <span className="menu-sub">{sub}</span>}
      </span>
      {on && <span className="menu-tick">✓</span>}
    </button>
  );
}

export const MenuSep = () => <div className="menu-sep" />;

/** A row of a menu that opens one of its panels (Notion's): its name, what it is now, a chevron. */
export function NextRow({
  label,
  value,
  icon,
  onClick,
}: {
  label: string;
  value?: string;
  icon?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="menu-item menu-next" onClick={onClick}>
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-text">{label}</span>
      {value && <span className="menu-value">{value}</span>}
      <ChevronRight size={14} strokeWidth={2} className="menu-chev" aria-hidden="true" />
    </button>
  );
}

/** A panel's head: its name, and back to the menu's list with a click. */
export function BackRow({
  label,
  back,
  onClick,
}: {
  label: string;
  back: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="menu-item menu-back"
      aria-label={`${back}: ${label}`}
      onClick={onClick}
    >
      <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
      <span className="menu-text">{label}</span>
    </button>
  );
}
