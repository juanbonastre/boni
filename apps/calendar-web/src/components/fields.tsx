import { type CivilDay, civilFromDays, daysFromCivil, startOfMonth } from "@boni/calendar";
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { eventTarget, findInApp, focusIsNowhere } from "../host.ts";
import { formatNumber, t } from "../i18n.ts";
import { onSessionEnd, useApp } from "../store.ts";
import { Menu } from "./Menu.tsx";
import { MonthGrid } from "./MonthGrid.tsx";
import { takenByFault } from "./Part.tsx";
import { useLayer } from "./useDialog.ts";
import { useMenuPlace } from "./useMenuPlace.ts";

/**
 * Enter saves by leaving the field, and comes back to it: Tab goes on from there. What the change opens (which of a
 * series?) takes the focus instead, and this same key must not press it.
 */
function saveOnEnter(e: KeyboardEvent<HTMLElement>) {
  e.preventDefault();
  const field = e.currentTarget;
  field.blur();
  if (focusIsNowhere() && field.isConnected) field.focus({ preventScroll: true });
}

/**
 * The field of the open detail whose text is over its limit, if any: it can not be saved, so while it is there the
 * detail does not close nor change by a click elsewhere, a shortcut or Esc, which would lose it unsaid (task 209).
 */
export const overLimitField = (): HTMLElement | null =>
  findInApp<HTMLElement>('.detail [aria-invalid="true"]');

/**
 * What is being typed in a field, apart from the value it edits. The field follows the value (also when it changes on
 * another device) until something is typed in it: then the text typed stays until it is left, and `commit` is told
 * when the value it replaces (`over`) came from elsewhere meanwhile. `discard` leaves the field with nothing saved.
 */
function useDraft(value: string, commit: (draft: string, over: boolean) => void) {
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  const discarding = useRef(false);
  /** The text last given to be saved: left again as it is (the question it opened was cancelled), it is not asked twice. */
  const given = useRef<string | null>(null);
  /** The value the text typed is known to replace: the one there when typing began. */
  const known = useRef(value);
  // The user's own edits (and their undo) change the undo history with the value; what comes from elsewhere does not.
  const past = useApp((s) => s.past);
  const seen = useRef({ value, past });
  // Before the next key: a second Ctrl+Z at once must find the field saved (`data-saved`), not half way.
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { value, past };
    if (value === was.value) return;
    if (!typing.current) setDraft(value);
    if (!typing.current || past !== was.past) known.current = value;
  }, [value, past]);
  const onBlur = () => {
    const over = known.current !== value;
    typing.current = false;
    known.current = value;
    if (discarding.current || given.current === draft) return;
    given.current = draft;
    commit(draft, over);
  };
  // A fault in a part round it takes the field away with what was being typed (I-50): saved as if it had been left.
  const leave = useRef(onBlur);
  useLayoutEffect(() => {
    leave.current = onBlur;
  });
  useLayoutEffect(
    () => () => {
      if (typing.current && takenByFault()) leave.current();
    },
    [],
  );
  return {
    draft,
    setDraft,
    onChange: (e: { target: { value: string } }) => {
      typing.current = e.target.value !== value;
      given.current = null;
      setDraft(e.target.value);
    },
    onBlur,
    onEnter: (e: KeyboardEvent<HTMLElement>) => {
      given.current = null;
      saveOnEnter(e);
    },
    discard: (el: HTMLElement) => {
      // Leaving the field runs `onBlur` at once, still with the text typed: say first that it is not to be saved.
      discarding.current = true;
      setDraft(value);
      el.blur();
      discarding.current = false;
    },
  };
}

/**
 * Text input that keeps a local draft and commits on blur or Enter (one undo step per edit); Esc discards it, unless
 * `escKeeps` (a new event's title: the event would go with it).
 */
