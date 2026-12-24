/**
 * The events of the grid and the month from the keyboard: one Tab stop, the arrows from one to another in time order,
 * Enter for the detail and back with Esc. Nothing here runs while scrolling: it reads the painted events on a key and
 * sets the Tab stop after React commits, straight in the DOM.
 */
import type { CivilDay } from "@boni/calendar";
import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import type { DayIndex } from "../engine/dayIndex.ts";
import { appRoot, findInApp, focusedInApp, releaseFocus } from "../host.ts";
import { useApp } from "../store.ts";
import { overLimitField } from "./fields.tsx";

/** How many days ahead or back the arrows look for one with events. */
const FAR = 42;

/** The event whose detail was opened from the keyboard: the focus goes into the detail, and back to it at the end. */
let byKeys: string | null = null;

/** Opens an event's detail with the focus in it (a proposal opens in Boni, as with a click). */
export function openByKeys(id: string): void {
  // A text over its limit holds the detail (App.tsx `heldByField`): another opened over it would lose it.
  const held = overLimitField();
  if (held) {
    held.focus({ preventScroll: true });
    return;
  }
  const s = useApp.getState();
  if (s.openProposal(id)) return;
  byKeys = id;
  const open = (s.detailMode === "panel" ? s.selectedId : s.popoverId) === id;
  s.select(id, true);
  if (open) focusDetail();
}

const focusDetail = () => findInApp(".popover, .detail-panel")?.focus({ preventScroll: true });

interface At {
  id: string;
  /** The day it is walked in: an event of several days is in each of them. */
  day: CivilDay;
  /** Its first minute in that day, or null all day. */
  minute: number | null;
}
interface Item extends At {
  el: HTMLElement;
}

interface Args {
  rootRef: RefObject<HTMLElement | null>;
  index: DayIndex;
  /** The first and the last day on screen (where a scroll in progress is going). */
  range: () => [CivilDay, CivilDay];
  /** Brings a minute of the day into sight. */
  reveal?: (minute: number) => void;
}

