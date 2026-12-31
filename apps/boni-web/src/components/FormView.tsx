import { Check, ChevronDown, X } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { numberText } from "../core/answers.ts";
import { bareAmount, readDay } from "../core/cellInput.ts";
import { today as deviceToday, untilTomorrow } from "../core/clock.ts";
import type { FormComponent, FormField, Json, Option } from "../core/contract.ts";
import * as F from "../core/formLogic.ts";
import { phoneLayout } from "../host.ts";
import { markPanelEdited, OPTION_LIST_LIMIT, optionList, useStore } from "../store.ts";
import { Part } from "./Part.tsx";

/** A source's options, `OPTION_LIST_LIMIT` at most; with `query`, those of all of them it matches. */
export type OptionsLoader = (source: string, query?: string) => Promise<Option[]>;

/** The control of a text that fills a column of another kind; the rest are typed as any (a length: «1h 30min»). */
const INPUTS: Readonly<Record<string, string>> = {
  time: "time",
  datetime: "datetime-local",
  email: "email",
  phone: "tel",
  url: "url",
};

/** Options drawn at once: past them, the list says there are more. Fewer than a source gives at once, so one cut there says it too. */
const SHOWN = 200;
const ASK_AFTER_MS = 200;

/** This device's day, also once midnight passes or the app comes back on another one. */
function useDeviceDay(): string {
  const [day, setDay] = useState(() => deviceToday());
  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout>;
    const look = () => {
      setDay(deviceToday());
      clearTimeout(midnight);
      midnight = setTimeout(look, untilTomorrow() + 50);
    };
    look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);
  return day;
}

/**
 * A server-described form. `onSubmit` returns the server's field errors (empty = done; the form is then left by
 * the caller). Values stay while the form is open, so a rejected or failed save loses nothing.
 *
 * `initial` fills it (a shortcut's values). `collapse` (the phone) shows the required fields and those filled in,
 * and folds the rest under "More details". `mode: "values"` edits a shortcut's values: nothing is required and
 * dates are left out (a shortcut uses the day it is tapped). `extra` adds buttons next to the submit button and
 * gets the values as they are now.
 */
