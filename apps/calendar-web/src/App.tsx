/**
 * The calendar app's shell: the top bar, the sidebar and the grid or the month, the dialogs and menus, the phone
 * layout, and the work done at start (reading the data, external calendars, reminders).
 */
import { externalCalendarOf, isExternalId, whenStartDay } from "@boni/calendar";
import { Plus, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef } from "react";
import { nowMs } from "./clock.ts";
import { ContextMenu, useContextMenuTrigger } from "./components/ContextMenu.tsx";
import { EventDetail } from "./components/EventDetail.tsx";
import { ExternalProperties } from "./components/ExternalProperties.tsx";
import { overLimitField } from "./components/fields.tsx";
import { HelpModal, Palette, SchemaEditor, SettingsModal } from "./components/Modals.tsx";
import { MonthView } from "./components/MonthView.tsx";
import { Part } from "./components/Part.tsx";
import { ScopeModal } from "./components/RecurrenceModals.tsx";
import { SelectionBar } from "./components/SelectionBar.tsx";
import { Sidebar } from "./components/Sidebar.tsx";
import { SignIn } from "./components/SignIn.tsx";
import { TimeGrid } from "./components/TimeGrid.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { WeekList } from "./components/WeekList.tsx";
import { WhereDetail } from "./components/WhereDetail.tsx";
import { EXTERNAL_EVERY_MS, isExternalCalendar, needsRefresh } from "./external.ts";
import { useTouch } from "./hooks.ts";
import {
  appRoot,
  eventTarget,
  findInApp,
  focusedInApp,
  focusIsNowhere,
  getHost,
  onKeys,
  releaseFocus,
  SERVER_TOKEN_KEY,
} from "./host.ts";
import { t } from "./i18n.ts";
import { newEventNow } from "./newEvent.ts";
import { noticesFor } from "./notifications.ts";
import { daysShown, remoteNow, useApp, useVisible, weekIsList } from "./store.ts";
import { useWhere, WHERE_EVERY_MS } from "./where.ts";

function useTheme() {
  const theme = useApp((s) => s.settings.theme);
  const density = useApp((s) => s.settings.density);
  useEffect(() => {
    const root = appRoot() ?? document.documentElement;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && mq.matches);
      root.dataset.theme = dark ? "dark" : "light";
      // The page around it too, when it is ours (theme-first.js set it before the first paint).
      if (getHost().keys === "window") document.documentElement.dataset.theme = root.dataset.theme;
      root.dataset.density = density;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme, density]);
}

function isTyping(e: KeyboardEvent): boolean {
  const el = eventTarget(e);
  return (
    !!el &&
    (el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      el.isContentEditable)
  );
}

/**
 * While Ctrl, Shift or Meta is held the popover lets clicks through, so events under it can be
 * added to a selection. Not while typing: Shift for a capital letter must not fade the popover.
 */
function useModifierClass() {
  useEffect(() => {
    const sync = (e: KeyboardEvent) =>
      appRoot()?.classList.toggle(
        "mod-select",
        (e.ctrlKey || e.shiftKey || e.metaKey) && !isTyping(e),
      );
    const clear = () => appRoot()?.classList.remove("mod-select");
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("blur", clear);
    };
  }, []);
}

/**
 * Clicking anywhere outside the detail popover (and the events that open it) closes it. First, a press
 * outside the detail saves what is being typed in it: its fields save when they lose the focus, and the
 * press could close the detail (or select something else, or drop a new event as an untitled draft)
 * before that happens, and the text would be lost.
 */
function useClickAway() {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const el = eventTarget(e);
      const active = ((appRoot()?.getRootNode() ?? document) as Document | ShadowRoot)
        ?.activeElement as HTMLElement | null | undefined;
      if (active?.closest(".detail") && !el?.closest(".detail")) active.blur();
      if (heldByField(e)) return;
      const s = useApp.getState();
      if (!s.popoverId) return;
      if (el?.closest(".popover, .menu, .ev, .bar, .mchip, .wl-ev, .scrim, .toast, .detail-panel"))
        return;
      s.set({ popoverId: null });
    };
    // What a press outside brings after it (its click, a double one, the menu) is held as the press is.
    const after = ["click", "dblclick", "contextmenu"] as const;
    window.addEventListener("pointerdown", onDown, true);
    for (const type of after) window.addEventListener(type, heldByField, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      for (const type of after) window.removeEventListener(type, heldByField, true);
    };
  }, []);
}

