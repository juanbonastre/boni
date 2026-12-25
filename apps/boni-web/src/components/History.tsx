import { SYSTEM_COLUMNS } from "@boni/views";
import { ChevronLeft, ListChecks, RotateCcw, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type DataType, type DataValue, fieldEditable } from "../core/agent.ts";
import type { RowHistory } from "../core/audit.ts";
import { alignBlame, fieldMarks, type HistoryMark } from "../core/blame.ts";
import { moment } from "../core/format.ts";
import type { T } from "../i18n.ts";
import {
  agentApi,
  focusHistory,
  putBack,
  setHistoryMarks,
  showAudit,
  showTab,
  useStore,
} from "../store.ts";
import { whoColor, whoName } from "./Dash.tsx";
import { systemText } from "./DatabaseBlock.tsx";
import { useDialogFocus } from "./dialogFocus.ts";
import { typedText } from "./StaleNotice.tsx";

/**
 * A row's history (decided 2026-10-24), beside its page: who did what, every change, its system columns (nobody edits
 * them), and who saw it and what of it. While it is open the page itself shows who wrote what, in each one's colour
 * (decided 2026-10-30; `core/blame.ts`), and a click on one of them in the legend lights only theirs. On the phone it
 * is a sheet over the whole screen: the page is behind it, as it was, and the legend only says how much is each one's.
 * Each edit says what its fields held before it, and «Recuperar» puts one back as an edit of now (task 220).
 */
