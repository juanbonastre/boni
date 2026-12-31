/**
 * Dialogs for repeated events: which ones a change touches (this, this and the following, all) and the custom
 * repetition.
 */
import { byMonth, civilFromDays, type Recurrence, weekdayNames, withOffset } from "@boni/calendar";
import { X } from "lucide-react";
import { Fragment, useState } from "react";
import { dayText } from "../dateText.ts";
import { t } from "../i18n.ts";
import {
  type MonthlyOn,
  monthlyChoices,
  nthText,
  ownPicks,
  PICKS,
  type PickBy,
  pickedOn,
  pickName,
  picksOf,
  sameOn,
  severalText,
} from "../recurrence.ts";
import { useApp } from "../store.ts";
import { DateField, fromIso, toIso } from "./fields.tsx";
import { useDialog } from "./useDialog.ts";

/** "This event / this and following / all" for edits and deletions inside a series. */
export function ScopeModal() {
  const prompt = useApp((s) => s.scopePrompt);
  const cancel = () => prompt?.onCancel();
  const box = useDialog(cancel, prompt !== null);
  if (!prompt) return null;
  const many = prompt.count > 1;
  const title = t(
    prompt.kind === "delete"
      ? many
        ? "scope.deleteMany"
        : "scope.deleteTitle"
      : many
        ? "scope.editMany"
        : "scope.editTitle",
  );
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div ref={box} className="modal scope" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={cancel} title={t("event.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          {prompt.left !== undefined && (
            <p className="scope-left">
              {t(prompt.left ? "scope.left" : "scope.leftOther", { text: prompt.left })}
            </p>
          )}
          <p className="muted">{t(many ? "scope.hintMany" : "scope.hint")}</p>
          {prompt.notes && prompt.kind === "delete" && (
            <p className="muted">{t("scope.keepPast")}</p>
          )}
          <div className="scope-options">
            <button
              type="button"
              className="btn"
              data-first
              onClick={() => prompt.onChoose("this")}
            >
              {t(many ? "scope.these" : "scope.this")}
            </button>
            <button type="button" className="btn" onClick={() => prompt.onChoose("following")}>
              {t(many ? "scope.followingMany" : "scope.following")}
            </button>
            <button type="button" className="btn" onClick={() => prompt.onChoose("all")}>
              {t(many ? "scope.allMany" : "scope.all")}
            </button>
            <button type="button" className="btn ghost" onClick={cancel}>
              {t("scope.cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Several days of the month: which of the event's weekday, or by their number. Its own day is always one of them. */
function MonthPick({
  by,
  day,
  picked,
  onChange,
}: {
  by: PickBy;
  day: number;
  picked: readonly number[];
  onChange: (n: number[]) => void;
}) {
  const locale = useApp((s) => s.settings.locale);
  const own = ownPicks(day, by).filter((n) => picked.includes(n));
  return (
    <div className="month-pick">
      <fieldset
        className={`weekday-pick ${by === "number" ? "dates" : ""}`}
        aria-label={severalText(by, day, locale)}
      >
        {PICKS[by].map((n) => {
          const { whole, short } = pickName(by, n, day, locale);
          const on = picked.includes(n);
          const fixed = own.length === 1 && own[0] === n;
          return (
            <button
              type="button"
              key={n}
              className={`${on ? "on" : ""} ${n < 0 ? "last" : ""}`}
              aria-pressed={on}
              aria-label={whole}
              aria-disabled={fixed}
              title={fixed ? t("rec.ownDay") : undefined}
              onClick={() => {
                if (!fixed) onChange(on ? picked.filter((x) => x !== n) : [...picked, n]);
              }}
            >
              {short}
            </button>
          );
        })}
      </fieldset>
      <p className="muted">
        {t("rec.ownDay")}
        {by === "number" && picked.some((n) => n > 28) && ` ${t("rec.shorter")}`}
      </p>
    </div>
  );
}

type End = "never" | "date" | "count";

export function RecurrenceModal({
  initial,
  startDay,
  onSave,
  onClose,
}: {
  initial: Recurrence | null;
  startDay: number;
  onSave: (r: Recurrence) => void;
  onClose: () => void;
}) {
  const box = useDialog(onClose);
  const locale = useApp((s) => s.settings.locale);
  const first = useApp((s) => s.settings.firstDay);
  const [freq, setFreq] = useState<Recurrence["freq"]>(initial?.freq ?? "weekly");
  const [interval, setInterval_] = useState(initial?.interval ?? 1);
  const startWd = (((startDay + 4) % 7) + 7) % 7;
  const [days, setDays] = useState<number[]>(
    initial?.byWeekday?.length ? initial.byWeekday : [startWd],
  );
  const monthly = monthlyChoices(startDay, initial);
  const [on, setOn] = useState<MonthlyOn>(
    () => monthly.find((x) => initial && sameOn(x, initial)) ?? {},
  );
  const had = picksOf(initial, startDay);
  /** Several days of the month: how they are picked now, and the ones picked each way. */
  const [several, setSeveral] = useState<PickBy | null>(had?.by ?? null);
  const [picked, setPicked] = useState<Record<PickBy, number[]>>(() => {
    const own = (by: PickBy) => (had?.by === by ? had.n : ownPicks(startDay, by).slice(0, 1));
    return { weekday: own("weekday"), number: own("number") };
  });
  const [end, setEnd] = useState<End>(
    initial?.until != null ? "date" : initial?.count != null ? "count" : "never",
  );
  const [until, setUntil] = useState(initial?.until ?? startDay + 90);
  const [count, setCount] = useState(initial?.count ?? 10);
  const names = weekdayNames(locale, "short");
  const order = Array.from({ length: 7 }, (_, i) => (first + i) % 7);
  const thisYear = civilFromDays(useApp.getState().today()).y;
  /** It would end before it begins, and nothing would repeat. */
  const early = end === "date" && until < startDay;
  const [said, setSaid] = useState(false);

  const save = () => {
    if (early) return setSaid(true);
    const rule: Recurrence = { freq, interval: Math.max(1, Math.floor(interval) || 1) };
    if (freq === "weekly") rule.byWeekday = days.length ? [...days].sort() : [startWd];
    if (freq === "monthly")
      Object.assign(rule, several ? pickedOn(several, picked[several], startDay) : on);
    if (end === "date") rule.until = until;
    if (end === "count") rule.count = Math.max(1, Math.floor(count) || 1);
    // Only its end changed: its days are the ones it had, also when another clock counts them.
    const pattern = (r: Recurrence) =>
      `${r.freq} ${r.interval} ${[...(r.byWeekday ?? [])].sort().join()}`;
    onSave(
      initial?.offset && !byMonth(initial) && !byMonth(rule) && pattern(initial) === pattern(rule)
        ? withOffset(rule, initial.offset)
        : rule,
    );
  };

  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={box}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("rec.customTitle")}
      >
        <div className="modal-head">
          <h2>{t("rec.customTitle")}</h2>
          <button type="button" className="icon-btn" onClick={onClose} title={t("event.close")}>
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <div className="setting">
            <span>{t("rec.every")}</span>
            <span className="rec-inline">
              <input
                type="number"
                data-first
                min={1}
                max={99}
                className="field-input num"
                value={interval}
                onChange={(e) => setInterval_(Number(e.target.value))}
              />
              <select
                className="select"
                value={freq}
                onChange={(e) => setFreq(e.target.value as Recurrence["freq"])}
              >
                {(["daily", "weekly", "monthly", "yearly"] as const).map((f) => (
                  <option key={f} value={f}>
                    {t(`rec.unit.${f}` as "rec.unit.daily", { n: interval })}
                  </option>
                ))}
              </select>
            </span>
          </div>
          {freq === "weekly" && (
            <div className="setting">
              <span>{t("rec.onDays")}</span>
              <span className="weekday-pick">
                {order.map((d) => (
                  <button
                    type="button"
                    key={d}
                    className={days.includes(d) ? "on" : ""}
                    aria-pressed={days.includes(d)}
                    onClick={() =>
                      setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))
                    }
                  >
                    {names[d]?.slice(0, 2)}
                  </button>
                ))}
              </span>
            </div>
          )}
          {freq === "monthly" && (
            <div className="setting top">
              <span className="rec-name">{t("rec.monthOn")}</span>
              <span className="rec-ends">
                {monthly.map((x) => (
                  <label key={JSON.stringify(x)}>
                    <input
                      type="radio"
                      name="monthly"
                      checked={!several && sameOn(x, on)}
                      onChange={() => {
                        setSeveral(null);
                        setOn(x);
                      }}
                    />{" "}
                    {x.nth || x.on
                      ? nthText(x, locale)
                      : t("rec.monthDay", { n: civilFromDays(startDay).d })}
                  </label>
                ))}
                {(["weekday", "number"] as const).map((by) => (
                  <Fragment key={by}>
                    <label>
                      <input
                        type="radio"
                        name="monthly"
                        checked={several === by}
                        onChange={() => setSeveral(by)}
                      />{" "}
                      {severalText(by, startDay, locale)}
                    </label>
                    {several === by && (
                      <MonthPick
                        by={by}
                        day={startDay}
                        picked={picked[by]}
                        onChange={(n) => setPicked((p) => ({ ...p, [by]: n }))}
                      />
                    )}
                  </Fragment>
                ))}
              </span>
            </div>
          )}
          <div className="setting top">
            <span className="rec-name">{t("rec.ends")}</span>
            <span className="rec-ends">
              <label>
                <input
                  type="radio"
                  name="end"
                  checked={end === "never"}
                  onChange={() => setEnd("never")}
                />{" "}
                {t("rec.never")}
              </label>
              <label>
                <input
                  type="radio"
                  name="end"
                  checked={end === "date"}
                  onChange={() => setEnd("date")}
                />{" "}
                {t("rec.onDate")}
                <DateField
                  className={end === "date" ? "" : "disabled"}
                  label={dayText(until, locale, thisYear)}
                  name={t("rec.ends")}
                  iso={toIso(until)}
                  min={toIso(startDay)}
                  onChange={(iso) => {
                    const d = fromIso(iso);
                    if (d !== null) {
                      setUntil(d);
                      setEnd("date");
                    }
                  }}
                />
              </label>
              <label>
                <input
                  type="radio"
                  name="end"
                  checked={end === "count"}
                  onChange={() => setEnd("count")}
                />{" "}
                {t("rec.after")}
                <input
                  type="number"
                  min={1}
                  className="field-input num"
                  disabled={end !== "count"}
                  value={count}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
                {t("rec.times", { n: count })}
              </label>
            </span>
          </div>
          {early && said && (
            <p className="field-limit" role="alert">
              {t("rec.endsEarly", { date: dayText(startDay, locale, thisYear, { bare: true }) })}
            </p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              {t("rec.cancel")}
            </button>
            <button type="button" className="btn primary" onClick={save}>
              {t("rec.save")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
