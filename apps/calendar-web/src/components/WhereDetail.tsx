/**
 * Where he was, in the calendar (docs/datos.md §6.5): the lane at the left of a day with its stays and trips, and the
 * box one of them opens: naming its place, and making an event of it.
 */
import { type CivilDay, civilFromDays, formatMinute, type Locale, toLocal } from "@boni/calendar";
import { type KeyboardEvent, useId, useState } from "react";
import { dayText } from "../dateText.ts";
import { type Key, t } from "../i18n.ts";
import { RemoteError } from "../remote.ts";
import { remoteNow, useApp } from "../store.ts";
import { useViewport } from "../ViewportContext.tsx";
import { type Stretch, useWhere, type WhereBar } from "../where.ts";
import { Modal } from "./Modals.tsx";

const km = (metres: number, locale: Locale) =>
  t("where.km", {
    n: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(metres / 1000),
  });
/** What it is called: its place's name, or what it is. */
const nameOf = (s: Stretch, locale: Locale) =>
  s.kind === "trip" ? `${t("where.trip")} · ${km(s.metres, locale)}` : (s.place ?? t("where.stay"));
function hoursOf(s: Stretch, tz: string, h24: boolean, locale: Locale, key: Key): string {
  const at = (ms: number) => formatMinute(toLocal(ms, tz).minute, h24, locale);
  return t(key, { what: nameOf(s, locale), from: at(s.from), to: at(s.to) });
}

/** One Tab stop for each day in view, and the arrows from one bar to another. */
export function WhereLane(p: {
  bars: readonly WhereBar[];
  day: CivilDay;
  named: boolean;
  h24: boolean;
  locale: Locale;
  inView: boolean;
}) {
  const tz = useApp((s) => s.settings.tz);
  const vp = useViewport();
  const move = (e: KeyboardEvent<HTMLButtonElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    const all = [...(e.currentTarget.parentElement?.children ?? [])] as HTMLElement[];
    all[all.indexOf(e.currentTarget) + step]?.focus();
  };
  return (
    <div className="where-lane">
      {p.bars.map((b, i) => {
        const { s } = b;
        const label = hoursOf(s, tz, p.h24, p.locale, s.open ? "where.labelOpen" : "where.label");
        return (
          <button
            key={s.id}
            type="button"
            className={`where-bar ${s.kind} ${s.place ? "named" : ""}`}
            tabIndex={p.inView && i === 0 ? 0 : -1}
            aria-label={label}
            title={label}
            style={{
              top: `${(b.start / 1440) * 100}%`,
              height: `calc(${((b.end - b.start) / 1440) * 100}% - 1px)`,
            }}
            // With the keyboard, also one of another hour comes into view.
            onFocus={(e) => {
              if (e.target.matches(":focus-visible") && !vp.showsSpan(b.start, b.end))
                vp.reveal(b.start, false);
            }}
            onKeyDown={move}
            onClick={() => useWhere.getState().show(s)}
          >
            {p.named && <span className="where-name">{nameOf(s, p.locale)}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function WhereDetail() {
  const s = useWhere((x) => x.open);
  return s && <Detail key={s.id} s={s} />;
}

/** What went wrong, in a toast; the rest of the box stays as it was typed. */
const said = (e: unknown) =>
  useApp
    .getState()
    .showToast(e instanceof RemoteError && e.status === 404 ? "where.gone" : "where.failed");
const reload = () => {
  const { win, settings } = useApp.getState();
  return useWhere.getState().load(remoteNow(), win, settings.tz);
};

function Detail({ s }: { s: Stretch }) {
  const { tz, h24, locale } = useApp((x) => x.settings);
  const calendars = useApp((x) => x.data.calendars).filter((c) => !c.readOnly);
  const close = () => useWhere.getState().show(null);
  const [name, setName] = useState(s.place ?? "");
  const [title, setTitle] = useState(s.place ?? "");
  const [calendar, setCalendar] = useState(
    () => (calendars.find((c) => c.visible) ?? calendars[0])?.id ?? "",
  );
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), title: useId(), calendar: useId() };
  const day = toLocal(s.from, tz).day;
  const at = s.lat === null || s.lon === null ? null : { lat: s.lat, lon: s.lon };
  const run = async (f: () => Promise<Key>) => {
    setBusy(true);
    try {
      const done = await f();
      useApp.getState().showToast(done);
      close();
      void reload();
    } catch (e) {
      said(e);
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      const r = remoteNow();
      if (!r || !at) throw new Error("no server");
      await r.namePlace(s.series, at, name.trim());
      return name.trim() ? "where.named" : "where.forgotten";
    });
  const make = () =>
    run(async () => {
      const r = remoteNow();
      if (!r) throw new Error("no server");
      await r.promote(s.series, { from: s.from, to: s.to, title: title.trim(), calendar });
      return "where.made";
    });
  const heading = nameOf(s, locale);
  return (
    <Modal title={heading} onClose={close} small>
      <p className="muted where-at">
        {[
          dayText(day, locale, civilFromDays(useApp.getState().today()).y),
          hoursOf(s, tz, h24, locale, s.open ? "where.now" : "where.hours"),
          s.kind === "stay" &&
            !s.place &&
            at &&
            t("where.at", { at: `${at.lat.toFixed(4)}, ${at.lon.toFixed(4)}` }),
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {s.kind === "stay" && at && (
        <form
          className="where-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() !== (s.place ?? "")) void save();
          }}
        >
          <label htmlFor={ids.name}>
            {t("where.placeName")}
            <input
              id={ids.name}
              className="field-input"
              value={name}
              maxLength={120}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <small className="muted">{t("where.placeHint")}</small>
          <button type="submit" className="btn" disabled={busy || name.trim() === (s.place ?? "")}>
            {t("where.save")}
          </button>
        </form>
      )}
      {!s.open && calendars.length > 0 && (
        <form
          className="where-form"
          aria-label={t("where.toEvent")}
          onSubmit={(e) => {
            e.preventDefault();
            if (title.trim()) void make();
          }}
        >
          <strong>{t("where.toEvent")}</strong>
          <label htmlFor={ids.title}>
            {t("where.eventTitle")}
            <input
              id={ids.title}
              className="field-input"
              value={title}
              maxLength={500}
              disabled={busy}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label htmlFor={ids.calendar}>
            {t("where.calendar")}
            <select
              id={ids.calendar}
              className="select"
              value={calendar}
              disabled={busy}
              onChange={(e) => setCalendar(e.target.value)}
            >
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy || !title.trim()}>
            {t("where.make")}
          </button>
        </form>
      )}
    </Modal>
  );
}
