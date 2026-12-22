import { MAX_LONGTEXT } from "@boni/entities";
import { ChevronRight, Eye, EyeOff, History } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DataField, DataValue } from "../core/agent.ts";
import type { HistoryMark } from "../core/blame.ts";
import { focusAtEnd, leavesDown } from "../core/caret.ts";
import { problemText, readCell } from "../core/cellInput.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { forgetUnread, keepUnread, unreadOf } from "../core/unreadTyping.ts";
import {
  editRowValue,
  loadDataTypes,
  readRow,
  setPageFocus,
  setPropHidden,
  setRowHistory,
  toast,
  toggleRowProps,
  useStore,
} from "../store.ts";
import { Cell, useDraft } from "./DatabaseBlock.tsx";
import { HistoryPanel, historyColor, whoLabel } from "./History.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { MailView } from "./MailView.tsx";
import { BottomSheet, titleOf } from "./MobileParts.tsx";
import { DocEditor, intoPage } from "./PageView.tsx";
import { RelatedSection } from "./Related.tsx";

/**
 * A row of a collection opened as a page, as Notion's: its title big, its properties one per line (the
 * name on the left, the value edited in place on the right), then its text with the page's own block editor
 * (a note is a page, decided 2026-10-26: the same "/" and "+", data blocks included; kept as Markdown, the
 * blocks Markdown cannot say as fenced «boni» blocks, saved by itself a moment after typing). The properties
 * start folded under one line (decided 2026-10-22: a note opens on its text); each one can be hidden (the eye
 * on hover, as Notion's), and the hidden ones wait under "N ocultas". The collection keeps both for the account.
 */