/**
 * A press outside the detail while a field of it is over its limit does nothing but go back to that field: its text
 * can not be saved, and closing the detail or opening another event would lose it (task 209). The detail's own
 * buttons (the cross, «Eliminar») are the way out without it.
 */
function heldByField(e: Event): boolean {
  const field = overLimitField();
  const el = eventTarget(e);
  if (!field || el?.closest(".detail, .menu, .scrim")) return false;
  // Another app's, sharing the window: the detail stays, and the press is that app's.
  if (el && !appRoot()?.contains(el)) return true;
  e.preventDefault();
  e.stopPropagation();
  field.focus({ preventScroll: true });
  return true;
}

/** Keys of who is still typing, or one press too many of who has just stopped: the typing is not over. */
const STILL_TYPING = [
  "Backspace",
  "Delete",
  "Enter",
  "Home",
  "End",
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "AltGraph",
  "CapsLock",
];

function useShortcuts() {
  useEffect(() => {
    /**
     * The last thing done was typing in a field or a press in an event's detail: a delete key is then for the text,
     * also one too many after Enter left the field, and not for the event selected behind it. A press outside, or a key
     * that moves on (Esc, Tab, an arrow, a shortcut with Ctrl), gives it back to the selection. The Esc that only
     * closes a menu of the detail does not.
     */
    let onText = false;
    const onPress = (e: PointerEvent) => {
      onText = !!eventTarget(e)?.closest(".detail, .palette");
    };
    const onAnyKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && findInApp(".detail .menu")) return;
      if (isTyping(e)) onText = e.key !== "Escape" && e.key !== "Tab";
      else if ((e.key.length > 1 || e.ctrlKey || e.metaKey) && !STILL_TYPING.includes(e.key))
        onText = false;
    };
    const onKey = (e: KeyboardEvent) => {
      const s = useApp.getState();
      const mod = e.ctrlKey || e.metaKey;
      // A text over its limit holds the detail (`heldByField`): no shortcut closes it or leaves it for something else.
      const held = s.scopePrompt ? null : overLimitField();
      if (held) {
        if (mod && ["k", ","].includes(e.key.toLowerCase())) e.preventDefault();
        if (e.key === "Escape" && getHost().keys === "root") e.preventDefault();
        if (e.key === "Escape") held.focus({ preventScroll: true });
        return;
      }
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        s.set({ paletteOpen: true, paletteNew: false });
        findInApp(".palette-input")?.focus();
        return;
      }
      if (mod && e.key === ",") {
        e.preventDefault();
        s.set({ settingsOpen: true });
        return;
      }
      // A field with all of it saved has nothing of its own to undo.
      const writing = isTyping(e) && !eventTarget(e)?.hasAttribute("data-saved");
      if (mod && !e.altKey && e.key.toLowerCase() === "z" && !writing) {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y" && !writing) {
        e.preventDefault();
        s.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "a" && !isTyping(e)) {
        e.preventDefault();
        s.selectAllVisible();
        return;
      }
      if (e.key === "Escape") {
        // Sharing the window, Esc in the calendar is the calendar's (the other app must not act on it too).
        if (getHost().keys === "root") e.preventDefault();
        if (s.paletteOpen || s.settingsOpen || s.helpOpen || s.schemaCalendarId || s.scopePrompt)
          return; // modals handle it
        // The drawer lies over the calendar: it goes first.
        if (s.compact && s.sidebarOpen) return s.toggleSidebar();
        if (s.popoverId || s.selectedId || s.selectedIds.length > 0) {
          s.clearSelection();
          // What has the focus outside the detail (a button, an event) keeps it: Tab goes on from there.
          if (focusedInApp()?.closest(".detail-panel, .popover")) releaseFocus();
        }
        return;
      }
      // An event with the focus takes the arrows for itself (useEventKeys).
      if (isTyping(e) || mod || e.altKey || e.defaultPrevented) return;
      if (s.paletteOpen || s.settingsOpen || s.helpOpen || s.schemaCalendarId || s.scopePrompt)
        return;
      if (useWhere.getState().open) return;
      const k = e.key;
      if (k === "t" || k === "T") s.goToday();
      else if (k === "d" || k === "D") s.setView("day");
      else if (k === "w" || k === "W") s.setView("week");
      else if (k === "m" || k === "M") s.setView("month");
      else if (k === "1") s.setView("day");
      else if (/^[2-9]$/.test(k)) s.setView("days", Number(k));
      else if (k === "ArrowLeft" || k === "j" || k === "J") s.step(-1);
      else if (k === "ArrowRight" || k === "k" || k === "K") s.step(1);
      else if (k === "n" || k === "N") {
        e.preventDefault();
        s.set({ paletteOpen: true, paletteNew: true });
      } else if (k === "/") {
        e.preventDefault();
        s.set({ paletteOpen: true, paletteNew: false });
      } else if (k === "?") s.set({ helpOpen: true });
      else if (k === "[") s.toggleSidebar();
      else if ((k === "Delete" || k === "Backspace") && s.selectedIds.length > 0) {
        e.preventDefault();
        // Only what is on screen: in the days shown, or in the panel.
        const seen =
          s.detailMode === "panel" && s.selectedId
            ? [s.selectedId]
            : s.selectedIn(daysShown(s, useVisible.getState().heading));
        if (!onText && seen.length > 0) s.removeEvents(seen);
      } else return;
    };
    window.addEventListener("pointerdown", onPress, true);
    // Before a dialog's own Esc, which goes no further.
    const off = [onKeys(onAnyKey, true), onKeys(onKey)];
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      for (const f of off) f();
    };
  }, []);
}