export function HistoryPanel({
  id,
  type,
  mobile = false,
  onClose,
}: {
  id: string;
  type: string;
  mobile?: boolean;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const doc = useStore((s) => s.rowDoc);
  const focus = useStore((s) => s.historyMarks?.focus ?? null);
  const locale = lang === "en" ? "en-GB" : "es-ES";
  const [h, setH] = useState<RowHistory | null | "loading" | "error">("loading");
  const body = useRef<HTMLDivElement>(null);
  /** A value put back: the history again with it, and the focus kept in the panel (its button is no longer there). */
  const recovered = () => {
    body.current?.focus({ preventScroll: true });
    void agentApi
      .rowHistory(id)
      .then((now) => now && setH(now))
      .catch(() => undefined);
  };
  useEffect(() => {
    setH("loading");
    agentApi
      .rowHistory(id)
      .then(setH)
      .catch(() => setH("error"));
  }, [id]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const d = h && typeof h === "object" ? h : null;
  // The page in the colours of who wrote it while the panel is open (its text as it was when it opened).
  useEffect(() => {
    if (!d || mobile) return;
    setHistoryMarks({
      blocks: alignBlame(doc?.spec.blocks ?? [], d.blame, d.automations),
      fields: fieldMarks(d),
    });
    return () => setHistoryMarks(null);
  }, [d, doc?.id, mobile]);
  const when = (at: number) => moment(at, locale);
  return (
    <HistoryFrame t={t} mobile={mobile} onClose={onClose}>
      <div className="panel-body audit-detail" ref={body} tabIndex={-1}>
        {h === "loading" && <div className="page-loading" role="status" aria-busy="true" />}
        {(h === "error" || h === null) && <p className="muted">{t("history.unavailable")}</p>}
        {d && (
          <>
            <h3 className="models-sub">{t("history.whoDid")}</h3>
            <Legend t={t} d={d} focus={focus} still={mobile} />
            <h3 className="models-sub">{t("history.changes")}</h3>
            <ul className="audit-seen">
              {[...d.changes].reverse().map((c) => (
                <li key={c.seq}>
                  <span>
                    <i className="who-dot" style={{ background: historyColor(c.by) }} />
                    {whoName(t, c.by, d.automations[c.by])} · {t(`activity.kind.${c.kind}`)}
                  </span>
                  <span className="muted small">
                    {when(c.at)}
                    {c.fields.length
                      ? ` · ${c.fields.map((f) => d.names.fields[f] ?? f).join(", ")}`
                      : ""}
                    {c.body ? ` · ${t("history.text")}` : ""}
                  </span>
                  {c.kind === "update" && (
                    <Before
                      change={c}
                      id={id}
                      type={type}
                      titles={d.names.titles}
                      done={recovered}
                    />
                  )}
                </li>
              ))}
            </ul>
            {d.columns && (
              <dl className="history-cols">
                {SYSTEM_COLUMNS.map((c) => {
                  const text = systemText(t, c, d.columns ?? undefined, locale, lang);
                  return text ? (
                    <div key={c}>
                      <dt>{t(`sys.${c}`)}</dt>
                      <dd>{text}</dd>
                    </div>
                  ) : null;
                })}
              </dl>
            )}
            <h3 className="models-sub">{t("history.seenBy")}</h3>
            {d.seenBy.length === 0 ? (
              <p className="small">{t("history.nobody")}</p>
            ) : (
              <ul className="audit-seen">
                {d.seenBy.slice(0, 50).map((s) => (
                  <li key={s.action}>
                    <span>{whoName(t, s.by)}</span>
                    <span className="muted small">
                      {when(s.at)}
                      {s.fields.length
                        ? ` · ${s.fields.map((f) => d.names.fields[f] ?? f).join(", ")}`
                        : ""}
                    </span>
                    <span className={`small ${s.body === "text" ? "audit-text" : "audit-notext"}`}>
                      {s.body === "text" ? t("audit.withText") : t("audit.withoutText")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                // On the phone «Auditoría» is in Boni's place, not in «Páginas».
                if (mobile) {
                  onClose();
                  showTab("boni");
                }
                showAudit({ type });
              }}
            >
              <ListChecks size={14} strokeWidth={1.8} aria-hidden="true" />
              {t("history.openAudit")}
            </button>
          </>
        )}
      </div>
    </HistoryFrame>
  );
}

/**
 * What an edit's fields held before it, each with «Recuperar»; not the ones that hold the same now. Nothing where the
 * row is read only.
 */
function Before({
  change,
  id,
  type,
  titles,
  done,
}: {
  change: RowHistory["changes"][number];
  id: string;
  type: string;
  titles: Record<string, string>;
  done: () => void;
}) {
  const t = useStore((s) => s.t);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const def: DataType | undefined = useStore((s) => s.dataTypes?.find((x) => x.id === type));
  const row = useStore((s) => s.row);
  const [busy, setBusy] = useState(false);
  if (!def || row?.id !== id || change.was === undefined) return null;
  const now = (f: string) => {
    const v = row.values[f] ?? null;
    // A long text comes cut to its start (audit.ts `WAS_TEXT`): the same start may still be another text.
    return JSON.stringify(typeof v === "string" ? v.slice(0, 200) : v);
  };
  const fields = def.fields.flatMap((f) => {
    const v = change.was?.[f.id];
    if (v === undefined || !fieldEditable(def, f.id, row)) return [];
    const long = typeof v === "string" && v.length >= 200;
    return !long && JSON.stringify(v) === now(f.id) ? [] : [{ f, v }];
  });
  const text = change.body && !def.system && !def.readOnly;
  if (!fields.length && !text) return null;
  const back = async (field: string | null) => {
    setBusy(true);
    if (await putBack(type, id, change.seq, field)) done();
    setBusy(false);
  };
  const line = (field: string | null, name: string, value: string) => (
    <li key={field ?? "$text"}>
      <span className="history-was-text">
        {name}
        {value && <span className="muted">: {value}</span>}
      </span>
      <button
        type="button"
        className="btn ghost small"
        disabled={busy}
        aria-label={`${t("history.putBack")}: ${name}${value ? ` · ${value}` : ""}`}
        onClick={() => void back(field)}
      >
        <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
        {t("history.putBack")}
      </button>
    </li>
  );
  return (
    <ul className="history-was" aria-label={t("history.before")}>
      {fields.map(({ f, v }) =>
        line(f.id, f.name, typedText(f, v as DataValue, titles, locale) || t("auto.value.empty")),
      )}
      {text && line(null, t("history.theText"), "")}
    </ul>
  );
}

/** The focus comes into the sheet as it opens, off what is behind it. */
const focusIn = (el: HTMLElement | null) => el?.focus({ preventScroll: true });

/** Where the history shows: a panel beside the page; on the phone, a sheet over the whole screen with its Back. */
function HistoryFrame({
  t,
  mobile,
  onClose,
  children,
}: {
  t: T;
  mobile: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const focus = useDialogFocus<HTMLDivElement>();
  // A panel opened over it (a record, a chart) takes its place until it closes.
  const under = useStore((s) => s.panel != null && !s.panelAway);
  if (mobile)
    return createPortal(
      <div
        ref={focus}
        className="m-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={t("history.title")}
      >
        <header className="m-top">
          <button
            type="button"
            className="m-icon"
            ref={focusIn}
            onClick={onClose}
            title={t("mobile.back")}
            aria-label={t("mobile.back")}
          >
            <ChevronLeft size={26} strokeWidth={1.8} />
          </button>
          <h1 className="m-title">{t("history.title")}</h1>
        </header>
        <div className="m-sheet-body">{children}</div>
      </div>,
      document.querySelector(".m-app") ?? document.body,
    );
  const panel = (
    <aside
      className="side-panel history-panel"
      aria-label={t("history.title")}
      style={under ? { display: "none" } : undefined}
    >
      <header className="panel-head">
        <h2>{t("history.title")}</h2>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          title={t("models.close")}
          aria-label={t("models.close")}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </header>
      {children}
    </aside>
  );
  // A side panel like the others (task 225, problem 506): beside the main area, from its top; in the peek, in place.
  const app = document.querySelector(".app");
  return app ? createPortal(panel, app) : panel;
}

/** Each one who wrote here, in their colour, with how much is theirs; a click lights only theirs (`still`: none does). */
function Legend({
  t,
  d,
  focus,
  still,
}: {
  t: T;
  d: RowHistory;
  focus: string | null;
  still: boolean;
}) {
  const lines = new Map<string, number>();
  for (const l of d.blame) if (l.text.trim()) lines.set(l.by, (lines.get(l.by) ?? 0) + 1);
  const props = new Map<string, number>();
  for (const m of Object.values(fieldMarks(d))) props.set(m.by, (props.get(m.by) ?? 0) + 1);
  const who = [...new Set([...lines.keys(), ...props.keys()])].sort(
    (a, b) =>
      (lines.get(b) ?? 0) + (props.get(b) ?? 0) * 3 - (lines.get(a) ?? 0) - (props.get(a) ?? 0) * 3,
  );
  if (!who.length) return <p className="small">{t("history.nobody")}</p>;
  return (
    <div className="who-legend">
      {who.map((by) => {
        const n = lines.get(by) ?? 0;
        const p = props.get(by) ?? 0;
        const what = (
          <>
            <i className="who-dot" />
            <span className="who-chip-name">{whoName(t, by, d.automations[by])}</span>
            <span className="muted small">
              {[
                n ? t(n === 1 ? "history.line" : "history.lines", { n }) : "",
                p ? t(p === 1 ? "history.prop" : "history.props", { n: p }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        );
        const colour = { "--who": historyColor(by) } as CSSProperties;
        if (still)
          return (
            <div key={by} className="who-chip still" style={colour}>
              {what}
            </div>
          );
        return (
          <button
            key={by}
            type="button"
            className={`who-chip${focus === by ? " on" : ""}${focus && focus !== by ? " off" : ""}`}
            aria-pressed={focus === by}
            style={colour}
            onClick={() => {
              focusHistory(by);
              // Their first part brought into view (the text can be long).
              requestAnimationFrame(() =>
                document
                  .querySelector(".row-doc .by-who")
                  ?.scrollIntoView({ block: "center", behavior: "smooth" }),
              );
            }}
          >
            {what}
          </button>
        );
      })}
      {!still && (
        <p className="muted small">{focus ? t("history.focusOff") : t("history.focusHint")}</p>
      )}
    </div>
  );
}

/** A colour per one who writes: the user's own, every model and assistant as everywhere else in Boni. */
export function historyColor(by: string): string {
  if (by.startsWith("user:")) return "var(--c6)";
  if (by === "import") return "var(--compare)";
  if (by.startsWith("automation:")) return "var(--c5)";
  return whoColor(by);
}

/** «Who · when», for the label a coloured block shows under the pointer. */
export function whoLabel(t: T, m: HistoryMark, locale: string): string {
  const at = moment(m.at, locale);
  const who = (by: string) => whoName(t, by, m.names?.[by]);
  const also = m.others.length ? ` (+ ${m.others.map(who).join(", ")})` : "";
  return `${who(m.by)}${also} · ${at}`;
}