export function RowView({ mobile = false }: { mobile?: boolean }) {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const row = useStore((s) => s.row);
  const doc = useStore((s) => s.rowDoc);
  const related = useStore((s) => s.related);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const history = useStore((s) => s.rowHistory);
  // On the phone the properties are chips under the title; a tap opens them all in a sheet (decided 2026-10-31).
  const [propsSheet, setPropsSheet] = useState(false);
  // With History open, each property in the colour of who changed it last (decided 2026-10-30).
  const marks = useStore((s) => s.historyMarks);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const markOf = (field: string) => {
    const m = marks?.fields[field];
    return m && (!marks?.focus || marks.focus === m.by) ? m : null;
  };
  const tint = (field: string) => {
    const m = markOf(field);
    return m ? ({ "--who": historyColor(m.by) } as React.CSSProperties) : undefined;
  };
  const type = useStore((s) =>
    s.view.kind === "row"
      ? s.dataTypes?.find((x) => x.id === (s.view as { type: string }).type)
      : undefined,
  );
  const failed = useStore((s) =>
    s.view.kind !== "row" || (s.row && s.dataTypes)
      ? null
      : (s.notLoaded[`row:${s.view.id}`] ?? (s.dataTypes ? null : s.notLoaded.types)),
  );
  if (view.kind === "row" && failed)
    return (
      <div className="content page-doc">
        <LoadFailed
          failed={failed}
          again={() =>
            Promise.all([type ? null : loadDataTypes(), row ? null : readRow(view.type, view.id)])
          }
          className="doc"
        />
      </div>
    );
  if (view.kind !== "row" || !row || !type)
    return (
      <div className="content">
        <div
          className="page-loading"
          role="status"
          aria-busy="true"
          aria-label={t("chart.loading")}
        />
      </div>
    );
  const titleField = type.fields.find((f) => f.id === type.titleField);
  const props = type.fields.filter((f) => f.id !== type.titleField);
  const hiddenIds = new Set(type.rowUi.hidden);
  const visible = props.filter((f) => !hiddenIds.has(f.id));
  const hidden = props.filter((f) => hiddenIds.has(f.id));
  const shown = type.rowUi.open;
  const title =
    typeof row.values[type.titleField] === "string" ? (row.values[type.titleField] as string) : "";
  const propsList = (
    <div className="row-props">
      {visible.map((f) => (
        <div key={f.id} className={`row-prop${markOf(f.id) ? " by-who" : ""}`} style={tint(f.id)}>
          {markOf(f.id) && (
            <span className="blk-who">{whoLabel(t, markOf(f.id) as HistoryMark, locale)}</span>
          )}
          <span className="row-prop-name">{f.name}</span>
          <div className="row-prop-value">
            <Cell
              type={type}
              field={f}
              row={row}
              titles={related?.titles ?? {}}
              onSave={(v) => void editRowValue(type.id, row.id, f.id, v)}
            />
          </div>
          <button
            type="button"
            className="icon-btn row-prop-eye"
            title={t("row.hideProp", { name: f.name })}
            aria-label={t("row.hideProp", { name: f.name })}
            onClick={() => setPropHidden(type.id, f.id, true)}
          >
            <EyeOff size={14} strokeWidth={1.8} />
          </button>
        </div>
      ))}
      {hidden.length > 0 && (
        <>
          <button
            type="button"
            className={`row-props-toggle row-hidden-toggle${hiddenOpen ? " open" : ""}`}
            aria-expanded={hiddenOpen}
            onClick={() => setHiddenOpen(!hiddenOpen)}
          >
            <ChevronRight size={14} strokeWidth={2} />
            {t("row.hiddenProps", { n: hidden.length })}
          </button>
          {hiddenOpen &&
            hidden.map((f) => (
              <div key={f.id} className="row-prop row-prop-hidden">
                <span className="row-prop-name">{f.name}</span>
                <div className="row-prop-value">
                  <Cell
                    type={type}
                    field={f}
                    row={row}
                    titles={related?.titles ?? {}}
                    onSave={(v) => void editRowValue(type.id, row.id, f.id, v)}
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn row-prop-eye"
                  title={t("row.showProp", { name: f.name })}
                  aria-label={t("row.showProp", { name: f.name })}
                  onClick={() => setPropHidden(type.id, f.id, false)}
                >
                  <Eye size={14} strokeWidth={1.8} />
                </button>
              </div>
            ))}
        </>
      )}
    </div>
  );
  return (
    <div className="models-view">
      <div className="content page-doc">
        <div className="doc row-doc">
          {/* Its collection's line stands for the record when it is pointed at (F9): its paragraphs, for themselves. */}
          <div
            className="row-kind"
            {...pointAttrs({ kind: "row", id: row.id }, chipTitle(type.name, titleOf(type, row)))}
          >
            {type.icon && <span>{type.icon}</span>}
            {type.name}
            <button
              type="button"
              className={`btn ghost small row-history${history ? " on" : ""}`}
              aria-pressed={history}
              onClick={() => setRowHistory(!history)}
            >
              <History size={13} strokeWidth={1.8} aria-hidden="true" />
              {t("history.title")}
            </button>
          </div>
          {type.view === "mail" ? (
            <MailView type={type} row={row} titles={related?.titles ?? {}} />
          ) : (
            <>
              {titleField && (
                <div
                  className={`row-title-wrap${markOf(titleField.id) ? " by-who" : ""}`}
                  style={tint(titleField.id)}
                >
                  {markOf(titleField.id) && (
                    <span className="blk-who">
                      {whoLabel(t, markOf(titleField.id) as HistoryMark, locale)}
                    </span>
                  )}
                  <RowTitle
                    key={row.id}
                    row={row.id}
                    field={titleField}
                    value={title}
                    placeholder={t("page.untitled")}
                    onSave={(v, from) =>
                      void editRowValue(type.id, row.id, type.titleField, v, from)
                    }
                  />
                </div>
              )}
              {mobile && (
                <div className="m-row-chips">
                  {visible.flatMap((f) => {
                    const text = chipText(f, row.values[f.id], related?.titles ?? {}, locale);
                    return text
                      ? [
                          <button
                            key={f.id}
                            type="button"
                            className="m-chip"
                            title={f.name}
                            onClick={() => setPropsSheet(true)}
                          >
                            {text}
                          </button>,
                        ]
                      : [];
                  })}
                  {props.length > 0 && (
                    <button
                      type="button"
                      className="m-chip ghost"
                      aria-haspopup="dialog"
                      onClick={() => setPropsSheet(true)}
                    >
                      {t("row.props")}
                    </button>
                  )}
                </div>
              )}
              {props.length > 0 && !mobile && (
                <button
                  type="button"
                  className={`row-props-toggle${shown ? " open" : ""}`}
                  aria-expanded={shown}
                  onClick={() => toggleRowProps(type.id)}
                >
                  <ChevronRight size={14} strokeWidth={2} />
                  {shown
                    ? t("row.hideProps")
                    : visible.length
                      ? t("row.showProps", { n: visible.length })
                      : t("row.hiddenProps", { n: hidden.length })}
                  {/* Folded, a dot for each one who changed some of them. */}
                  {!shown &&
                    [...new Set(props.flatMap((f) => markOf(f.id)?.by ?? []))].map((by) => (
                      <i key={by} className="who-dot" style={{ background: historyColor(by) }} />
                    ))}
                </button>
              )}
              {shown && !mobile && propsList}
              {related && related.groups.length > 0 && (
                <RelatedSection type={type.id} groups={related.groups} />
              )}
              <NoteTooLong id={row.id} />
              {doc && <DocEditor key={doc.id} doc={doc} />}
            </>
          )}
        </div>
      </div>
      {history && (
        <HistoryPanel
          id={row.id}
          type={type.id}
          mobile={mobile}
          onClose={() => setRowHistory(false)}
        />
      )}
      {mobile && propsSheet && (
        <BottomSheet title={t("row.props")} close={() => setPropsSheet(false)}>
          {propsList}
        </BottomSheet>
      )}
    </div>
  );
}

/** Over the text, while the note is longer than one may be: it is not saved (task 217). */
function NoteTooLong({ id }: { id: string }) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const length = useStore((s) => s.longNotes[id]?.length);
  if (length === undefined) return null;
  return (
    <p className="row-unsaved" role="status">
      {t("note.tooLong", {
        n: length.toLocaleString(locale),
        max: MAX_LONGTEXT.toLocaleString(locale),
      })}
    </p>
  );
}