/**
 * When the app shares the window, a press inside it moves the focus into it (unless the press already
 * focused something of ours), so its shortcuts work and keys typed elsewhere never reach them.
 */
function useFocusOnPress() {
  useEffect(() => {
    const root = appRoot();
    if (!root || getHost().keys !== "root") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onDown = () => {
      clearTimeout(timer);
      // After the press: its own default action (focusing an input, a button...) goes first.
      timer = setTimeout(() => {
        const active = (root.getRootNode() as Document | ShadowRoot).activeElement;
        if (!active || !root.contains(active)) root.focus({ preventScroll: true });
      });
    };
    root.addEventListener("pointerdown", onDown, true);
    return () => {
      clearTimeout(timer);
      root.removeEventListener("pointerdown", onDown, true);
    };
  }, []);
}

/** Shown over the grid while the server's calendar is not there yet (no copy on this device): why. */
function ServerNotice() {
  const source = useApp((s) => s.source);
  const remote = useApp((s) => s.remote);
  const empty = useApp((s) => s.collections.length === 0);
  if (source !== "server" || !empty || remote.status === "live") return null;
  return (
    <div className="vault-notice" role="status">
      <span>
        {remote.status === "login"
          ? t("server.status.login")
          : remote.status === "offline"
            ? (remote.message ?? t("server.status.connecting"))
            : remote.status === "undated"
              ? t("server.undated")
              : t("server.status.connecting")}
      </span>
      {remote.status !== "connecting" && remote.status !== "undated" && (
        <button
          type="button"
          className="btn"
          onClick={() => useApp.getState().set({ settingsOpen: true, settingsFocus: "data" })}
        >
          {t("vault.openSettings")}
        </button>
      )}
    </div>
  );
}

/**
 * A change of dates (a key, a button, the small month) takes the selection and the detail with it when what they are
 * of is no longer on screen. The wheel does not: scrolled back, they are there.
 */
function useLeaveBehind() {
  const seq = useApp((s) => s.nav.seq);
  useEffect(() => {
    const s = useApp.getState();
    if (s.selectedIds.length === 0 || seq === 0) return;
    // One made in a hidden calendar («#…») is on its day, though not drawn: its detail stays.
    const left = s.selectedIn(daysShown(s, useVisible.getState().heading), true);
    if (left.length === 0) s.clearSelection();
    else if (left.length < s.selectedIds.length)
      s.set({ selectedIds: left, selectedId: left.length === 1 ? (left[0] ?? null) : null });
  }, [seq]);
}

