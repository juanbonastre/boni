/** The time zone of an event in its detail: what its hours are told in, and the menu to give it another (D-141). */
import { type CalEvent, civilFromDays, gmtLabel, systemTimeZone, toLocal } from "@boni/calendar";
import { Globe } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { dayText } from "../dateText.ts";
import { eventHours } from "../eventName.ts";
import { useTouch } from "../hooks.ts";
import { t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { findZones, otherClock, TIMEZONES, zoneName } from "../zones.ts";
import { useNamed } from "./fields.tsx";
import { Menu } from "./Menu.tsx";

export function ZonePicker({ ev }: { ev: CalEvent }) {
  const { tz, secondTz, locale } = useApp((s) => s.settings);
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const touch = useTouch();
  const named = useNamed(t("event.timezone"));
  // The menu goes to its chosen line; where there is a keyboard, one types at once.
  useLayoutEffect(() => {
    if (open && !touch) search.current?.focus({ preventScroll: true });
  }, [open, touch]);
  if (ev.when.kind !== "timed") return null;
  const { start, tz: shown } = ev.when;
  const offered = [ev.zone, systemTimeZone(), secondTz, ...TIMEZONES];
  const found = typed.trim()
    ? findZones(typed, locale)
    : [...new Set(offered)].filter((z): z is string => !!z && (z !== tz || z === ev.zone));
  const close = () => {
    setOpen(false);
    setTyped("");
  };
  const pick = (zone: string | null) => {
    close();
    void useApp.getState().setEventZone(ev.id, zone);
  };
  const line = (zone: string, label: string, own: string | null) => {
    const on = own === null ? !ev.zone : ev.zone === own;
    return (
      <button
        key={own ?? "none"}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        className="menu-item"
        onClick={() => (on ? close() : pick(own))}
      >
        <span className="grow">{label}</span>
        <span className="muted small">{gmtLabel(start, zone)}</span>
        {on && <span className="menu-tick">✓</span>}
      </button>
    );
  };
  return (
    <div className="zone-picker">
      {named.name}
      <button
        type="button"
        className={`tz-chip ${ev.zone ? "own" : ""}`}
        title={t("event.timezone")}
        aria-haspopup="menu"
        aria-expanded={open}
        {...named.button}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Globe size={12} />
        <span className="tz-name">{zoneName(shown, locale)}</span>
        <span className="tz-gmt">{gmtLabel(start, shown)}</span>
      </button>
      <Menu open={open} onClose={close} className="zone-menu">
        <input
          ref={search}
          className="field-input"
          type="text"
          value={typed}
          placeholder={t("event.zoneSearch")}
          aria-label={t("event.zoneSearch")}
          maxLength={60}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            const [first] = found;
            if (e.key === "Enter" && !e.nativeEvent.isComposing && typed.trim() && first) {
              e.preventDefault();
              pick(first);
            }
          }}
        />
        <div className="zone-lines">
          {!typed.trim() && line(tz, t("event.zoneYours", { zone: zoneName(tz, locale) }), null)}
          {found.map((z) => line(z, zoneName(z, locale), z))}
          {found.length === 0 && <p className="menu-note muted">{t("event.zoneNone")}</p>}
        </div>
      </Menu>
    </div>
  );
}

/** «En Madrid: sáb 20 dic, 0:00–2:00»: when an event with its own zone is for whoever looks. */
export function HereLine({ ev }: { ev: CalEvent }) {
  const seen = useApp((s) => s.getEvent)(ev.id);
  const { tz, h24, locale } = useApp((s) => s.settings);
  if (!seen || !otherClock(seen) || seen.when.kind !== "timed") return null;
  const { day } = toLocal(seen.when.start, tz);
  return (
    <div className="when-row here-line muted small">
      {t("event.zoneHere", {
        zone: zoneName(tz, locale),
        day: dayText(day, locale, civilFromDays(useApp.getState().today()).y, { bare: true }),
        hours: eventHours(seen, h24, locale),
      })}
    </div>
  );
}