export function DraftInput({
  value,
  onCommit,
  className = "",
  placeholder,
  multiline = false,
  autoFocus = false,
  type = "text",
  escKeeps = false,
  maxLength,
  limit,
  label,
  id,
}: {
  value: string;
  /** `over`: the value it replaces changed elsewhere while the text was being typed. */
  onCommit: (v: string, over: boolean) => void;
  className?: string;
  placeholder?: string;
  multiline?: boolean;
  autoFocus?: boolean;
  type?: "text" | "number" | "url";
  escKeeps?: boolean;
  maxLength?: number;
  /** The longest value that is saved: past it the field says so, keeps the text and commits nothing. */
  limit?: number;
  /** What a screen reader calls it, where no `<label>` does (through `id`). */
  label?: string;
  id?: string;
}) {
  const { draft, onChange, onBlur, onEnter, discard } = useDraft(value, (v, over) => {
    // Over its limit only when a fault takes the field: what fits is saved, as when a session ends.
    if (v !== value) onCommit(v.slice(0, limit), over);
  });
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [autoFocus]);
  const long = limit !== undefined && draft.length > limit;
  // But when the session's end closes the detail (A-61), what fits is saved, also of a field left before.
  const last = useRef(() => {});
  last.current = () => onCommit(draft.slice(0, limit), false);
  useEffect(() => (long ? onSessionEnd(() => last.current()) : undefined), [long]);
  // Over the limit nothing is saved: the text stays to be shortened (the app's Esc keeps the detail open).
  const onEscape = (el: HTMLElement) => {
    if (long) return;
    if (escKeeps) el.blur();
    else discard(el);
  };
  const common = {
    ref,
    id,
    "aria-label": label,
    className: `field-input ${className}`,
    "aria-invalid": long || undefined,
    placeholder,
    maxLength,
    value: draft,
    // Ctrl+Z in it is then the calendar's (`useShortcuts`).
    "data-saved": draft === value || undefined,
    onChange,
    // Left over its limit it is still being typed: nothing that arrives takes its place.
    onBlur: long ? undefined : onBlur,
  };
  if (multiline) {
    return (
      <textarea
        {...common}
        rows={3}
        onKeyDown={(e) => {
          if (e.key === "Escape") onEscape(e.currentTarget);
        }}
      />
    );
  }
  const input = (
    <input
      {...common}
      type={type}
      onKeyDown={(e) => {
        if (e.key === "Enter") onEnter(e);
        if (e.key === "Escape") onEscape(e.currentTarget);
      }}
    />
  );
  if (limit === undefined) return input;
  return (
    <span className="field-limited">
      {input}
      {long && (
        <span className="field-limit" role="alert">
          {t("field.maxLength", { n: formatNumber(limit) })}
        </span>
      )}
    </span>
  );
}

/** "9", "930", "9:30", "9:5", "21.15", "21h", "9h30", "9pm", «3 p. m.» -> minutes since midnight, or null. */
export function parseTime(raw: string): number | null {
  const s = raw.toLowerCase().replace(/\s/g, "");
  const m = s.match(/^(\d{1,2})(?:[:.h](\d{1,2})|(\d{2}))?h?(?:([ap])\.?m\.?)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? m[3] ?? 0);
  if (m[4] === "p" && h < 12) h += 12;
  if (m[4] === "a" && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function TimeInput({
  minute,
  format,
  onCommit,
  label,
  className = "",
}: {
  minute: number;
  label: string;
  format: (m: number) => string;
  onCommit: (m: number, over: boolean) => void;
  className?: string;
}) {
  const { draft, setDraft, onChange, onBlur, onEnter, discard } = useDraft(
    format(minute),
    (v, over) => {
      const p = parseTime(v);
      // What is no time is said, not only put back.
      if (p === null && v.trim())
        useApp.getState().showToast("time.invalid", false, { text: v.trim().slice(0, 20) });
      // «24:00» in a field that is at midnight already is the time it has.
      if (p === null || p % 1440 === minute) setDraft(format(minute));
      else onCommit(p, over);
    },
  );
  return (
    <input
      className={`field-input time-input ${className}`}
      aria-label={label}
      value={draft}
      data-saved={draft === format(minute) || undefined}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if (e.key === "Enter") onEnter(e);
        if (e.key === "Escape") discard(e.currentTarget);
      }}
    />
  );
}

/**
 * A button that shows its field's value, named by both: «Calendario Personal». `name` goes before the button, out of
 * sight; `button` on it.
 */
export function useNamed(name: string | undefined) {
  const id = useId();
  if (!name) return { name: null, button: {} };
  return {
    name: (
      <span id={`${id}-name`} hidden>
        {name}
      </span>
    ),
    button: { id: `${id}-value`, "aria-labelledby": `${id}-name ${id}-value` },
  };
}

export interface Choice {
  id: string;
  label: string;
  color?: string;
}