export function FormView({
  form,
  loadOptions,
  onSubmit,
  initial,
  collapse = false,
  mode = "capture",
  submitLabel,
  extra,
  problems,
}: {
  form: FormComponent;
  loadOptions: OptionsLoader;
  onSubmit: (values: F.Values) => Promise<Record<string, string>>;
  initial?: F.Values;
  collapse?: boolean;
  mode?: "capture" | "values";
  submitLabel?: string;
  extra?: (values: F.Values) => ReactNode;
  /** What the server refused of `initial` before the form opened, by field: marked from the start. */
  problems?: Record<string, string>;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const today = useDeviceDay();
  const [values, setValues] = useState<F.Values>(() => ({
    ...F.initialValues(form, today),
    ...initial,
    // Kept as its column's value, it is shown as it is typed.
    ...Object.fromEntries(
      form.fields.flatMap((f) =>
        f.type === "text" && f.column && !F.isEmpty(initial?.[f.id])
          ? [[f.id, F.typedText(f, initial?.[f.id], lang)]]
          : [],
      ),
    ),
  }));
  // «Hoy» is the day it is saved: left open over midnight, a day nobody chose goes on to the new one (task 332).
  const days = useRef({ now: today, chosen: new Set(Object.keys(initial ?? {})) });
  const upTo = (day: string) => {
    const { now: was, chosen } = days.current;
    days.current.now = day;
    if (was === day) return values;
    const next = { ...values };
    for (const f of form.fields)
      if (f.type === "date" && !chosen.has(f.id) && next[f.id] === was) next[f.id] = day;
    setValues(next);
    return next;
  };
  useEffect(() => void upTo(today), [today]);
  const [errors, setErrors] = useState<Record<string, string>>(() =>
    // Of a field that went meanwhile there is nothing left to correct.
    Object.fromEntries(
      Object.entries(problems ?? {}).filter(([id]) => form.fields.some((f) => f.id === id)),
    ),
  );
  const [sending, setSending] = useState(false);
  const [more, setMore] = useState(false);
  const fields = form.fields.filter((f) => mode === "capture" || !F.isMoment(f));
  // Folded: neither required nor filled in by `initial`; an error in one of them unfolds them.
  const folded = (f: FormField) =>
    collapse &&
    !form.flat &&
    !f.required &&
    F.isEmpty(initial?.[f.id] ?? null) &&
    f.type !== "unknown";
  const foldedCount = fields.filter((f) => folded(f) && F.isVisible(f, values)).length;
  const showMore = more || fields.some((f) => folded(f) && errors[f.id]);

  // The form's own message sits under the last field: brought into view, or on a phone it is below the screen.
  const formError = errors._ ?? (Object.keys(errors).length > 0 ? t("form.check") : null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    errorRef.current?.scrollIntoView({ block: "nearest" });
  }, [formError]);

  // Opening the form to capture puts the caret in the first field still to fill (the amount when capturing an
  // expense), so Tab goes through the rest at once (decided 2026-10-24). Not a shortcut's or a button's data: there
  // the user chooses what to change.
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (mode !== "capture") return;
    // Only a field typed into (an amount, a text): a list opened by itself would cover the form.
    const first = fields.find(
      (f) => f.required && F.isVisible(f, values) && !folded(f) && F.isEmpty(values[f.id] ?? null),
    );
    if (first?.type !== "amount" && first?.type !== "text") return;
    const el = first
      ? formRef.current?.querySelector<HTMLElement>(`#f-${CSS.escape(first.id)}`)
      : null;
    el?.focus();
  }, []);

  const set = (id: string, v: Json) => {
    setValues((vs) => ({ ...vs, [id]: v }));
    days.current.chosen.add(id);
    markPanelEdited();
    if (errors[id]) setErrors(({ [id]: _gone, ...rest }) => rest);
  };

  const send = async () => {
    const values = upTo(deviceToday());
    // A date half typed, or one that does not exist, leaves its field's value empty: it is not one left empty.
    const unreadable = form.fields
      .filter((f) => F.isMoment(f) || (f.type === "text" && f.column === "time"))
      .map((f) => f.id)
      .filter(
        (id) =>
          formRef.current?.querySelector<HTMLInputElement>(`#f-${CSS.escape(id)}`)?.validity
            .badInput,
      );
    const wrong = F.clientErrors(form, values, lang, unreadable);
    const local =
      mode === "values"
        ? // Nothing is required there, but an amount that does not read would be kept as it is.
          Object.fromEntries(
            Object.entries(wrong).filter(([, c]) => c === "not-a-number" || c.startsWith("bad-")),
          )
        : wrong;
    if (Object.keys(local).length) {
      setErrors(
        Object.fromEntries(
          Object.entries(local).map(([k, code]) => [
            k,
            t(/^bad-(?!date)/.test(code) ? `db.bad.${code.slice(4)}` : `form.${code}`),
          ]),
        ),
      );
      return;
    }
    setSending(true);
    try {
      setErrors(await onSubmit(F.payload(form, values, lang)));
    } finally {
      setSending(false);
    }
  };

  return (
    <form
      ref={formRef}
      className="form"
      // What is wrong is said by the form itself, in Boni's language.
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      {fields.map((f) =>
        F.isVisible(f, values) && !folded(f) ? (
          <Part key={f.id} on={values[f.id]}>
            <FieldView
              field={f}
              value={values[f.id] ?? null}
              error={errors[f.id]}
              loadOptions={loadOptions}
              today={today}
              set={(v) => set(f.id, v)}
            />
          </Part>
        ) : null,
      )}
      {foldedCount > 0 && (
        <button
          type="button"
          className={`more-toggle${showMore ? " open" : ""}`}
          aria-expanded={showMore}
          onClick={() => setMore(!showMore)}
        >
          <ChevronDown size={18} strokeWidth={1.8} />
          {t("form.more", { n: foldedCount })}
        </button>
      )}
      {showMore &&
        fields.map((f) =>
          F.isVisible(f, values) && folded(f) ? (
            <Part key={f.id} on={values[f.id]}>
              <FieldView
                field={f}
                value={values[f.id] ?? null}
                error={errors[f.id]}
                loadOptions={loadOptions}
                today={today}
                set={(v) => set(f.id, v)}
              />
            </Part>
          ) : null,
        )}
      {formError && (
        <p ref={errorRef} className="form-error">
          {formError}
        </p>
      )}
      <div className="form-foot">
        {extra?.(values)}
        <button type="submit" className="btn primary wide" disabled={sending}>
          {sending ? t("form.saving") : (submitLabel ?? form.submit.label)}
        </button>
      </div>
    </form>
  );
}

