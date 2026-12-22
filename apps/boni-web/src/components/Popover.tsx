import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useBackLayer } from "../core/back.ts";

/**
 * A box is placed by the window, and inside something with a transform (an automation's «Probar», the bar of a step) it
 * would be placed by that, out of the screen: there it goes to the browser's top layer, still where it is in the page.
 */
function toWindow(el: HTMLElement | null) {
  if (!el || el.popover || !el.showPopover) return;
  for (let up = el.parentElement; up; up = up.parentElement)
    if (getComputedStyle(up).transform !== "none") {
      el.popover = "manual";
      el.showPopover();
      return;
    }
}

/**
 * A button that opens a small floating box (a menu or a few controls), calendar style. The box is placed under the
 * button and kept inside the window (it must fit in a widget's small window too). Outside click or Esc closes it;
 * Esc closes only it, never the screen or the panel under it.
 */
export function PopButton({
  label,
  title,
  className = "icon-btn",
  align = "end",
  width,
  onOpenChange,
  initialOpen = false,
  disabled = false,
  children,
}: {
  label: ReactNode;
  title: string;
  className?: string;
  align?: "start" | "end";
  width?: number;
  onOpenChange?: (open: boolean) => void;
  /** Open as it appears (a chip the bar of a collection's view opens at once; task 69). */
  initialOpen?: boolean;
  /** Not usable now (a flow's «Probar con…» while a test runs). */
  disabled?: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(initialOpen);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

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
      if (!b || !el) return;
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
        aria-label={title}
        aria-haspopup="true"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          change(!open);
        }}
      >
        {label}
      </button>
      {open && (
        <div
          ref={box}
          className="pop-box"
          role="dialog"
          aria-label={title}
          style={{
            left: pos?.left ?? 0,
            top: pos?.top ?? 0,
            visibility: pos ? "visible" : "hidden",
            ...(width ? { width } : {}),
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {children(() => change(false))}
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
  onClose,
  children,
}: {
  anchor: HTMLElement;
  label: string;
  align?: "start" | "end";
  width?: number;
  onClose: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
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
  }, [anchor, align]);
  useBackLayer();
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
    <div
      ref={box}
      className="pop-box"
      role="dialog"
      aria-label={label}
      style={{
        left: pos?.left ?? 0,
        top: pos?.top ?? 0,
        visibility: pos ? "visible" : "hidden",
        ...(width ? { width } : {}),
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children(onClose)}
    </div>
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
    toWindow(el);
    setPos({
      left: Math.round(Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 4))),
      top: Math.round(Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 4))),
    });
  }, [x, y]);
  useBackLayer();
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

/** One row of a menu: a label, a tick when chosen. */
export function MenuRow({
  label,
  on,
  danger,
  icon,
  disabled,
  onClick,
  boniAction,
}: {
  label: string;
  on?: boolean;
  danger?: boolean;
  icon?: ReactNode;
  /** Not usable now (a flow's «Probar hasta aquí» while a test runs, say): shown greyed. */
  disabled?: boolean;
  onClick: (e: ReactMouseEvent) => void;
  /** The action of the list (F10) this row runs: Boni over the screen and the parity test find it by it. */
  boniAction?: string;
}) {
  return (
    <button
      type="button"
      role="menuitemradio"
      data-boni-action={boniAction}
      aria-checked={Boolean(on)}
      className={`menu-item${on ? " on" : ""}${danger ? " danger" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      {icon && <span className="menu-icon">{icon}</span>}
      <span className="menu-text">{label}</span>
      {on && <span className="menu-tick">✓</span>}
    </button>
  );
}

export const MenuSep = () => <div className="menu-sep" />;

/** A row of a menu that opens one of its panels (Notion's): its name, what it is now, a chevron. */
export function NextRow({
  label,
  value,
  onClick,
}: {
  label: string;
  value?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" role="menuitem" className="menu-item menu-next" onClick={onClick}>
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
