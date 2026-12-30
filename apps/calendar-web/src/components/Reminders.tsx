/** The reminders on screen: those for all calendars and the ones that are different, a calendar's own and an event's. */
import {
  type CalEvent,
  formatMinute,
  formatReminder,
  formatReminders,
  inheritedReminders,
  parseReminder,
  REMINDER_KINDS,
  REMINDER_PREFS,
  type Reminder,
  type ReminderKind,
  remindsApart,
  sameReminder,
  sortReminders,
} from "@boni/calendar";
import { Bell, Layers, Plus, X } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { isExternalCalendar } from "../external.ts";
import { t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { useNamed } from "./fields.tsx";
import { Menu } from "./Menu.tsx";
import { Setting } from "./Setting.tsx";

/** The reminders offered (docs/design-guide.md, Reminders). */
const PRESETS: Record<Reminder["kind"], Reminder[]> = {
  before: ["0m", "5m", "10m", "15m", "30m", "1h", "2h", "1d"].map(
    (s) => parseReminder(s) as Reminder,
  ),
  day: ["0d@09:00", "1d@09:00", "1d@18:00", "2d@09:00"].map((s) => parseReminder(s) as Reminder),
};

export function reminderLabel(r: Reminder, h24: boolean): string {
  const { locale } = useApp.getState().settings;
  if (r.kind === "day") {
    const time = formatMinute(r.at, h24, locale);
    if (r.days === 0) return t("reminders.sameDay", { time });
    if (r.days === 1) return t("reminders.dayBefore", { time });
    return t("reminders.daysBefore", { n: r.days, time });
  }
  const m = r.minutes;
  if (m === 0) return t("reminders.atStart");
  if (m % 1440 === 0)
    return m === 1440 ? t("reminders.day1") : t("reminders.days", { n: m / 1440 });
  if (m % 60 === 0) return t("reminders.hours", { n: m / 60 });
  return t("reminders.minutes", { n: m });
}

export function remindersSummary(list: readonly Reminder[], h24: boolean): string {
  return list.length === 0
    ? t("reminders.none")
    : sortReminders(list)
        .map((r) => reminderLabel(r, h24))
        .join(", ");
}

/** Whose reminders a list may follow, and how that is said. */
const FOLLOWS = {
  calendar: ["reminders.asCalendarShort", "reminders.asCalendar"],
  all: ["reminders.asAllShort", "reminders.asAll"],
} as const;

/**
 * A list of reminders of one kind: a button with the summary and a menu of the usual ones to switch
 * on and off. `inherit` adds the ones it may follow: an event its calendar's, a calendar those of all.
 */
export function RemindersPicker({
  kind,
  value,
  onChange,
  inherit,
  disabled,
  name,
}: {
  /** The name of its field, said before the reminders. */
  name: string;
  kind: Reminder["kind"];
  value: readonly Reminder[];
  onChange: (list: Reminder[] | null) => void;
  inherit?: { from: keyof typeof FOLLOWS; active: boolean; summary: string };
  disabled?: boolean;
}) {
  const h24 = useApp((s) => s.settings.h24);
  const [open, setOpen] = useState(false);
  const named = useNamed(name);
  const has = (r: Reminder) => value.some((x) => sameReminder(x, r));
  /** While it follows others none is ticked, so the first one chosen is alone: theirs are not its own to add to. */
  const toggle = (r: Reminder) => {
    const own = inherit?.active ? [] : value;
    const less = own.filter((x) => !sameReminder(x, r));
    onChange(sortReminders(less.length < own.length ? less : [...own, r]));
  };
  return (
    <div className="choice reminders-picker">
      {named.name}
      <button
        type="button"
        className="choice-btn"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        {...named.button}
        onClick={() => setOpen((o) => !o)}
      >
        {inherit?.active ? (
          <>
            <span>{t(FOLLOWS[inherit.from][0])}</span>
            <span className="muted small">{inherit.summary}</span>
          </>
        ) : (
          <span className={value.length === 0 ? "muted" : ""}>{remindersSummary(value, h24)}</span>
        )}
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="choice-menu">
        {inherit && (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={inherit.active}
            className="menu-item"
            onClick={() => {
              onChange(null);
              setOpen(false);
            }}
          >
            <span>{t(FOLLOWS[inherit.from][1], { summary: inherit.summary })}</span>
            {inherit.active && <span className="menu-tick">✓</span>}
          </button>
        )}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={value.length === 0 && !inherit?.active}
          className="menu-item"
          onClick={() => {
            onChange([]);
            setOpen(false);
          }}
        >
          <span>{t("reminders.none")}</span>
          {value.length === 0 && !inherit?.active && <span className="menu-tick">✓</span>}
        </button>
        <div className="menu-sep" />
        {PRESETS[kind].map((r) => (
          <button
            type="button"
            key={formatReminder(r)}
            role="menuitemcheckbox"
            aria-checked={!inherit?.active && has(r)}
            className="menu-item"
            onClick={() => toggle(r)}
          >
            <span>{reminderLabel(r, h24)}</span>
            {!inherit?.active && has(r) && <span className="menu-tick">✓</span>}
          </button>
        ))}
      </Menu>
    </div>
  );
}

const LISTS = [
  { kind: "timed", of: "before", name: "reminders.timed" },
  { kind: "allDay", of: "day", name: "reminders.allDay" },
] as const;

/** The two lists of a calendar, each its own or, on asking, as in all the calendars (task 380). */
export function CalendarReminders({
  id,
  name,
  onChange,
  disabled,
}: {
  id: string;
  name: string;
  onChange?: () => void;
  disabled?: boolean;
}) {
  const h24 = useApp((s) => s.settings.h24);
  useApp((s) => s.views);
  useApp((s) => s.settings);
  const app = useApp.getState();
  const d = app.remindersOf(id);
  const all = app.remindersForAll();
  const set = (kind: ReminderKind, list: Reminder[] | null) => {
    const others = (d.follows ?? []).filter((k) => k !== kind);
    onChange?.();
    void app.setCalendarReminders(id, {
      ...d,
      [kind]: list ?? all[kind],
      follows: list ? others : [...others, kind],
    });
  };
  return LISTS.map((l) => (
    <Setting key={l.kind} label={t(l.name)}>
      <RemindersPicker
        name={`${name}, ${t(l.name)}`}
        kind={l.of}
        value={d[l.kind]}
        inherit={{
          from: "all",
          active: !!d.follows?.includes(l.kind),
          summary: remindersSummary(all[l.kind], h24),
        }}
        disabled={disabled}
        onChange={(list) => set(l.kind, list)}
      />
    </Setting>
  ));
}

/** Settings → Reminders: those for all the calendars and, under them, only the calendars that are different (D-134). */
export function RemindersSettings() {
  const calendars = useApp((s) => s.data.calendars);
  useApp((s) => s.views);
  const settings = useApp((s) => s.settings);
  /** Those changed or added here: they stay in sight, also while they say the same as the rest. */
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const app = useApp.getState();
  const all = app.remindersForAll();
  /** A server from before the reminders for all: they would not reach the phone. */
  const old = settings.timedReminders === null;
  // The calendars a split made share their definition's: one line for all of them.
  const list = [
    ...new Map(
      calendars.map((c) => {
        const root = c.path?.[0];
        const id = root?.id ?? c.id;
        const locked = !!c.readOnly && !isExternalCalendar(c.id);
        return [id, { id, name: root?.name ?? c.name, color: root ? null : c.color, locked }];
      }),
    ).values(),
  ];
  const apart = (id: string) => touched.has(id) || remindsApart(app.remindersOf(id), all);
  const different = list.filter((c) => apart(c.id));
  const rest = list.filter((c) => !apart(c.id) && !c.locked);
  const touch = (id: string, on = true) =>
    setTouched((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <div className="reminder-settings">
      <p className="muted small section-hint">{t("reminders.hint")}</p>
      <div className="reminder-all">
        <div className="reminder-cal-name">
          <span>{t("reminders.all")}</span>
        </div>
        {LISTS.map((l) => (
          <Setting key={l.kind} label={t(l.name)} hint={old && t("reminders.oldServer")}>
            <RemindersPicker
              name={`${t("reminders.all")}, ${t(l.name)}`}
              kind={l.of}
              value={all[l.kind]}
              disabled={old}
              onChange={(v) =>
                app.setSettings({ [REMINDER_PREFS[l.kind]]: formatReminders(v ?? []) })
              }
            />
          </Setting>
        ))}
      </div>
      {different.length > 0 && <h4 className="reminder-apart">{t("reminders.apart")}</h4>}
      {different.map((c) => (
        <div
          key={c.id}
          className="reminder-cal"
          data-cal={c.id}
          data-boni-action="calendars.reminders"
        >
          <div className="reminder-cal-name">
            {c.color ? (
              <span className="swatch" style={{ "--c": c.color } as CSSProperties} />
            ) : (
              <Layers size={13} />
            )}
            <span>{c.name}</span>
            {!c.locked && (
              <button
                type="button"
                className="icon-btn"
                title={t("reminders.backToAll", { name: c.name })}
                onClick={() => {
                  touch(c.id, false);
                  void app.setCalendarReminders(c.id, { ...all, follows: [...REMINDER_KINDS] });
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <CalendarReminders
            id={c.id}
            name={c.name}
            disabled={c.locked}
            onChange={() => touch(c.id)}
          />
        </div>
      ))}
      {rest.length > 0 && (
        <div className="choice reminder-add">
          <button
            type="button"
            className="btn add"
            aria-haspopup="menu"
            aria-expanded={adding}
            onClick={() => setAdding((o) => !o)}
          >
            <Plus size={14} /> {t("reminders.addApart")}
          </button>
          <Menu open={adding} onClose={() => setAdding(false)} className="choice-menu">
            {rest.map((c) => (
              <button
                type="button"
                key={c.id}
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  touch(c.id);
                  setAdding(false);
                }}
              >
                {c.color ? (
                  <span className="swatch" style={{ "--c": c.color } as CSSProperties} />
                ) : (
                  <Layers size={13} />
                )}
                <span>{c.name}</span>
              </button>
            ))}
          </Menu>
        </div>
      )}
    </div>
  );
}

/** The detail's "Reminders" row: the event's own, or its calendar's ("As the calendar"). */
export function EventReminders({ ev, locked }: { ev: CalEvent; locked: boolean }) {
  const h24 = useApp((s) => s.settings.h24);
  useApp((s) => s.views);
  useApp((s) => s.settings.externals);
  const app = useApp.getState();
  const kind: Reminder["kind"] = ev.when.kind === "timed" ? "before" : "day";
  const fromCalendar = inheritedReminders(ev, app.remindersOf);
  const own = ev.reminders ?? null;
  return (
    <div className="prop-row">
      <span className="prop-icon">
        <Bell size={15} strokeWidth={1.8} />
      </span>
      <span className="prop-name">{t("event.reminders")}</span>
      <div className="prop-value">
        <RemindersPicker
          name={t("event.reminders")}
          kind={kind}
          value={own ?? fromCalendar}
          inherit={{
            from: "calendar",
            active: own === null,
            summary: remindersSummary(fromCalendar, h24),
          }}
          onChange={(list) => void app.setEventReminders(ev.id, list)}
          disabled={locked}
        />
      </div>
    </div>
  );
}
