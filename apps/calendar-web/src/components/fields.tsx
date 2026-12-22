import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { findInApp } from "../host.ts";
import { formatNumber, t } from "../i18n.ts";
import { useApp } from "../store.ts";
import { Menu } from "./Menu.tsx";

/** Enter saves by leaving the field. What that opens (which of a series?) takes the focus: this same key must not press it. */
function leaveOnEnter(e: KeyboardEvent<HTMLElement>) {
  e.preventDefault();
  e.currentTarget.blur();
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
  /** The value the text typed is known to replace: the one there when typing began. */
  const known = useRef(value);
  // The user's own edits (and their undo) change the undo history with the value; what comes from elsewhere does not.
  const past = useApp((s) => s.past);
  const seen = useRef({ value, past });
  useEffect(() => {
    const was = seen.current;
    seen.current = { value, past };
    if (value === was.value) return;
    if (!typing.current) setDraft(value);
    if (!typing.current || past !== was.past) known.current = value;
  }, [value, past]);
  return {
    draft,
    setDraft,
    onChange: (e: { target: { value: string } }) => {
      typing.current = e.target.value !== value;
      setDraft(e.target.value);
    },
    onBlur: () => {
      const over = known.current !== value;
      typing.current = false;
      known.current = value;
      if (!discarding.current) commit(draft, over);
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
}) {
  const { draft, onChange, onBlur, discard } = useDraft(value, (v, over) => {
    if (v !== value) onCommit(v, over);
  });
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [autoFocus]);
  const long = limit !== undefined && draft.length > limit;
  // Over the limit nothing is saved: the text stays to be shortened (the app's Esc keeps the detail open).
  const onEscape = (el: HTMLElement) => {
    if (long) return;
    if (escKeeps) el.blur();
    else discard(el);
  };
  const common = {
    ref,
    className: `field-input ${className}`,
    "aria-invalid": long || undefined,
    placeholder,
    maxLength,
    value: draft,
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
        if (e.key === "Enter") leaveOnEnter(e);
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

/** "9", "930", "9:30", "21.15", "9pm" -> minutes since midnight, or null. */
export function parseTime(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  const m = s.match(/^(\d{1,2})(?:[:.h]?(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  if (h > 24 || min > 59 || (h === 24 && min > 0)) return null;
  return h * 60 + min;
}

export function TimeInput({
  minute,
  format,
  onCommit,
  className = "",
}: {
  minute: number;
  format: (m: number) => string;
  onCommit: (m: number, over: boolean) => void;
  className?: string;
}) {
  const { draft, setDraft, onChange, onBlur, discard } = useDraft(format(minute), (v, over) => {
    const p = parseTime(v);
    // «24:00» in a field that is at midnight already is the time it has.
    if (p === null || p % 1440 === minute) setDraft(format(minute));
    else onCommit(p, over);
  });
  return (
    <input
      className={`field-input time-input ${className}`}
      value={draft}
      onChange={onChange}
      onBlur={onBlur}
      onKeyDown={(e) => {
        if (e.key === "Enter") leaveOnEnter(e);
        if (e.key === "Escape") discard(e.currentTarget);
      }}
    />
  );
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
}: {
  choices: Choice[];
  selected: string[];
  onChange: (ids: string[]) => void;
  multi?: boolean;
  placeholder: string;
  noneLabel?: string;
  trigger?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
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
      <button type="button" className="choice-btn" onClick={() => setOpen((o) => !o)}>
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
          <button type="button" key={c.id} className="menu-item" onClick={() => pick(c.id)}>
            <span
              className="chip"
              style={{ "--c": c.color ?? "var(--muted)" } as React.CSSProperties}
            >
              {c.label}
            </span>
            {selected.includes(c.id) && <span className="menu-tick">✓</span>}
          </button>
        ))}
      </Menu>
    </div>
  );
}

/** Date field that shows a localised label and opens the native picker on click. */
export function DateField({
  label,
  iso,
  onChange,
  min,
  className = "",
}: {
  label: string;
  iso: string;
  onChange: (iso: string) => void;
  min?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <span className={`date-field ${className}`}>
      <button
        type="button"
        className="date-btn"
        onClick={() => {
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
    </span>
  );
}
