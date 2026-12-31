import {
  type CalEvent,
  type CivilDay,
  daySegments,
  formatMinute,
  isProposalId,
  timedSpan,
} from "@boni/calendar";
import {
  Bell,
  CalendarDays,
  Check,
  CheckSquare,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Inbox,
  Maximize2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Square,
  SquareDashedMousePointer,
  Trash2,
} from "lucide-react";
import {
  type CSSProperties,
  type ReactNode,
  type MouseEvent as RME,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { COLORS, colorName } from "../colors.ts";
import { isExternalCalendar } from "../external.ts";
import { appRect, eventTarget, findInApp, keyTarget, onKeys } from "../host.ts";
import { t } from "../i18n.ts";
import { type CtxTarget, useApp } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";
import { statusText } from "./ExternalSettings.tsx";
import { openByKeys } from "./useEventKeys.ts";
import { focusMenu, useMenuKeys } from "./useMenuKeys.ts";
import { lastPointerWasTouch } from "./useTouch.ts";

/** Opens the right-click menu for events, empty grid space, month cells and calendars. */
export function useContextMenuTrigger() {
  const vp = useViewport();
  useEffect(() => {
    const onContext = (e: MouseEvent) => {
      // The browser's own long-press menu: the touch gestures open ours (only if the finger did not drag).
      if (e.isTrusted && lastPointerWasTouch()) {
        e.preventDefault();
        return;
      }
      const el = eventTarget(e);
      if (!el) return;
      if (el.closest("input, textarea, select, .popover, .scrim, .menu, .ctx")) return;
      // The box of the events without room has one menu, its list.
      const crowd = el.closest<HTMLElement>(".ev-crowd");
      if (crowd) {
        e.preventDefault();
        return crowd.click();
      }
      const app = useApp.getState();
      let target: CtxTarget | null = null;

      const ev = el.closest<HTMLElement>(
        ".ev[data-id], .bar[data-id], .mchip[data-id], .wl-ev[data-id]",
      );
      const cal = el.closest<HTMLElement>(".cal-row[data-cal]");
      const col = el.closest<HTMLElement>(".col[data-day]");
      const cell = el.closest<HTMLElement>(".mcell[data-day]");
      const listed = el.closest<HTMLElement>(".wl-day[data-day]");
      if (ev?.dataset.id) {
        target = { kind: "event", id: ev.dataset.id };
        const keep = app.selectedIds.includes(ev.dataset.id) && app.selectedIds.length > 1;
        if (!keep) app.select(ev.dataset.id, false);
      } else if (cal?.dataset.cal) {
        target = { kind: "calendar", id: cal.dataset.cal };
      } else if (col?.dataset.day) {
        const body = findInApp(".body")?.getBoundingClientRect();
        const snap = app.settings.snap;
        const raw = body ? ((vp.scrollY + (e.clientY - body.top)) / vp.hh) * 60 : 540;
        const minute = Math.min(1440 - snap, Math.max(0, Math.floor(raw / snap) * snap));
        target = { kind: "slot", day: Number(col.dataset.day), minute };
      } else if (cell?.dataset.day) {
        target = { kind: "slot", day: Number(cell.dataset.day), minute: null };
      } else if (listed?.dataset.day) {
        // The list has no hours to point at: the one an event gets that stops lasting the whole day.
        target = { kind: "slot", day: Number(listed.dataset.day), minute: 9 * 60 };
      }
      let at = { x: e.clientX, y: e.clientY };
      // The menu key or Shift+F10, with an event selected and the focus elsewhere: that event's.
      // From the page itself, with no focus, Chrome says that it is the mouse's, with no button.
      const byKey = (e as PointerEvent).pointerType === "" || e.button === -1;
      const chosen = byKey && !target ? selectedOnScreen(app.selectedIds) : null;
      if (chosen?.dataset.id) {
        target = { kind: "event", id: chosen.dataset.id };
        const r = chosen.getBoundingClientRect();
        at = { x: r.left + 12, y: r.top + Math.min(r.height, 24) };
      }
      if (!target) return;
      e.preventDefault();
      app.set({ popoverId: null, ctxMenu: { ...at, target } });
    };
    // Only right clicks inside the app: around it (another host) the native menu stays.
    const target = keyTarget();
    const h = onContext as EventListener;
    target.addEventListener("contextmenu", h);
    return () => target.removeEventListener("contextmenu", h);
  }, [vp]);
}

/** The first selected event painted, whichever view it is in. */
function selectedOnScreen(ids: string[]): HTMLElement | null {
  for (const id of ids) {
    const el = findInApp(`:is(.ev, .bar, .mchip, .wl-ev)[data-id="${CSS.escape(id)}"]`);
    if (el) return el;
  }
  return null;
}

export function ContextMenu() {
  const menu = useApp((s) => s.ctxMenu);
  const close = () => useApp.getState().set({ ctxMenu: null });
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const onKeyDown = useMenuKeys(ref, menu !== null, close);

  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => {
      if (!eventTarget(e)?.closest(".ctx")) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("pointerdown", down, true);
    const offKeys = onKeys(key, true);
    window.addEventListener("wheel", close, { passive: true });
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      offKeys();
      window.removeEventListener("wheel", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) {
      setPos(null);
      return;
    }
    const el = ref.current;
    const w = el?.offsetWidth ?? 240;
    const h = el?.offsetHeight ?? 200;
    // The menu is placed inside the app's box (its containing block), in coordinates relative to it.
    const box = appRect();
    setPos({
      left: Math.max(8, Math.min(menu.x - box.left, box.right - box.left - w - 8)),
      top: Math.max(8, Math.min(menu.y - box.top, box.bottom - box.top - h - 8)),
    });
    // With a finger the calendars to move to open inside the menu, which grows.
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setPos(
        (p) =>
          p && {
            ...p,
            top: Math.max(8, Math.min(p.top, box.bottom - box.top - el.offsetHeight - 8)),
          },
      ),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, [menu]);

  if (!menu) return null;
  const flip = menu.x > appRect().right - 520;
  return (
    <div
      ref={ref}
      className={`ctx ${flip ? "flip" : ""} ${menu.target.kind === "crowd" ? "list" : ""}`}
      role="menu"
      onKeyDown={onKeyDown}
      style={{
        left: pos?.left ?? menu.x,
        top: pos?.top ?? menu.y,
        visibility: pos ? "visible" : "hidden",
      }}
    >
      {menu.target.kind === "event" && <EventItems id={menu.target.id} close={close} />}
      {menu.target.kind === "slot" && (
        <SlotItems day={menu.target.day} minute={menu.target.minute} close={close} />
      )}
      {menu.target.kind === "crowd" && (
        <CrowdItems ids={menu.target.ids} day={menu.target.day} close={close} />
      )}
      {menu.target.kind === "calendar" && <CalendarItems id={menu.target.id} close={close} />}
    </div>
  );
}

function Item({
  icon,
  children,
  onClick,
  danger = false,
  disabled = false,
  hint,
  checked,
  opens,
}: {
  icon?: ReactNode;
  children: ReactNode;
  onClick?: (e: RME<HTMLElement>) => void;
  danger?: boolean;
  disabled?: boolean;
  hint?: string;
  /** One of several of which only one is chosen. */
  checked?: boolean;
  /** It opens a menu of its own, open or not now. */
  opens?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: `checked` goes only with the role that takes it
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      aria-haspopup={opens === undefined ? undefined : "menu"}
      aria-expanded={opens}
      className={`menu-item ${danger ? "danger" : ""}`}
      disabled={disabled}
      onClick={onClick}
    >
      <span className="ctx-icon">{icon}</span>
      {children}
      {hint && <kbd>{hint}</kbd>}
      {checked && <Check size={14} className="menu-tick" />}
    </button>
  );
}

/** The events a «+N» of the grid stands for, one under another in the order of the day; a press opens one. */
function CrowdItems({ ids, day, close }: { ids: string[]; day: CivilDay; close: () => void }) {
  const events = useApp((s) => s.expanded());
  const calendars = useApp((s) => s.data.calendars);
  const { h24, locale } = useApp((s) => s.settings);
  const start = (e: CalEvent) => daySegments(e).find((x) => x.day === day)?.start ?? 0;
  const list = events
    .filter((e) => ids.includes(e.id))
    .map((e) => ({ e, at: start(e) }))
    .sort((a, b) => a.at - b.at || a.e.title.localeCompare(b.e.title, locale, { numeric: true }));
  const color = new Map(calendars.map((c) => [c.id, c.color]));
  return (
    <>
      {list.map(({ e, at }) => (
        <Item
          key={e.id}
          icon={
            <span
              className="swatch sm"
              style={{ "--c": color.get(e.calendarId) } as CSSProperties}
            />
          }
          onClick={(click) => {
            close();
            const s = useApp.getState();
            // From the keyboard the detail takes the focus, as from an event of the grid.
            if (click.detail === 0) openByKeys(e.id);
            else s.clickSelect(e.id, { ctrl: false, shift: false });
          }}
        >
          {e.when.kind === "timed" && (
            <span className="ctx-time">{formatMinute(at, h24, locale)}</span>
          )}
          <span className="grow ctx-title">{e.title || t("event.untitled")}</span>
        </Item>
      ))}
    </>
  );
}

function EventItems({ id, close }: { id: string; close: () => void }) {
  const events = useApp((s) => s.expanded());
  const calendars = useApp((s) => s.data.calendars);
  const selectedIds = useApp((s) => s.selectedIds);
  const compact = useApp((s) => s.compact);
  const [sub, setSub] = useState(false);
  const subRef = useRef<HTMLDivElement>(null);
  /** Opened from the keyboard, the calendars take the focus. */
  const byKey = useRef(false);
  useLayoutEffect(() => {
    if (!byKey.current) return;
    byKey.current = false;
    focusMenu(subRef.current);
  });
  // Right-clicking one of several selected events acts on the whole selection.
  const ids = selectedIds.includes(id) && selectedIds.length > 1 ? selectedIds : [id];
  const multi = ids.length > 1;
  const targets = events.filter((e) => ids.includes(e.id));
  const ev = events.find((e) => e.id === id);
  if (!ev || targets.length === 0) return null;
  const cal = calendars.find((c) => c.id === ev.calendarId);
  const locked = targets.some(
    (e) => calendars.find((c) => c.id === e.calendarId)?.readOnly === true,
  );
  const canTask = targets.every((e) => useApp.getState().supportsTasks(e.calendarId));
  const canEvent = targets.every((e) => useApp.getState().supportsEvents(e.calendarId));
  // Each line says how many it changes, not how many are selected.
  const tasks = targets.filter((e) => e.isTask);
  const plain = targets.filter((e) => !e.isTask);
  const open = tasks.filter((e) => !e.done);
  const count = (n: number) => (multi ? ` (${n})` : "");
  const suffix = count(ids.length);
  const of = (list: CalEvent[]) => list.map((e) => e.id);
  const app = useApp.getState();
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  // A proposal is looked at here and decided in Boni: nothing else can be done with it.
  if (isProposalId(id))
    return (
      <>
        <Item icon={<Maximize2 size={14} />} onClick={run(() => app.select(id, true))}>
          {t("ctx.open")}
        </Item>
        {app.canOpenInbox() && (
          <Item icon={<Inbox size={14} />} onClick={run(() => app.openInbox(id))}>
            {t("event.openInbox")}
          </Item>
        )}
      </>
    );
  return (
    <>
      {!multi && (
        <>
          <Item icon={<Maximize2 size={14} />} onClick={run(() => app.select(id, true))}>
            {t("ctx.open")}
          </Item>
          {(compact || lastPointerWasTouch()) && !locked && (
            <Item icon={<SquareDashedMousePointer size={14} />} onClick={run(() => app.pick(id))}>
              {t("ctx.select")}
            </Item>
          )}
          <div className="menu-sep" />
        </>
      )}
      {!multi && app.noteOfEvent(id) && (
        <Item icon={<ExternalLink size={14} />} onClick={run(() => void app.openNote(id))}>
          {t("event.openInBoni")}
        </Item>
      )}
      {canTask && tasks.length > 0 && (
        <Item
          icon={open.length ? <CheckSquare size={14} /> : <Square size={14} />}
          disabled={locked}
          onClick={run(() =>
            app.editEvents(of(open.length ? open : tasks), { done: open.length > 0 }),
          )}
        >
          {open.length
            ? t("ctx.markDone") + count(open.length)
            : t("ctx.markUndone") + count(tasks.length)}
        </Item>
      )}
      {canTask && (plain.length > 0 || canEvent) && (
        <Item
          icon={<CalendarDays size={14} />}
          disabled={locked}
          onClick={run(() =>
            plain.length
              ? app.editEvents(of(plain), { isTask: true })
              : app.editEvents(ids, { isTask: false, done: false }),
          )}
        >
          {plain.length ? t("ctx.makeTask") + count(plain.length) : t("ctx.makeEvent") + suffix}
        </Item>
      )}
      <Item
        icon={<Copy size={14} />}
        disabled={locked}
        onClick={run(() => {
          const copies = app.duplicateEvents(ids);
          if (copies.length === 1 && copies[0]) app.select(copies[0], true);
        })}
      >
        {t("ctx.duplicate") + suffix}
      </Item>
      <div
        className="ctx-sub-wrap"
        onMouseEnter={() => setSub(true)}
        onMouseLeave={() => setSub(false)}
      >
        <Item
          icon={<span className="swatch sm" style={{ "--c": cal?.color } as CSSProperties} />}
          disabled={locked}
          opens={sub}
          onClick={(e) => {
            setSub(true);
            byKey.current = e.detail === 0;
          }}
        >
          <span className="grow">{t("ctx.moveTo") + suffix}</span>
          <ChevronRight size={14} />
        </Item>
        {sub && !locked && (
          <div ref={subRef} className="ctx-sub" role="menu">
            {calendars
              .filter((c) => !c.readOnly)
              .map((c) => (
                <Item
                  key={c.id}
                  icon={<span className="swatch sm" style={{ "--c": c.color } as CSSProperties} />}
                  onClick={run(() => app.editEvents(ids, { calendarId: c.id }))}
                  checked={targets.every((e) => e.calendarId === c.id)}
                >
                  {c.name}
                </Item>
              ))}
          </div>
        )}
      </div>
      <div className="menu-sep" />
      <Item
        icon={<Trash2 size={14} />}
        danger
        disabled={locked}
        onClick={run(() => app.removeEvents(ids))}
        hint={t("ctx.deleteKey")}
      >
        {t("ctx.delete") + suffix}
      </Item>
      {locked && <div className="ctx-note">{t("ctx.readOnly")}</div>}
    </>
  );
}

function SlotItems({
  day,
  minute,
  close,
}: {
  day: number;
  minute: number | null;
  close: () => void;
}) {
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  const app = useApp.getState();
  const tz = app.settings.tz;
  return (
    <>
      {minute !== null && (
        <Item
          icon={<Plus size={14} />}
          onClick={run(() => {
            const dur = app.settings.defaultDuration;
            const id = app.addEvent({
              when: timedSpan({ day, minute }, { day, minute: Math.min(1440, minute + dur) }, tz),
            });
            app.select(id, true);
          })}
        >
          {t("ctx.newHere")}
        </Item>
      )}
      <Item
        icon={<CalendarDays size={14} />}
        onClick={run(() => {
          const id = app.addEvent({ when: { kind: "allday", startDay: day, endDay: day } });
          app.select(id, true);
        })}
      >
        {t("ctx.newAllDay")}
      </Item>
      <div className="menu-sep" />
      <Item onClick={run(() => app.goToday())} hint="T">
        {t("ctx.goToday")}
      </Item>
    </>
  );
}

function CalendarItems({ id, close }: { id: string; close: () => void }) {
  const cal = useApp((s) => s.data.calendars.find((c) => c.id === id));
  const all = useApp((s) => s.data.calendars);
  if (!cal) return null;
  const app = useApp.getState();
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  const onlyThis = all.every((c) => c.visible === (c.id === id));
  const hidden = all.filter((c) => !c.visible && c.id !== id).length;
  return (
    <>
      <Item
        icon={cal.visible ? <EyeOff size={14} /> : <Eye size={14} />}
        onClick={run(() => app.toggleCalendar(id))}
      >
        {cal.visible ? t("ctx.hideCal") : t("ctx.showCal")}
      </Item>
      {!onlyThis && (
        <Item icon={<Eye size={14} />} onClick={run(() => app.showOnlyCalendar(id))}>
          {t("ctx.onlyThis")}
        </Item>
      )}
      {hidden > 0 && (
        <Item icon={<Eye size={14} />} onClick={run(() => app.showAllCalendars())}>
          {t("ctx.showAll")}
        </Item>
      )}
      <Item
        icon={<SlidersHorizontal size={14} />}
        onClick={run(() => app.set({ schemaCalendarId: id }))}
      >
        {t("ctx.properties")}
      </Item>
      {(!cal.readOnly || isExternalCalendar(id)) && (
        <Item
          icon={<Bell size={14} />}
          onClick={run(() =>
            // Those of the calendars a split made are the definition's.
            app.set({ schemaCalendarId: cal.path?.[0]?.id ?? id, schemaFocus: "reminders" }),
          )}
        >
          {t("ctx.reminders")}
        </Item>
      )}
      {isExternalCalendar(id) && (
        <>
          <Item icon={<RefreshCw size={14} />} onClick={run(() => app.loadExternal(id))}>
            {t("ctx.refresh")}
          </Item>
          <div className="ctx-status">
            {statusText(app.external.status[id], app.settings.locale, app.settings.tz)}
          </div>
        </>
      )}
      {!cal.readOnly && (
        <>
          <div className="menu-sep" />
          <div className="ctx-colors" role="group" aria-label={t("ctx.color")}>
            {COLORS.map((c) => (
              <button
                type="button"
                key={c}
                aria-label={colorName(c)}
                aria-pressed={c === cal.color}
                className={`swatch pick ${c === cal.color ? "on" : ""}`}
                style={{ "--c": c } as CSSProperties}
                onClick={run(() => app.updateCalendar(id, { color: c }))}
              />
            ))}
          </div>
        </>
      )}
    </>
  );
}
