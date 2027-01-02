/**
 * «Cuándo estás libre» (docs/datos.md §12.2, DT-55): some days, the text with his free hours, which he reads whole, may
 * change and sends himself, and under it what only he is told. The server works it out (free.ts); the hours, days
 * and calendars it goes by are kept for the next time and for the conversation. Opened from «Hoy», on any device.
 */
import { isoToDay, type Locale, weekday, weekdayNames } from "@boni/calendar";
import { addDays } from "@boni/views";
import { CalendarClock } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FreePrefs, FreeTimeView } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone, today } from "../core/clock.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { agentApi, toast, used, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { Disclosure, Loading } from "./Disclosure.tsx";
import { LoadFailed, whyNotLoaded } from "./LoadFailed.tsx";
import { Part } from "./Part.tsx";
import { SendText } from "./SendText.tsx";

/** The way in, with its window. */
export function FreeButton({ className }: { className: string }) {
  const t = useStore((s) => s.t);
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <button
        type="button"
        className={className}
        data-boni-action="calendar.free"
        onClick={() => {
          used("over.free_time");
          setOpen(true);
        }}
      >
        <CalendarClock size={15} strokeWidth={1.8} />
        <span className="btn-text">{t("free.title")}</span>
      </button>
      {open && (
        <Part look="over" close={close}>
          <FreeTime onClose={close} />
        </Part>
      )}
    </>
  );
}