/** Dropdown for select-like fields; `multi` keeps the menu open and toggles. */
export function ChoicePicker({
  choices,
  selected,
  onChange,
  multi = false,
  placeholder,
  noneLabel,
  trigger,
  label,
}: {
  choices: Choice[];
  selected: string[];
  onChange: (ids: string[]) => void;
  multi?: boolean;
  placeholder: string;
  noneLabel?: string;
  trigger?: ReactNode;
  /** The name of its field, said before what is chosen; without it, only what the button shows. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const named = useNamed(label);
  const chosen = choices.filter((c) => selected.includes(c.id));
  const pick = (id: string) => {
    if (multi)
      onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    else {
      onChange(selected[0] === id ? [] : [id]);
      setOpen(false);
    }
  };
  return (
    <div className="choice">
      {named.name}
      <button
        type="button"
        className="choice-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        {...named.button}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger ??
          (chosen.length === 0 ? (
            <span className="muted">{placeholder}</span>
          ) : (
            chosen.map((c) => (
              <span
                key={c.id}
                className="chip"
                style={{ "--c": c.color ?? "var(--muted)" } as React.CSSProperties}
              >
                {c.label}
              </span>
            ))
          ))}
      </button>
      <Menu open={open} onClose={() => setOpen(false)} className="choice-menu">
        {noneLabel && !multi && (
          <button
            type="button"
            role="menuitemradio"
            aria-checked={chosen.length === 0}
            className="menu-item"
            onClick={() => {
              onChange([]);
              setOpen(false);
            }}
          >
            <span className="muted">{noneLabel}</span>
          </button>
        )}
        {choices.map((c) => (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: both roles take `aria-checked`
          <button
            type="button"
            key={c.id}
            role={multi ? "menuitemcheckbox" : "menuitemradio"}
            aria-checked={selected.includes(c.id)}
            className="menu-item"
            onClick={() => pick(c.id)}
          >
            {c.color ? (
              <span className="chip" style={{ "--c": c.color } as React.CSSProperties}>
                {c.label}
              </span>
            ) : (
              <span className="choice-label">{c.label}</span>
            )}
            {selected.includes(c.id) && <span className="menu-tick">✓</span>}
          </button>
        ))}
      </Menu>
    </div>
  );
}

export const toIso = (day: CivilDay): string => {
  const { y, m, d } = civilFromDays(day);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
export const fromIso = (s: string): CivilDay | null => {
  const [y, m, d] = s.split("-").map(Number);
  return y && m && d ? daysFromCivil(y, m, d) : null;
};

/** The app's own date picker, under its field: a month walked with the arrows, Enter picks, Esc leaves it as it was. */
function DayPicker({
  chosen,
  min,
  onPick,
  onClose,
}: {
  chosen: CivilDay | null;
  min: CivilDay | undefined;
  onPick: (day: CivilDay) => void;
  /** `left`: the focus went elsewhere by itself. */
  onClose: (left?: boolean) => void;
}) {
  const { firstDay, locale } = useApp((s) => s.settings);
  const today = useApp.getState().today();
  const start = chosen ?? Math.max(today, min ?? today);
  const [shown, setShown] = useState(() => startOfMonth(start));
  const ref = useRef<HTMLDivElement>(null);
  useLayer(true, onClose);
  useMenuPlace(ref, true);
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const target = eventTarget(e);
      // The button that opened it closes it by itself.
      if (!(target && ref.current?.parentElement?.contains(target))) onClose(true);
    };
    document.addEventListener("mousedown", down, true);
    return () => document.removeEventListener("mousedown", down, true);
  }, [onClose]);
  return (
    <div
      ref={ref}
      className="menu day-picker"
      role="dialog"
      aria-label={t("event.pickDay")}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.parentElement?.contains(e.relatedTarget))
          onClose(true);
      }}
    >
      <MonthGrid
        shown={shown}
        setShown={setShown}
        stop={start}
        today={today}
        firstDay={firstDay}
        locale={locale}
        min={min}
        {...(chosen === null ? {} : { chosen })}
        onPick={onPick}
        autoFocus
      />
    </div>
  );
}

/** Date field that shows a localised label and opens the app's picker; on a phone, the phone's own. */
export function DateField({
  label,
  iso,
  onChange,
  min,
  name,
  className = "",
}: {
  /** What it is («Inicio»), said before the date. */
  name?: string;
  label: string;
  iso: string;
  onChange: (iso: string) => void;
  min?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const named = useNamed(name);
  const close = useCallback((left = false) => {
    setOpen(false);
    if (!left) button.current?.focus({ preventScroll: true });
  }, []);
  return (
    <span className={`date-field ${className}`}>
      {named.name}
      <button
        ref={button}
        type="button"
        className="date-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        {...named.button}
        onClick={() => {
          if (!useApp.getState().compact) return setOpen(!open);
          try {
            ref.current?.showPicker();
          } catch {
            ref.current?.focus();
          }
        }}
      >
        {label}
      </button>
      <input
        ref={ref}
        type="date"
        tabIndex={-1}
        aria-hidden
        className="date-native"
        value={iso}
        min={min}
        onChange={(e) => e.target.value && onChange(e.target.value)}
      />
      {open && (
        <DayPicker
          chosen={fromIso(iso)}
          min={min ? (fromIso(min) ?? undefined) : undefined}
          onClose={close}
          onPick={(day) => {
            close();
            onChange(toIso(day));
          }}
        />
      )}
    </span>
  );
}