function Label({ field, htmlFor }: { field: FormField; htmlFor?: string }) {
  return (
    <label className="field-label" htmlFor={htmlFor}>
      {field.label}
      {field.required && <span className="req"> *</span>}
    </label>
  );
}

function FieldView({
  field: f,
  value,
  error,
  loadOptions,
  today,
  set,
}: {
  field: FormField;
  value: Json;
  error?: string;
  loadOptions: OptionsLoader;
  today: string;
  set: (v: Json) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const id = `f-${f.id}`;
  // A number from a shortcut shows as the amount field reads it in this language ("1,6").
  const text =
    value == null
      ? ""
      : f.type === "amount" && typeof value === "number"
        ? numberText(value, lang)
        : String(value);
  let control: React.ReactNode;
  switch (f.type) {
    case "amount":
      control = (
        <div className={`input-wrap${error ? " invalid" : ""}`}>
          <input
            id={id}
            className="input"
            inputMode="decimal"
            autoComplete="off"
            value={text}
            onChange={(e) => {
              // Its sign is beside the field: pasted with the amount, it goes. What does not read is said on sending.
              const v = e.target.value;
              const bare = bareAmount(v, f.currency ?? "EUR");
              set((bare === v ? v : bare.trim()) || null);
            }}
          />
          {f.currency !== "" && (
            <span className="suffix">{(f.currency ?? "EUR") === "EUR" ? "€" : f.currency}</span>
          )}
        </div>
      );
      break;
    case "text":
      control = f.multiline ? (
        <textarea
          id={id}
          className={`input area${error ? " invalid" : ""}`}
          value={text}
          placeholder={f.placeholder ?? undefined}
          onChange={(e) =>
            set(f.max_length ? e.target.value.slice(0, f.max_length) : e.target.value)
          }
        />
      ) : (
        <input
          id={id}
          type={INPUTS[f.column ?? ""] ?? "text"}
          className={`input${error ? " invalid" : ""}`}
          autoComplete="off"
          value={text}
          placeholder={f.placeholder ?? undefined}
          onChange={(e) =>
            set(f.max_length ? e.target.value.slice(0, f.max_length) : e.target.value)
          }
        />
      );
      break;
    case "date": {
      const quick: [string, string][] = [
        [t("form.today"), today],
        [t("form.yesterday"), F.shiftIso(today, -1)],
        [t("form.dayBefore"), F.shiftIso(today, -2)],
      ];
      control = (
        <div className="row wrap">
          <div className="segmented">
            {quick.map(([label, iso]) => (
              <button
                key={iso}
                type="button"
                className={text === iso ? "on" : ""}
                onClick={() => set(iso)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            id={id}
            type="date"
            className={`input date${error ? " invalid" : ""}`}
            value={text}
            onChange={(e) => set(e.target.value)}
            // A year typed with two digits is seen whole («2026») before it is sent.
            onBlur={() => {
              const day = readDay(text);
              if (day && day !== text) set(day);
            }}
          />
        </div>
      );
      break;
    }
    case "toggle":
      return (
        <div className="field">
          <label className="toggle-row">
            <input
              type="checkbox"
              className="switch"
              checked={value === true || value === "true"}
              onChange={(e) => set(e.target.checked)}
            />
            <span>{f.label}</span>
          </label>
          {(error || f.help) && (
            <div className={error ? "field-error" : "field-help"}>{error ?? f.help}</div>
          )}
        </div>
      );
    case "choice":
      control =
        f.options && !f.searchable ? (
          <div className="choices" role="radiogroup" aria-label={f.label}>
            {f.options.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={text === o.value}
                className={`choice${text === o.value ? " on" : ""}`}
                // One that may be left out goes as it came.
                onClick={() => set(text === o.value && !f.required ? null : o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        ) : (
          <SearchList
            id={id}
            source={f.source ?? null}
            inline={f.options ?? null}
            multi={false}
            selected={text ? [text] : []}
            loadOptions={loadOptions}
            onChange={(picked) => set(picked[0] ?? null)}
          />
        );
      break;
    case "multi_choice":
      control = (
        <SearchList
          id={id}
          source={f.source ?? null}
          inline={f.options ?? null}
          multi
          selected={Array.isArray(value) ? value.map(String) : []}
          loadOptions={loadOptions}
          onChange={(picked) => set(picked)}
        />
      );
      break;
    default:
      control = <div className="muted small">{t("form.unknownField")}</div>;
  }
  return (
    <div className="field">
      <Label field={f} htmlFor={id} />
      {control}
      {(error || f.help) && (
        <div className={error ? "field-error" : "field-help"}>{error ?? f.help}</div>
      )}
    </div>
  );
}

/**
 * A searchable list of options (inline or from a server source), keyboard first: typing filters, arrows move,
 * Enter picks, Esc closes. The selected ones show as removable chips (`required`: the one chosen stays, no cross).
 * Options with a `group` show under its header; with `onCreate`, what is typed and matches nothing can be made
 * («Crear «nombre»», the last row; task 53). It says when there are more than it shows; of a source with more than
 * it gave at once, what is typed is looked for in all of them (task 242).
 */
export function SearchList({
  id,
  source,
  inline,
  multi,
  selected,
  loadOptions,
  onChange,
  required = false,
  onCreate,
}: {
  id?: string;
  source: string | null;
  inline: Option[] | null;
  multi: boolean;
  selected: string[];
  loadOptions: OptionsLoader;
  onChange: (values: string[]) => void;
  required?: boolean;
  onCreate?: (name: string) => void | Promise<void>;
}) {
  const t = useStore((s) => s.t);
  const [all, setAll] = useState<Option[]>(inline ?? []);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  /** Left, it closes a moment later, so a press on an option is taken first; back in time, it stays open. */
  const closing = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (!source) return;
    let live = true;
    loadOptions(source)
      .then((list) => live && setAll(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source]);

  useEffect(() => {
    if (inline) setAll(inline);
  }, [inline]);
  // A source's list asked for again while this one is open: what was made meanwhile is in it.
  const latest = useStore((s) =>
    source && loadOptions === optionList ? s.options[source] : undefined,
  );
  useEffect(() => {
    if (latest) setAll(latest);
  }, [latest]);
  // What is typed names nothing yet: the last row makes it.
  const typed = query.trim();
  // The source gave as many as it gives at once: the rest are asked for by what is typed.
  const cut = !!source && all.length >= OPTION_LIST_LIMIT;
  // One chosen that is not among those has a name too: asked by its value, which the server also looks in.
  const [named, setNamed] = useState<Option[]>([]);
  const nameless = cut
    ? selected.filter((v) => ![...all, ...named].some((o) => o.value === v)).join("\n")
    : "";
  useEffect(() => {
    if (!nameless) return;
    let live = true;
    for (const v of nameless.split("\n"))
      loadOptions(source ?? "", v)
        .then((list) => {
          const o = list.find((x) => x.value === v);
          if (live && o) setNamed((was) => [...was, o]);
        })
        .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [nameless, source]);
  const [found, setFound] = useState<{ typed: string; list: Option[] | null } | null>(null);
  useEffect(() => {
    if (!cut || !typed) return;
    let live = true;
    const timer = setTimeout(() => {
      // Its words, parted as the device parts them (`filterOptions`).
      loadOptions(
        source,
        typed
          .split(/[\s/-]+/)
          .join(" ")
          .trim(),
      )
        .then((list) => live && setFound({ typed, list }))
        .catch(() => live && setFound({ typed, list: null }));
    }, ASK_AFTER_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [cut, typed, source]);
  const answer = cut && typed && found?.typed === typed ? found : null;
  // Until they are answered, those the device has.
  const matching = useMemo(() => answer?.list ?? F.filterOptions(all, query), [all, query, answer]);
  const options = useMemo(() => matching.slice(0, SHOWN), [matching]);
  const asking = cut && !!typed && !answer;
  const note = asking
    ? t("form.searching")
    : answer && !answer.list
      ? t("form.partSearched", { n: all.length })
      : matching.length > SHOWN
        ? t(typed ? "form.moreMatches" : "form.moreOptions", { n: SHOWN })
        : null;
  // One chosen among those found is not in the list of the source: its name is kept.
  const names = useRef(new Map<string, string>());
  const labels = useMemo(() => {
    for (const o of [...all, ...named, ...(answer?.list ?? [])])
      names.current.set(o.value, o.label);
    return new Map(names.current);
  }, [all, named, answer]);
  const creatable =
    !!onCreate && !!typed && !all.some((o) => o.label.trim().toLowerCase() === typed.toLowerCase());
  const last = options.length - 1 + (creatable ? 1 : 0);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(".option.active")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  // Opened at the foot of a panel, the list hangs under its edge: what the note says would not be seen.
  const noted = open && !!note;
  useEffect(() => {
    if (noted) listRef.current?.scrollIntoView({ block: "nearest" });
  }, [noted]);
  // On the phone the keyboard, which comes after the focus, leaves no room under the box: it goes up with its list.
  useEffect(() => {
    if (!open || !phoneLayout()) return;
    const show = () => {
      const list = listRef.current;
      if (list && list.getBoundingClientRect().bottom > window.innerHeight)
        list.parentElement?.scrollIntoView({ block: "start" });
    };
    show();
    window.addEventListener("resize", show);
    return () => window.removeEventListener("resize", show);
  }, [open]);
  const create = () => {
    if (!onCreate || !typed) return;
    setOpen(false);
    setQuery("");
    void onCreate(typed);
  };

  const pick = (o: Option) => {
    if (multi)
      onChange(
        selected.includes(o.value) ? selected.filter((v) => v !== o.value) : [...selected, o.value],
      );
    else {
      onChange([o.value]);
      setOpen(false);
    }
    // Taken, what was typed for it goes: the next name starts from nothing.
    setQuery("");
  };

  return (
    <div className="search-list">
      {selected.length > 0 && (
        <div className="picked">
          {selected.map((v) => (
            <span key={v} className="picked-chip">
              {labels.get(v) ?? v}
              {!required && (
                <button
                  type="button"
                  className="icon-btn tiny"
                  aria-label={t("form.remove", { label: labels.get(v) ?? v })}
                  onClick={() => onChange(selected.filter((s) => s !== v))}
                >
                  <X size={12} strokeWidth={2} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <input
        id={id}
        className="input"
        autoComplete="off"
        placeholder={t("form.search")}
        value={query}
        onFocus={() => {
          clearTimeout(closing.current);
          setOpen(true);
        }}
        onBlur={() => {
          closing.current = setTimeout(() => setOpen(false), 120);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(last, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && open && options[active]) {
            e.preventDefault();
            pick(options[active]!);
          } else if (e.key === "Enter" && open && creatable && active === options.length) {
            e.preventDefault();
            create();
          } else if (e.key === "Enter" && typed) {
            // Something typed that was not taken (nothing matches, or its answer is on its way): the form is not
            // sent without it.
            e.preventDefault();
            setOpen(true);
          } else if (e.key === "Escape" && open) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
      />
      {open && (
        <div
          ref={listRef}
          className="options"
          role="listbox"
          aria-multiselectable={multi}
          tabIndex={-1}
        >
          {options.length === 0 && !creatable && !asking && (
            <div className="option empty muted">{t("form.noMatches")}</div>
          )}
          {options.map((o, i) => {
            const on = selected.includes(o.value);
            const header = o.group && o.group !== options[i - 1]?.group ? o.group : null;
            return (
              <Fragment key={o.value}>
                {header && (
                  <div className="option-group" role="presentation">
                    {header}
                  </div>
                )}
                <div
                  role="option"
                  tabIndex={-1}
                  aria-selected={on}
                  className={`option${i === active ? " active" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault(); // keep the focus in the search box
                    pick(o);
                  }}
                  // Moved over it, never the list passing under a pointer that is still: the arrows would lose their place.
                  onMouseMove={() => setActive(i)}
                >
                  <span className="option-check">{on && <Check size={14} strokeWidth={2} />}</span>
                  <span className="option-text">
                    <span className="option-label">{o.label}</span>
                    {o.hint && <span className="option-hint">{o.hint}</span>}
                  </span>
                </div>
              </Fragment>
            );
          })}
          {creatable && (
            <div
              role="option"
              tabIndex={-1}
              aria-selected={false}
              className={`option create${active === options.length ? " active" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault();
                create();
              }}
              onMouseMove={() => setActive(options.length)}
            >
              <span className="option-check" />
              <span className="option-text">
                <span className="option-label">{t("form.createOption", { name: typed })}</span>
              </span>
            </div>
          )}
          {note && (
            <div className="options-note" aria-hidden="true">
              {note}
            </div>
          )}
        </div>
      )}
      {/* A list box holds options only: a screen reader hears the note from here. */}
      <span className="sr-only" role="status">
        {open ? note : null}
      </span>
      {!open && selected.length === 0 && <div className="field-help">{t("form.typeToSearch")}</div>}
    </div>
  );
}