/**
 * The row's title, written in place: Enter or leaving saves, Esc goes back to the one before; one that cannot be saved
 * (too long) stays as it was typed, with why under it, also after the page was left (core/unreadTyping.ts). One typed
 * over a title changed elsewhere is there again as it takes the focus, as in a cell; only Enter saves it untouched.
 */
function RowTitle({
  row,
  field,
  value,
  placeholder,
  onSave,
}: {
  row: string;
  field: DataField;
  value: string;
  placeholder: string;
  /** `from`: the title its writing started from (task 211). */
  onSave: (v: DataValue, from: DataValue) => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const whyOf = (typed: string) => {
    const read = readCell(field, typed, { lang });
    return read.ok ? null : problemText(t, read.problem, field, lang);
  };
  const [text, setText] = useState(() => unreadOf(row, field.id) ?? value);
  const [problem, setProblem] = useState(() => whyOf(text));
  const draft = useDraft(row, field);
  const undone = useRef(false);
  /** Something was typed and not saved yet; what it shows is the notice's, untouched; Enter was pressed on it. */
  const typed = useRef(false);
  const drafted = useRef(false);
  const entered = useRef(false);
  const errorId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  // Changed elsewhere (task 211): the name it has now; one being written, or that cannot be saved, stays and says what
  // it started from.
  const from = useRef(value);
  useEffect(() => {
    if (problem || (document.activeElement === ref.current && ref.current?.value !== from.current))
      return;
    from.current = value;
    setText(value);
  }, [value]);
  useGrow(ref, text);
  // Asked for as the row is made (`openNewRow`).
  const focus = useStore((s) => s.pageFocus);
  useEffect(() => {
    if (!focus || !("title" in focus)) return;
    focusAtEnd(ref.current);
    setPageFocus(null);
  }, [focus]);
  useAskBeforeLeaving(text !== value && !readCell(field, text, { lang }).ok);
  const back = () => {
    from.current = value;
    typed.current = false;
    setText(value);
    setProblem(null);
    forgetUnread(row, field.id);
  };
  const commit = () => {
    const untouched = drafted.current && !typed.current && !entered.current;
    drafted.current = false;
    entered.current = false;
    if (undone.current) {
      undone.current = false;
      return;
    }
    if (text === from.current || untouched) return back();
    const read = readCell(field, text, { lang });
    if (read.ok) {
      forgetUnread(row, field.id);
      typed.current = false;
      onSave(read.value, from.current || null);
    } else setProblem(problemText(t, read.problem, field, lang));
  };
  const gone = useRef(() => {});
  gone.current = () => {
    if (!typed.current || text === from.current) return;
    const read = readCell(field, text, { lang });
    if (read.ok) return onSave(read.value, from.current || null);
    keepUnread(row, field.id, text);
    toast(problemText(t, read.problem, field, lang));
  };
  // Before it is out of the page, when leaving it says nothing (as a cell's editor does).
  useLayoutEffect(() => () => gone.current(), []);
  return (
    <>
      <textarea
        ref={ref}
        className="doc-title"
        rows={1}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? errorId : undefined}
        onFocus={() => {
          if (text !== value || draft === undefined) return;
          drafted.current = true;
          setText(draft);
        }}
        onChange={(e) => {
          typed.current = true;
          setProblem(null);
          setText(e.target.value.replace(/\n/g, " "));
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          const doc = useStore.getState().rowDoc;
          if (doc && leavesDown(e.nativeEvent, e.currentTarget)) {
            e.preventDefault();
            intoPage(doc);
          } else if (e.key === "Enter") {
            e.preventDefault();
            entered.current = true;
            e.currentTarget.blur();
          } else if (e.key === "Escape" && text !== value) {
            e.preventDefault();
            back();
            undone.current = true;
            e.currentTarget.blur();
          }
        }}
      />
      {problem && (
        <p id={errorId} className="field-error" role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

function useGrow(ref: React.RefObject<HTMLTextAreaElement | null>, value: string) {
  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(grow, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(grow);
    o.observe(el);
    return () => o.disconnect();
  }, []);
}

/** A property's value as a chip says it: a day, an option's name, a related title, «Hecha»; nothing when empty. */
function chipText(
  f: { type: string; name: string; options?: { id: string; name: string }[] },
  v: unknown,
  titles: Record<string, string>,
  locale: string,
): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "";
  // Free text (a time zone, an address, a long line) reads badly as a chip: it stays in «Propiedades».
  if (f.type === "text" || f.type === "url" || f.type === "email" || f.type === "phone") return "";
  if (f.type === "checkbox") return v === true ? f.name : "";
  if (f.type === "date" && typeof v === "string")
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(new Date(`${v.slice(0, 10)}T12:00:00Z`));
  const one = (x: unknown) =>
    f.options?.find((o) => o.id === x)?.name ??
    titles[String(x)] ??
    (typeof x === "string" ? x : "");
  const text = (Array.isArray(v) ? v.map(one) : [one(v)]).filter(Boolean).join(", ");
  return typeof v === "number" ? String(v) : text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