/** A passing notice: it stays while the pointer or the focus is on it, and gives the focus back when it goes. */
function Toast({ children }: { children: ReactNode }) {
  const from = useRef<HTMLElement | null>(null);
  const hold = (held: boolean) => useApp.getState().holdToast(held);
  useLayoutEffect(
    () => () => {
      if (!from.current) return;
      // Its button had the focus and goes with it.
      const was = from.current;
      queueMicrotask(() => {
        if (focusIsNowhere() && was.isConnected) was.focus({ preventScroll: true });
      });
    },
    [],
  );
  return (
    <div
      className="toast"
      role="status"
      onPointerEnter={() => hold(true)}
      onPointerLeave={(e) => hold(e.currentTarget.contains(focusedInApp()))}
      onFocus={(e) => {
        from.current ??= e.relatedTarget as HTMLElement | null;
        hold(true);
      }}
      onBlur={(e) => {
        from.current = null;
        hold(e.currentTarget.matches(":hover"));
      }}
    >
      {children}
    </div>
  );
}

/** The phone layout and the sidebar follow the app's own width (a pane of another app can be narrow too). */
function useCompact() {
  useEffect(() => {
    const root = appRoot();
    if (!root) return;
    const sync = () => useApp.getState().setWidth(root.clientWidth);
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(root);
    return () => ro.disconnect();
  }, []);
  // On a phone the drawer closes once a day is chosen in it.
  const seq = useApp((s) => s.nav.seq);
  useEffect(() => {
    const s = useApp.getState();
    if (s.compact && s.sidebarOpen) s.set({ sidebarOpen: false });
  }, [seq]);
}

/**
 * Reminders as system notifications, where the host shows them (desktop shell, Android): the list of the
 * next hours is handed over a moment after anything that changes it, and again every quarter of an hour.
 */
function useNotifications() {
  useEffect(() => {
    const notify = getHost().notify;
    if (!notify) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastServer = "";
    const send = () => {
      const s = useApp.getState();
      // Its session is over: the account reminds of nothing until it is back (A-61).
      const over = s.accountLeft;
      // A host that asks the server itself (Android) only needs to know how; the page lists nothing then.
      if (notify.server) {
        const token = getHost().storage.get(SERVER_TOKEN_KEY);
        const cfg =
          s.source === "server" && !over && s.settings.server && token
            ? {
                url: s.settings.server.url,
                token,
                tz: s.settings.tz,
                locale: s.settings.locale,
                h24: s.settings.h24,
              }
            : null;
        const key = JSON.stringify(cfg);
        if (key !== lastServer) notify.server(cfg);
        lastServer = key;
        if (cfg) return;
      }
      notify.schedule(
        over
          ? []
          : noticesFor(s.data.events, (id) => s.remindersOf(id), {
              now: nowMs(),
              tz: s.settings.tz,
              h24: s.settings.h24,
              locale: s.settings.locale,
            }),
      );
    };
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(send, 1500);
    };
    const off = useApp.subscribe((s, p) => {
      if (
        s.data.events !== p.data.events ||
        s.views !== p.views ||
        s.settings !== p.settings ||
        s.source !== p.source ||
        s.accountLeft !== p.accountLeft
      )
        soon();
    });
    notify.onOpen?.(openAsked);
    soon();
    const every = setInterval(send, 15 * 60_000);
    return () => {
      off();
      clearTimeout(timer);
      clearInterval(every);
    };
  }, []);
}

/** Shows an event by its id, if it is here. */
function openHere(eventId: string): boolean {
  // An occurrence of a series is "<master>~<day>": the master tells the calendar, the id the day. An external event's id
  // carries what its calendar calls it, which may have a "~" of its own.
  const s = useApp.getState();
  const at = eventId.lastIndexOf("~");
  const occ = at < 0 ? Number.NaN : Number(eventId.slice(at + 1));
  const ev = s.getEvent(eventId);
  // One time of a series that is not there any more: its day.
  const day = Number.isInteger(occ) && s.data.events.some((e) => e.id === eventId.slice(0, at));
  if (ev || day) s.showEvent(eventId, ev ? whenStartDay(ev.when) : occ);
  return !!ev || day;
}
/** So long is an event of an external calendar waited for: at a start, its calendar is still coming. */
const ASKED_MS = 30_000;
let stopWaiting: (() => void) | null = null;
/**
 * The event a reminder's notification is of, or one of an external calendar opened from Boni's «Hoy» or «Buscar» (task
 * 386), which waits for its calendar and says so when it is not there.
 */
