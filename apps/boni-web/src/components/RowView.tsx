import { MAX_LONGTEXT } from "@boni/entities";
import { ChevronRight, ExternalLink, Eye, EyeOff, History, Mail, Phone } from "lucide-react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DataField, DataType, DataValue } from "../core/agent.ts";
import { durationWords } from "../core/answers.ts";
import type { HistoryMark } from "../core/blame.ts";
import { focusAtEnd, leavesDown } from "../core/caret.ts";
import { problemText, readCell } from "../core/cellInput.ts";
import { showValue } from "../core/cellText.ts";
import { titleShown } from "../core/fileName.ts";
import { localeOf, moment } from "../core/format.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import { inOneLine, pasteClean } from "../core/pasteLine.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { dayText, linkedName } from "../core/recordLine.ts";
import { forgetUnread, keepUnread, unreadOf } from "../core/unreadTyping.ts";
import { contactLink, openContact, openUrl } from "../host.ts";
import {
  editRowValue,
  loadDataTypes,
  openLinked,
  readRow,
  setPageFocus,
  setPropHidden,
  setRowHistory,
  toast,
  toggleRowProps,
  usePageFocus,
  useStore,
} from "../store.ts";
import { useBeside, useOpenRow } from "./beside.ts";
import { Cell, SaysEmpty, useDraft } from "./DatabaseBlock.tsx";
import { HistoryPanel, historyColor, whoLabel } from "./History.tsx";
import { RowFile } from "./Images.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { MailView } from "./MailView.tsx";
import { BottomSheet, titleOf } from "./MobileParts.tsx";
import { DocEditor, framedByTab, intoPage, PageLoading } from "./PageView.tsx";
import { Part } from "./Part.tsx";
import { RelatedSection, useRelated } from "./Related.tsx";
import { RowChip } from "./RowChip.tsx";
import { useLargeTitle } from "./titleInView.tsx";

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
  // Beside its table (task 231) it is drawn the same, but for what the panel's head has.
  const beside = useBeside();
  const at = useOpenRow();
  const row = at?.row;
  const doc = at?.doc;
  const related = at?.related;
  const titles = useRelated(at);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const history = useStore((s) => s.rowHistory) && !beside;
  // On the phone the properties are chips under the title; a tap opens them all in a sheet (decided 2026-10-31).
  const [propsSheet, setPropsSheet] = useState(false);
  /** The property the sheet was opened at, by its chip. */
  const [propAt, setPropAt] = useState<string | null>(null);
  const openProps = (at: string | null) => {
    setPropAt(at);
    setPropsSheet(true);
  };
  /** A record a relation names: here too beside its table, the table in sight (task 344). */
  const openLink = (id: string, target: string) =>
    void openLinked(id, target, beside, () => setPropsSheet(false));
  const fresh = useStore((s) => s.rowNew !== null && s.rowNew === row?.id);
  // With History open, each property in the colour of who changed it last (decided 2026-10-30).
  const marks = useStore((s) => (beside ? null : s.historyMarks));
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  const markOf = (field: string) => {
    const m = marks?.fields[field];
    return m && (!marks?.focus || marks.focus === m.by) ? m : null;
  };
  const tint = (field: string) => {
    const m = markOf(field);
    return m ? ({ "--who": historyColor(m.by) } as React.CSSProperties) : undefined;
  };
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === at?.type));
  const failed = useStore((s) =>
    !at || (row && s.dataTypes)
      ? null
      : (s.notLoaded[`row:${at.id}`] ?? (s.dataTypes ? null : s.notLoaded.types)),
  );
  if (at && failed)
    return (
      <div className="content page-doc">
        <LoadFailed
          failed={failed}
          again={() =>
            Promise.all([type ? null : loadDataTypes(), row ? null : readRow(at.type, at.id)])
          }
          className="doc"
        />
      </div>
    );
  if (!row || !type)
    return (
      <div className="content page-doc">
        <PageLoading />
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
        <div
          key={f.id}
          data-prop={f.id}
          className={`row-prop${markOf(f.id) ? " by-who" : ""}`}
          style={tint(f.id)}
        >
          {markOf(f.id) && (
            <span className="blk-who">{whoLabel(t, markOf(f.id) as HistoryMark, locale)}</span>
          )}
          <span className="row-prop-name">{f.name}</span>
          <PropValue check={mobile && f.type === "checkbox"}>
            <Part on={row}>
              <Cell
                type={type}
                field={f}
                row={row}
                titles={titles}
                onSave={(v) => void editRowValue(type.id, row.id, f.id, v)}
                onOpen={openLink}
                whole
              />
            </Part>
          </PropValue>
          {mobile && <ContactButton field={f} value={row.values[f.id]} />}
          <button
            type="button"
            className="icon-btn row-prop-eye"
            title={t("row.hideProp", { name: f.name })}
            aria-label={t("row.hideProp", { name: f.name })}
            onClick={() => setPropHidden(type.id, f.id, true)}
          >
            <EyeOff size={14} strokeWidth={1.8} />
            {mobile && <span>{t("row.hide")}</span>}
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
                <PropValue check={mobile && f.type === "checkbox"}>
                  <Part on={row}>
                    <Cell
                      type={type}
                      field={f}
                      row={row}
                      titles={titles}
                      onSave={(v) => void editRowValue(type.id, row.id, f.id, v)}
                      onOpen={openLink}
                      whole
                    />
                  </Part>
                </PropValue>
                <button
                  type="button"
                  className="icon-btn row-prop-eye"
                  title={t("row.showProp", { name: f.name })}
                  aria-label={t("row.showProp", { name: f.name })}
                  onClick={() => setPropHidden(type.id, f.id, false)}
                >
                  <Eye size={14} strokeWidth={1.8} />
                  {mobile && <span>{t("row.show")}</span>}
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
          {/* Its collection is said once, in the top bar's path, which opens it (task 242). This line stands for the
              record when it is pointed at (F9): its paragraphs, for themselves. */}
          {!beside && (
            <div
              className="row-kind"
              {...pointAttrs({ kind: "row", id: row.id }, chipTitle(type.name, titleOf(type, row)))}
            >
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
          )}
          {type.view === "mail" ? (
            <Part on={row}>
              <MailView type={type} row={row} titles={titles} />
            </Part>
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
                    type={type}
                    field={titleField}
                    value={title}
                    placeholder={t("page.untitled")}
                    onSave={(v, from) =>
                      void editRowValue(type.id, row.id, type.titleField, v, from)
                    }
                  />
                </div>
              )}
              {mobile &&
                visible.map((f) => {
                  const sha = row.values[f.id];
                  return (
                    f.type === "file" &&
                    typeof sha === "string" && (
                      <RowFile key={f.id} sha={sha} name={title || t("db.file")} />
                    )
                  );
                })}
              {mobile && (
                <div className="m-row-chips">
                  {visible.map((f) => (
                    <ContactButton key={f.id} field={f} value={row.values[f.id]} chip />
                  ))}
                  {visible.flatMap((f) => {
                    const said = chipText(t, f, row.values[f.id], titles, locale, lang);
                    // A new one says which days it has to fill (327).
                    const text =
                      said ||
                      (fresh && WHEN.has(f.type) && blank(row.values[f.id])
                        ? `${f.name}: ${t("db.emptyWord")}`
                        : "");
                    return text
                      ? [
                          <button
                            key={f.id}
                            type="button"
                            className={`m-chip${said ? "" : " ghost"}`}
                            title={f.name}
                            onClick={() => openProps(f.id)}
                          >
                            <RowChip
                              type={type}
                              field={f}
                              values={row.values}
                              text={text}
                              lang={locale.slice(0, 2)}
                            />
                          </button>,
                        ]
                      : [];
                  })}
                  {props.length > 0 && (
                    <button
                      type="button"
                      className="m-chip ghost"
                      aria-haspopup="dialog"
                      onClick={() => openProps(null)}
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
              {related && (related.groups.length > 0 || !!related.missing) && (
                <Part on={related}>
                  <RelatedSection
                    id={row.id}
                    type={type.id}
                    groups={related.groups}
                    missing={related.missing}
                  />
                </Part>
              )}
              <NoteTooLong id={row.id} />
              {doc && (
                <Part key={doc.id} on={doc}>
                  <DocEditor doc={doc} />
                </Part>
              )}
            </>
          )}
        </div>
      </div>
      {history && (
        <Part look="over" close={() => setRowHistory(false)}>
          <HistoryPanel
            id={row.id}
            type={type.id}
            mobile={mobile}
            onClose={() => setRowHistory(false)}
          />
        </Part>
      )}
      {mobile && propsSheet && (
        <BottomSheet title={t("row.props")} close={() => setPropsSheet(false)}>
          <SaysEmpty.Provider value>
            {propAt && <PropShown field={propAt} />}
            {propsList}
          </SaysEmpty.Provider>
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

const blank = (v: DataValue | undefined) => v === null || v === undefined || v === "";
const WHEN = new Set(["date", "time", "datetime"]);

/** Where a property's value is; a box to tick is ticked by a tap anywhere in it. */
function PropValue({ check, children }: { check: boolean; children: ReactNode }) {
  return check ? (
    // biome-ignore lint/a11y/noLabelWithoutControl: its box is the cell inside it
    <label className="row-prop-value">{children}</label>
  ) : (
    <div className="row-prop-value">{children}</div>
  );
}

/** The sheet opens where the property of the chip tapped is. */
function PropShown({ field }: { field: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const at = ref.current?.parentElement?.querySelector(`[data-prop="${CSS.escape(field)}"]`);
    at?.scrollIntoView({ block: "nearest" });
    at?.querySelector<HTMLElement>(".row-prop-value :is(button, input)")?.focus();
  }, [field]);
  return <span ref={ref} hidden />;
}

/** Calls, writes to or opens what a property holds (251): beside its value, and under the title as a chip. */
function ContactButton({
  field,
  value,
  chip = false,
}: {
  field: DataField;
  value: DataValue | undefined;
  chip?: boolean;
}) {
  const t = useStore((s) => s.t);
  if (typeof value !== "string" || !value.trim()) return null;
  const kind = field.type;
  if (kind !== "phone" && kind !== "email" && kind !== "url") return null;
  const link = kind === "url" ? null : contactLink(kind, value);
  if (kind !== "url" && !link) return null;
  const word = t(kind === "phone" ? "row.call" : kind === "email" ? "row.write" : "row.openWeb");
  const Icon = kind === "phone" ? Phone : kind === "email" ? Mail : ExternalLink;
  return (
    <button
      type="button"
      className={chip ? "m-chip m-contact" : "m-icon m-contact"}
      aria-label={`${word}: ${value}`}
      onClick={() =>
        void (link ? openContact(link) : openUrl(value.trim())).then(
          (r) => r === "error" && toast(t("row.linkFailed")),
        )
      }
    >
      <Icon size={chip ? 15 : 20} strokeWidth={1.8} aria-hidden="true" />
      {chip && word}
    </button>
  );
}

/**
 * The row's title, written in place: Enter or leaving saves, Esc goes back to the one before; one that cannot be saved
 * (too long) stays as it was typed, with why under it, also after the page was left (core/unreadTyping.ts). One typed
 * over a title changed elsewhere is there again as it takes the focus, as in a cell; only Enter saves it untouched.
 */
function RowTitle({
  row,
  type,
  field,
  value,
  placeholder,
  onSave,
}: {
  row: string;
  type: DataType;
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
  const [writing, setWriting] = useState(false);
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
  const beside = useBeside();
  const doc = useOpenRow()?.doc;
  // The top bar says the screen's name, not that of the row beside it.
  useLargeTitle(ref, !beside);
  useGrow(ref, text);
  // Asked for as the row is made (`openNewRow`).
  const focus = usePageFocus(beside);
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
        dir="auto"
        {...framedByTab}
        rows={1}
        // Read, not being written, a file's name says what it hides (541).
        value={writing ? text : titleShown(type, text)}
        placeholder={placeholder}
        aria-label={t("page.name")}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? errorId : undefined}
        onFocus={() => {
          setWriting(true);
          if (text !== value || draft === undefined) return;
          drafted.current = true;
          setText(draft);
        }}
        onChange={(e) => {
          typed.current = true;
          setProblem(null);
          setText(inOneLine(e.target.value));
        }}
        onPaste={(e) => pasteClean(e, inOneLine)}
        onBlur={() => {
          setWriting(false);
          commit();
        }}
        onKeyDown={(e) => {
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

/** Read badly as a chip, or with a place of their own: a mail or a number (its button), a file (seen or opened). */
const OWN_PLACE = new Set(["text", "longtext", "url", "email", "phone", "file"]);

/** A property's value as a chip says it: a day, an option's name, a related title, «Hecha»; nothing when empty. */
function chipText(
  t: (key: string) => string,
  f: { type: string; name: string; options?: { id: string; name: string }[] },
  v: unknown,
  titles: Record<string, string>,
  locale: string,
  lang: string,
): string {
  if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "";
  // Free text (a time zone, an address, a long line) reads badly as a chip: it stays in «Propiedades».
  if (OWN_PLACE.has(f.type)) return "";
  if (f.type === "checkbox") return v === true ? f.name : "";
  if (f.type === "date" && typeof v === "string") return dayText(v.slice(0, 10), lang);
  if (f.type === "datetime" && typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? "" : moment(ms, locale);
  }
  if (f.type === "dates" && Array.isArray(v)) return v.map((d) => dayText(d, lang)).join(", ");
  if (f.type === "duration" && typeof v === "number") return durationWords(v);
  if (typeof v === "number" || (typeof v === "object" && !Array.isArray(v)))
    return showValue(f as DataField, v as DataValue, locale);
  const one = (x: unknown) =>
    f.type === "relation"
      ? linkedName(titles[String(x)], t)
      : (f.options?.find((o) => o.id === x)?.name ?? (typeof x === "string" ? x : ""));
  const text = (Array.isArray(v) ? v.map(one) : [one(v)]).filter(Boolean).join(", ");
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