export function useEventKeys({ rootRef, index, range, reveal }: Args) {
  const at = useRef<At | null>(null);
  const focused = useRef(false);
  /** A day not painted yet, whose nearest event takes the focus when it is. */
  const pending = useRef<At | null>(null);
  /** The event `focus` is moving to, with the day it is walked in. */
  const going = useRef<Item | null>(null);
  const stop = useRef<HTMLElement | null>(null);
  const shown = useApp((s) => (s.detailMode === "panel" ? s.selectedId : s.popoverId));
  const lastShown = useRef(shown);

  /** A day's painted events, the all-day ones first and then by hour; null when the day is not painted. */
  const itemsOf = (day: CivilDay): Item[] | null => {
    const root = rootRef.current;
    const cell = root?.querySelector(`[data-day="${day}"]`);
    if (!root || !cell) return null;
    const top = (el: HTMLElement) => Number.parseFloat(el.style.top);
    const bars = [
      ...(cell.closest(".week-row") ?? root).querySelectorAll<HTMLElement>(".bar[data-id]"),
    ]
      .filter((el) => {
        const w = index.byId.get(el.dataset.id ?? "")?.when;
        return w?.kind === "allday" && w.startDay <= day && day <= w.endDay;
      })
      .sort((a, b) => top(a) - top(b));
    const timed = cell.querySelectorAll<HTMLElement>(
      ".ev[data-id], .mchip[data-id], .wl-ev[data-id]",
    );
    const segs = index.timed.get(day);
    return [...bars, ...timed].map((el) => {
      const id = el.dataset.id ?? "";
      const seg = el.matches(".bar") ? undefined : segs?.find((s) => s.eventId === id);
      return { el, id, day, minute: seg ? seg.start : null };
    });
  };

  const hasOther = (day: CivilDay, id: string): boolean =>
    itemsOf(day)?.some((i) => i.id !== id) ??
    (index.timed.get(day)?.some((s) => s.eventId !== id) ||
      index.allDay.some(
        (e) =>
          e.id !== id && e.when.kind === "allday" && e.when.startDay <= day && day <= e.when.endDay,
      ));

  /** Of a day's events, the nearest in time: an hour looks among the hours first, an all-day one among its own. */
  const nearest = (items: Item[], from: At): Item | undefined => {
    const others = items.filter((i) => i.id !== from.id);
    const like = others.filter((i) => (i.minute === null) === (from.minute === null));
    const far = (i: Item) => Math.abs((i.minute ?? 0) - (from.minute ?? 0));
    return (like.length ? like : others).reduce<Item | undefined>(
      (best, i) => (best && far(best) <= far(i) ? best : i),
      undefined,
    );
  };

  const firstOnScreen = (): Item | undefined => {
    const [from, to] = range();
    for (let d = from; d <= to; d++) {
      const first = itemsOf(d)?.[0];
      if (first) return first;
    }
    return undefined;
  };

  const find = (id: string | null, day?: CivilDay): Item | undefined => {
    if (!id) return undefined;
    const [from, to] = range();
    const days = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    if (day !== undefined && day >= from && day <= to) days.unshift(day);
    for (const d of days) {
      const it = itemsOf(d)?.find((i) => i.id === id);
      if (it) return it;
    }
    return undefined;
  };

  const focus = (it: Item) => {
    pending.current = null;
    going.current = it;
    it.el.focus({ preventScroll: true });
    going.current = null;
  };

  const goDay = (dir: -1 | 1) => {
    const from = at.current;
    if (!from) return;
    for (let i = 1; i <= FAR; i++) {
      const day = from.day + dir * i;
      if (!hasOther(day, from.id)) continue;
      const it = nearest(itemsOf(day) ?? [], from);
      if (it) return focus(it);
      pending.current = { ...from, day };
      return useApp.getState().goTo(day, false);
    }
  };

  const goInDay = (dir: -1 | 1) => {
    const from = at.current;
    const items = from ? itemsOf(from.day) : null;
    const k = items?.findIndex((i) => i.id === from?.id) ?? -1;
    const next = k < 0 ? undefined : items?.[k + dir];
    if (next) focus(next);
  };

  // The Tab stop, and the focus of what was not painted yet or is no more, after each commit.
  useLayoutEffect(() => {
    const root = rootRef.current;
    // A drag commits on every move of the pointer: the keyboard waits for its end.
    if (!root || useApp.getState().drag) return;
    const now = focusedInApp();
    const nowhere = !now || now === document.body || now === appRoot();

    // The detail opened from the keyboard takes the focus; closed, it goes back to the event.
    if (shown !== lastShown.current) {
      const was = lastShown.current;
      lastShown.current = shown;
      if (shown && shown === byKeys) {
        focusDetail();
      } else if (was && was === byKeys) {
        // Another detail in its place (a copy, an occurrence on its own): the way back is to that one.
        byKeys = shown;
        const it = nowhere && !shown ? find(was, at.current?.day) : undefined;
        if (it) focus(it);
        else if (nowhere && !shown) focused.current = true;
      }
    }

    const p = pending.current;
    if (p) {
      const it = nearest(itemsOf(p.day) ?? [], p);
      if (it) focus(it);
    }

    // The event with the focus was deleted: the nearest one takes it.
    const lost = at.current;
    if (focused.current && lost && nowhere && !index.byId.has(lost.id)) {
      const it = nearest(itemsOf(lost.day) ?? [], lost) ?? firstOnScreen();
      if (it) focus(it);
      else focused.current = false;
    }

    const on = focusedInApp();
    const next =
      on?.dataset.id && root.contains(on)
        ? on
        : (
            find(useApp.getState().selectedId) ??
            find(at.current?.id ?? null, at.current?.day) ??
            firstOnScreen()
          )?.el;
    if (stop.current !== next) {
      if (stop.current) stop.current.tabIndex = -1;
      stop.current = next ?? null;
    }
    if (next && next.tabIndex !== 0) next.tabIndex = 0;
  });

  // A press or the wheel is the mouse's turn: nothing the keyboard left pending may move the focus after it.
  useEffect(() => {
    const press = () => {
      byKeys = null;
      pending.current = null;
      focused.current = false;
    };
    const wheel = () => {
      pending.current = null;
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("wheel", wheel, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("wheel", wheel, true);
    };
  }, []);

  const eventOf = (target: EventTarget): HTMLElement | null =>
    (target as HTMLElement).closest<HTMLElement>("[data-id]");

  /** The event under the focus as an item: the day comes from its column, or is the first on screen of its bar. */
  const itemOf = (el: HTMLElement): At | null => {
    const id = el.dataset.id ?? "";
    if (going.current?.el === el) return going.current;
    if (at.current?.id === id && itemsOf(at.current.day)?.some((i) => i.el === el))
      return at.current;
    const cell = el.closest<HTMLElement>("[data-day]")?.dataset.day;
    return cell === undefined
      ? (find(id) ?? null)
      : (itemsOf(Number(cell))?.find((i) => i.el === el) ?? null);
  };

  return {
    onFocus: (e: FocusEvent) => {
      const el = eventOf(e.target);
      const it = el && itemOf(el);
      if (!it) return;
      // The window coming back gives the focus again to where it was: the view stays where the wheel left it.
      const again = focused.current && at.current?.id === it.id;
      at.current = { id: it.id, day: it.day, minute: it.minute };
      focused.current = true;
      if (stop.current !== el) {
        if (stop.current) stop.current.tabIndex = -1;
        stop.current = el;
        el.tabIndex = 0;
      }
      if (again) return;
      const [from, to] = range();
      if (it.day < from || it.day > to) useApp.getState().goTo(it.day, false);
      if (it.minute !== null) reveal?.(it.minute);
    },
    onBlur: (e: FocusEvent) => {
      // A dialog over it (which of a series to delete) gives the focus back: until then it is still here.
      const to = e.relatedTarget as HTMLElement | null;
      if (to && !to.closest(".scrim")) focused.current = false;
    },
    /** With the mouse an event does not take the focus, as before: the arrows then move the dates. */
    onMouseDown: (e: MouseEvent) => {
      if (!eventOf(e.target)) return;
      e.preventDefault();
      releaseFocus();
    },
    /** A press without a pointer (a screen reader's). */
    onClick: (e: MouseEvent) => {
      const id = e.detail === 0 && eventOf(e.target)?.dataset.id;
      if (id) openByKeys(id);
    },
    onKeyDown: (e: KeyboardEvent) => {
      const el = eventOf(e.target);
      const id = el?.dataset.id;
      if (!id || e.altKey) return;
      // Held by a text over its limit: Enter goes back to it, and the rest is the app's, which does nothing.
      if (overLimitField() && e.key !== "Enter") return;
      const mod = e.ctrlKey || e.metaKey;
      const s = useApp.getState();
      if (e.key === "Escape") {
        // Clears the selection and keeps the focus: with nothing selected the app's own Esc does nothing.
        if (s.popoverId || s.selectedIds.length > 0) s.clearSelection();
        return;
      }
      if (e.key === " " && (mod || e.shiftKey)) s.clickSelect(id, { ctrl: mod, shift: e.shiftKey });
      else if (mod) return;
      else if (e.key === "Enter" || e.key === " ") {
        if (!e.repeat) openByKeys(id);
      } else if (e.key === "ArrowUp") goInDay(-1);
      else if (e.key === "ArrowDown") goInDay(1);
      else if (e.key === "ArrowLeft") goDay(-1);
      else if (e.key === "ArrowRight") goDay(1);
      else if (e.key === "Delete" || e.key === "Backspace") {
        // The selection is the app's own shortcut; without it, the one with the focus goes (held down, only one).
        if (s.selectedIds.length > 1 || s.selectedIds.includes(id)) return;
        if (!e.repeat) s.removeEvents([id]);
      } else return;
      // Taken: the app's shortcuts leave it alone.
      e.preventDefault();
    },
  };
}