function openAsked(eventId: string) {
  // Not over a text past its limit: opening another event would lose it.
  const held = overLimitField();
  if (held) return held.focus({ preventScroll: true });
  stopWaiting?.();
  if (openHere(eventId) || !isExternalId(eventId)) return;
  const calendar = externalCalendarOf(eventId) ?? "";
  const missing = () => {
    stopWaiting?.();
    useApp.getState().showToast("external.eventGone");
  };
  const off = useApp.subscribe((s, p) => {
    if (s.data.events === p.data.events && s.external === p.external) return;
    if (openHere(eventId)) return stopWaiting?.();
    // Just downloaded, and it is not in it any more.
    const [now, was] = [s.external.status[calendar], p.external.status[calendar]];
    if (now?.state === "ok" && was?.state === "loading") missing();
  });
  const timer = setTimeout(missing, ASKED_MS);
  stopWaiting = () => {
    off();
    clearTimeout(timer);
    stopWaiting = null;
  };
}
/** `?event=<id>` in the page's address: Boni's page, in a browser, opens an event so. Once: reloaded, it is the calendar. */
function useEventAsked() {
  useEffect(() => {
    if (getHost().keys !== "window") return;
    const url = new URL(location.href);
    const eventId = url.searchParams.get("event");
    if (!eventId) return;
    url.searchParams.delete("event");
    history.replaceState(history.state, "", url);
    openAsked(eventId);
  }, []);
}

/** The desktop app's tray menu speaks the app's language. */
function useTrayLabels() {
  const locale = useApp((s) => s.settings.locale);
  useEffect(() => {
    void locale;
    getHost().desktop?.setLabels({ open: t("desktop.trayOpen"), quit: t("desktop.trayQuit") });
  }, [locale]);
}

/**
 * External calendars: downloaded anew when the app starts, every ten minutes while it is open, and when its window
 * comes back after a while away (task 60; decided 2026-11-04: a change in Google Calendar took long to show, and the
 * desktop window hides in the tray, so closing and opening it starts nothing).
 */