const SPANS = ["this", "next", "other"] as const;
type Span = (typeof SPANS)[number];
/** What is left of this week, or the next one whole, Monday to Sunday. */
function week(which: "this" | "next"): { from: string; to: string } {
  const day = today();
  const sunday = addDays(day, (7 - weekday(isoToDay(day) ?? 0)) % 7);
  return which === "this"
    ? { from: day, to: sunday }
    : { from: addDays(sunday, 1), to: addDays(sunday, 7) };
}
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
const LENGTHS = [15, 30, 60, 90, 120, 180, 240];
/** Monday first; Sunday is 0. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

function FreeTime({ onClose }: { onClose: () => void }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [span, setSpan] = useState<Span>("this");
  const [days, setDays] = useState(() => week("this"));
  const [view, setView] = useState<FreeTimeView | null>(null);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState<NotLoaded | "old" | "days" | null>(null);
  /** The last question asked: an answer to one before says nothing any more. */
  const asked = useRef(0);
  const [busy, setBusy] = useState(true);
  /** The change being saved: the next one waits for it, so what is asked after has them all. */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const show = (got: FreeTimeView) => {
    setView(got);
    setText(got.text);
    setFailed(null);
  };
  const get = () => agentApi.free({ ...days, tz: deviceZone() });
  const load = async () => {
    const mine = ++asked.current;
    const newest = () => mine === asked.current;
    setBusy(true);
    try {
      const got = await get();
      if (newest()) show(got);
    } catch (e) {
      const code = e instanceof ApiError ? e.status : 0;
      if (newest()) setFailed(code === 404 ? "old" : code === 400 ? "days" : failedOf(e));
    } finally {
      if (newest()) setBusy(false);
    }
  };
  const choose = async (change: Partial<FreePrefs>) => {
    const had = view;
    if (!had) return;
    const mine = ++asked.current;
    const newest = () => mine === asked.current;
    setBusy(true);
    setView({ ...had, prefs: { ...had.prefs, ...change } });
    const put = saving.current.then(() => agentApi.setFree(change));
    saving.current = put.catch(() => undefined);
    try {
      await put;
    } catch (e) {
      const why = failedOf(e);
      toast(
        e instanceof ApiError && e.status === 400
          ? t("free.noHours")
          : why.why === "error"
            ? t("decisions.failed")
            : whyNotLoaded(t, why),
      );
      // Its answer may be what was lost, and one before it may have been kept: the server says what it has.
      const now = newest() ? await get().catch(() => null) : null;
      if (!newest()) return;
      // With the same hours as before, what he wrote in the text stays.
      if (now && now.text !== had.text) show(now);
      else setView(now ?? had);
      setBusy(false);
      return;
    }
    if (newest()) await load();
  };
  useEffect(() => {
    void load();
  }, [days]);
  const pick = (s: Span) => {
    if (s === span) return;
    setSpan(s);
    if (s !== "other") setDays(week(s));
  };
  const day = (which: "from" | "to", label: string) => (
    <label className="inline-field">
      <span className="field-label">{label}</span>
      <input
        type="date"
        className="input date"
        min={which === "from" ? today() : days.from}
        value={days[which]}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          setDays((d) =>
            which === "from" ? { from: v, to: d.to < v ? v : d.to } : { ...d, to: v },
          );
        }}
      />
    </label>
  );
  return (
    <Modal label={t("free.title")} title={t("free.title")} onClose={onClose} className="free">
      <div className="modal-body">
        <fieldset className="segmented" aria-label={t("free.when")}>
          {SPANS.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={span === s}
              className={span === s ? "on" : ""}
              onClick={() => pick(s)}
            >
              {t(`free.span.${s}`)}
            </button>
          ))}
        </fieldset>
        {span === "other" && (
          <div className="free-days">
            {day("from", t("free.from"))}
            {day("to", t("free.to"))}
          </div>
        )}
        {failed === "old" ? (
          <p className="muted small">{t("offline.old")}</p>
        ) : failed === "days" ? (
          <p className="muted small" role="status">
            {t("free.badDays")}
          </p>
        ) : failed ? (
          <LoadFailed failed={failed} again={load} />
        ) : !view ? (
          <Loading />
        ) : (
          <>
            <textarea
              className="input free-text"
              aria-label={t("free.text")}
              aria-busy={busy}
              rows={Math.min(12, Math.max(3, text.split("\n").length + 1))}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {view.aside.length > 0 && (
              <div className="free-aside" role="note">
                <span className="field-label">{t("free.aside")}</span>
                <ul>
                  {view.aside.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        {view && <Choices view={view} lang={lang} change={(c) => void choose(c)} />}
      </div>
      <div className="modal-actions">
        <SendText text={failed || busy ? "" : text} />
      </div>
    </Modal>
  );
}

/** The hours, days and calendars it goes by, folded with what they are now. */
function Choices({
  view,
  lang,
  change,
}: {
  view: FreeTimeView;
  lang: Locale;
  change: (c: Partial<FreePrefs>) => void;
}) {
  const t = useStore((s) => s.t);
  const { prefs: p, calendars } = view;
  const out = calendars.filter((c) => p.without.includes(c.id)).length;
  const hour = (which: "start" | "end", label: string) => (
    <label className="inline-field">
      <span className="field-label">{label}</span>
      <select
        className="input auto-width"
        value={p[which]}
        onChange={(e) => change({ [which]: e.target.value })}
      >
        {[...new Set([...HOURS, p[which]])]
          .sort((a, b) =>
            // As an end, midnight is the last one.
            which === "end"
              ? Number(a === "00:00") - Number(b === "00:00") || (a < b ? -1 : 1)
              : a < b
                ? -1
                : 1,
          )
          .map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
      </select>
    </label>
  );
  return (
    <Disclosure
      title={t("free.choices")}
      summary={`${p.start}–${p.end}${out ? ` · ${t(out === 1 ? "free.outOne" : "free.out", { n: out })}` : ""}`}
    >
      <div className="free-days">
        {hour("start", t("free.start"))}
        {hour("end", t("free.end"))}
        <label className="inline-field">
          <span className="field-label">{t("free.min")}</span>
          <select
            className="input auto-width"
            value={p.min}
            onChange={(e) => change({ min: Number(e.target.value) })}
          >
            {[...new Set([...LENGTHS, p.min])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={m}>
                  {m % 60 ? t("free.minutes", { n: m }) : t("free.hours", { n: m / 60 })}
                </option>
              ))}
          </select>
        </label>
      </div>
      <fieldset className="choices" aria-label={t("free.weekdays")}>
        {WEEK.map((d) => {
          const on = p.days.includes(d);
          return (
            <button
              key={d}
              type="button"
              className={`choice${on ? " on" : ""}`}
              aria-pressed={on}
              aria-label={weekdayNames(lang, "long")[d]}
              // The last one stays: with none there is nothing to say.
              disabled={on && p.days.length === 1}
              onClick={() =>
                change({ days: on ? p.days.filter((x) => x !== d) : [...p.days, d].sort() })
              }
            >
              {weekdayNames(lang, "short")[d]}
            </button>
          );
        })}
      </fieldset>
      {calendars.length > 0 && (
        <fieldset className="free-calendars">
          <legend className="field-label">{t("free.calendars")}</legend>
          {calendars.map((c) => (
            <label key={c.id} className="free-calendar">
              <input
                type="checkbox"
                className="blk-check"
                checked={!p.without.includes(c.id)}
                onChange={(e) =>
                  change({
                    without: e.target.checked
                      ? p.without.filter((x) => x !== c.id)
                      : [...p.without, c.id],
                  })
                }
              />
              <span>{c.name || t("page.untitled")}</span>
            </label>
          ))}
        </fieldset>
      )}
    </Disclosure>
  );
}