function useExternalRefresh() {
  useEffect(() => {
    const fresh = () => void useApp.getState().loadExternal(undefined, { fresh: true });
    fresh();
    const id = setInterval(fresh, EXTERNAL_EVERY_MS);
    const back = () => {
      if (document.visibilityState !== "visible") return;
      const s = useApp.getState();
      const ids = s.settings.externals.map((c) => c.id);
      if (needsRefresh(s.external.status, ids, nowMs())) fresh();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);
}

/**
 * Where he has been, of the days around those shown (where.ts): asked when they change, when the connection comes, every
 * few minutes and when the window comes back. The server says nothing by itself of what a phone records.
 */
function useWhereRefresh() {
  const win = useApp((s) => s.win);
  const tz = useApp((s) => s.settings.tz);
  const live = useApp((s) => s.remote.status === "live");
  useEffect(() => {
    // Hidden here too: its row under the calendars is there only while something is recorded.
    if (!live) return;
    const load = () => {
      if (document.visibilityState === "visible")
        void useWhere.getState().load(remoteNow(), win, tz);
    };
    load();
    const id = setInterval(load, WHERE_EVERY_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", load);
    };
  }, [win, tz, live]);
}

/** The device's connection, as the browser tells it: gone it is said, back what waits is sent (task 215). */
function useNetwork() {
  useEffect(() => {
    const up = () => useApp.getState().networkChanged(true);
    const down = () => useApp.getState().networkChanged(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
}

/** What is said in passing, also as an account leaves; or the event another device took away, with what was typed in it. */
function Notice() {
  const toast = useApp((s) => s.toast);
  const lost = useApp((s) => s.lost);
  return (
    <Part quiet on={toast ?? lost}>
      {toast && (
        <Toast key={toast.id}>
          <span className="toast-text">{t(toast.text as never, toast.params)}</span>
          {(toast.undo || toast.back) && (
            <button
              type="button"
              onClick={() => {
                useApp.getState().undo(toast.undo);
                useApp.getState().clearToast();
              }}
            >
              {t("event.undo")}
            </button>
          )}
        </Toast>
      )}
      {/* No other notice takes its place for good: what was typed is nowhere else. */}
      {!toast && lost && (
        <div className="toast" role="status">
          <span className="toast-text">
            {lost.ev.title
              ? t("event.deletedElsewhere", { title: lost.ev.title })
              : t("event.deletedElsewhere.untitled")}
          </span>
          <button type="button" onClick={() => useApp.getState().keepLost()}>
            {t("event.keep")}
          </button>
          <button
            type="button"
            className="toast-close"
            title={t("event.close")}
            onClick={() => useApp.getState().forgetLost()}
          >
            <X size={16} />
          </button>
        </div>
      )}
    </Part>
  );
}

export function App() {
  useTheme();
  useNetwork();
  useCompact();
  useNotifications();
  useEventAsked();
  useTrayLabels();
  useFocusOnPress();
  const out = useApp((s) => s.source === "none");
  const compact = useApp((s) => s.compact);
  const touch = useTouch();
  const locale = useApp((s) => s.settings.locale);
  void locale; // re-render everything when the language changes
  if (!out) return <Calendar />;
  return (
    <div className={`app signed-out ${compact ? "compact" : ""} ${touch ? "touch" : ""}`}>
      <Part>
        <SignIn />
      </Part>
      <Notice />
    </div>
  );
}

/** The calendar of whoever is signed in. */
function Calendar() {
  useLeaveBehind();
  useExternalRefresh();
  useWhereRefresh();
  useShortcuts();
  useClickAway();
  useModifierClass();
  useContextMenuTrigger();
  const view = useApp((s) => s.view);
  const listed = useApp(weekIsList);
  const seq = useApp((s) => s.nav.seq);
  const scope = useApp((s) => s.scopePrompt);
  const where = useWhere((s) => s.open);
  const menuAt = useApp((s) => s.ctxMenu);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const compact = useApp((s) => s.compact);
  const touch = useTouch();
  const detailMode = useApp((s) => s.detailMode);
  const selectedId = useApp((s) => s.selectedId);
  const popoverId = useApp((s) => s.popoverId);
  const selectedIds = useApp((s) => s.selectedIds);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const paletteOpen = useApp((s) => s.paletteOpen);
  const helpOpen = useApp((s) => s.helpOpen);
  const schemaId = useApp((s) => s.schemaCalendarId);
  const locale = useApp((s) => s.settings.locale);
  void locale; // re-render everything when the language changes

  return (
    <div
      className={`app ${sidebarOpen ? "" : "no-sidebar"} ${detailMode === "panel" && selectedId ? "with-panel" : ""} ${compact ? "compact" : ""} ${touch ? "touch" : ""}`}
    >
      {sidebarOpen && (
        <Part>
          <Sidebar />
        </Part>
      )}
      {compact && sidebarOpen && (
        <div className="drawer-scrim" onClick={() => useApp.getState().toggleSidebar()} />
      )}
      {compact && !popoverId && !selectedIds.length && (
        <button type="button" className="fab" title={t("sidebar.newEvent")} onClick={newEventNow}>
          <Plus size={24} />
        </button>
      )}
      <main className="main">
        <Part>
          <TopBar />
        </Part>
        <div className="stage">
          {/* Another view, or other days, are drawn again by themselves. */}
          <Part on={`${view} ${seq}`}>
            {view === "month" ? <MonthView /> : listed ? <WeekList /> : <TimeGrid />}
          </Part>
          <Part quiet>
            <ServerNotice />
          </Part>
        </div>
      </main>
      <Part on={selectedId ?? popoverId} close={() => useApp.getState().clearSelection()}>
        <EventDetail />
      </Part>
      <Part on={where} close={() => useWhere.getState().show(null)}>
        <WhereDetail />
      </Part>
      <Part quiet on={menuAt}>
        <ContextMenu />
      </Part>
      <Part quiet on={selectedIds}>
        <SelectionBar />
      </Part>
      <Part on={scope} close={() => scope?.onCancel()}>
        <ScopeModal />
      </Part>
      {settingsOpen && (
        <Part close={() => useApp.getState().set({ settingsOpen: false })}>
          <SettingsModal />
        </Part>
      )}
      {schemaId && (
        <Part on={schemaId} close={() => useApp.getState().set({ schemaCalendarId: null })}>
          {isExternalCalendar(schemaId) ? (
            <ExternalProperties id={schemaId} />
          ) : (
            <SchemaEditor calendarId={schemaId} />
          )}
        </Part>
      )}
      {paletteOpen && (
        <Part close={() => useApp.getState().set({ paletteOpen: false })}>
          <Palette />
        </Part>
      )}
      {helpOpen && (
        <Part close={() => useApp.getState().set({ helpOpen: false })}>
          <HelpModal />
        </Part>
      )}
      <Notice />
    </div>
  );
}
