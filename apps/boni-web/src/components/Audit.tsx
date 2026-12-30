import { ShieldAlert, ShieldCheck, Undo2, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  type AuditAction,
  type AuditDetail,
  type AuditNames,
  type AuditSeen,
  actorKind,
  type HandChange,
} from "../core/audit.ts";
import { useBackLayer } from "../core/back.ts";
import { localeOf, moment } from "../core/format.ts";
import { whyText } from "../core/runText.ts";
import type { T } from "../i18n.ts";
import {
  type AuditFilter,
  agentApi,
  errorText,
  openCollection,
  openPage,
  openRow,
  showAudit,
  toast,
  undoHand,
  useStore,
} from "../store.ts";
import { whoColor, whoName } from "./Dash.tsx";
import { LargeHeading } from "./titleInView.tsx";
import { UndoByDialog } from "./UndoBy.tsx";

const WHO = [
  { key: "all", by: {} },
  { key: "models", by: { who: "model:" } },
  { key: "mcp", by: { who: "mcp:" } },
  { key: "boni", by: { by: "agent" } },
  { key: "automations", by: { who: "automation:" } },
  { key: "people", by: { who: "user:" } },
] as const;
const PAGE = 50;

/**
 * «Auditoría» (decided 2026-10-24): every action of anyone, as a read-only collection: when, who (each kind of actor in
 * its colour), what, and on what (the collections and records it saw, what it changed). A row opens its detail on
 * the right: what reached the actor field by field (the note's text or not), what it wrote (a model's own answer
 * included), its arguments and whether it was allowed. What persons changed by hand is among them, by the record and
 * the fields, with «Deshacer» while nothing changed it since (task 222). «Deshacer lo que hizo…» takes back all of one
 * of them since a moment (UndoBy.tsx). The chains are verified on demand.
 */
export function AuditView({ filter }: { filter: AuditFilter }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const types = useStore((s) => s.dataTypes);
  const [rows, setRows] = useState<AuditAction[]>([]);
  const [changes, setChanges] = useState<HandChange[]>([]);
  const [names, setNames] = useState<AuditNames>({ types: {}, fields: {}, titles: {} });
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<number | null>(null);
  const [verified, setVerified] = useState<boolean | null | "checking">(null);
  const [undoing, setUndoing] = useState(false);
  const load = async (older = false) => {
    setLoading(true);
    try {
      const before = older ? rows.at(-1)?.seq : undefined;
      const beforeOp = older ? changes.at(-1)?.seqs.at(-1) : undefined;
      const r = await agentApi.auditActions({
        ...filter,
        ...(before ? { before } : {}),
        ...(beforeOp ? { beforeOp } : {}),
        limit: PAGE,
      });
      setRows((x) => (older ? [...x, ...r.actions] : r.actions));
      setChanges((x) => (older ? [...x, ...r.changes] : r.changes));
      setNames((n) =>
        older
          ? {
              types: { ...n.types, ...r.names.types },
              fields: { ...n.fields, ...r.names.fields },
              titles: { ...n.titles, ...r.names.titles },
            }
          : r.names,
      );
      setMore(r.more ?? r.actions.length === PAGE);
      setError(null);
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setOpen(null);
    void load();
  }, [filter.who, filter.by, filter.type, filter.run]);
  const verify = async () => {
    setVerified("checking");
    try {
      setVerified(await agentApi.auditVerify());
    } catch (e) {
      setVerified(null);
      toast(errorText(t, e));
    }
  };
  const when = (at: number) => moment(at, localeOf(lang));
  const whoKey =
    WHO.find((w) =>
      "who" in w.by
        ? w.by.who === filter.who
        : "by" in w.by
          ? w.by.by === filter.by
          : !filter.who && !filter.by,
    )?.key ?? "all";
  // Both lists as one, the newest first.
  const lines = [
    ...rows.map((action) => ({ at: action.at, action })),
    ...changes.map((change) => ({ at: change.at, change })),
  ].sort((a, b) => b.at - a.at);
  const actionRow = (a: AuditAction) => (
    <button
      key={a.seq}
      type="button"
      className={`audit-tr${open === a.seq ? " on" : ""}${a.decision === "deny" || failure(a) ? " denied" : ""}`}
      onClick={() => setOpen(open === a.seq ? null : a.seq)}
    >
      <span className="muted">{when(a.at)}</span>
      <span className="audit-who">
        <span className="audit-dot" style={{ background: whoColor(a.by) }} />
        <span className="audit-ellipsis">{whoName(t, a.by)}</span>
      </span>
      <span className="audit-ellipsis" title={actionTitle(t, a)}>
        {actionTitle(t, a)}
      </span>
      <span className="audit-ellipsis muted">{actionOn(t, a, names)}</span>
    </button>
  );
  return (
    <div className="models-view">
      <div className="content dash">
        <header className="dash-head">
          <LargeHeading className="dash-title">{t("audit.title")}</LargeHeading>
          {verified === true && (
            <span className="audit-chain ok">
              <ShieldCheck size={14} strokeWidth={1.8} aria-hidden="true" />
              {t("audit.verified")}
            </span>
          )}
          {verified === false && (
            <span className="audit-chain bad">
              <ShieldAlert size={14} strokeWidth={1.8} aria-hidden="true" />
              {t("audit.broken")}
            </span>
          )}
          {verified !== true && verified !== false && (
            <button
              type="button"
              className="btn ghost small"
              disabled={verified === "checking"}
              onClick={() => void verify()}
            >
              {verified === "checking" ? t("audit.verifying") : t("audit.verify")}
            </button>
          )}
        </header>
        <div className="audit-filters">
          <span className="segmented" role="radiogroup" aria-label={t("audit.who")}>
            {WHO.map((w) => (
              <button
                key={w.key}
                type="button"
                role="radio"
                aria-checked={whoKey === w.key}
                className={whoKey === w.key ? "on" : ""}
                onClick={() =>
                  showAudit({ ...(filter.type ? { type: filter.type } : {}), ...w.by })
                }
              >
                {t(`audit.whoKind.${w.key}`)}
              </button>
            ))}
          </span>
          <select
            className="audit-type"
            aria-label={t("audit.collection")}
            value={filter.type ?? ""}
            onChange={(e) => {
              const { type: _t, ...rest } = filter;
              showAudit(e.target.value ? { ...rest, type: e.target.value } : rest);
            }}
          >
            <option value="">{t("audit.allCollections")}</option>
            {(types ?? []).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          {filter.run && (
            <button
              type="button"
              className="btn ghost small"
              onClick={() => {
                const { run: _r, ...rest } = filter;
                showAudit(rest);
              }}
            >
              {t("audit.oneRun")}
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="btn ghost small audit-undo-by"
            aria-haspopup="dialog"
            onClick={() => setUndoing(true)}
          >
            <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
            {t("audit.by.open")}
          </button>
        </div>
        {error && (
          <p className="decide-error" role="alert">
            {error}
          </p>
        )}
        {!error && !loading && lines.length === 0 && <p className="muted">{t("audit.empty")}</p>}
        {lines.length > 0 && (
          <div className="audit-table" data-boni-action="entities.changes">
            <div className="audit-tr audit-th" aria-hidden="true">
              <span>{t("audit.col.when")}</span>
              <span>{t("audit.col.who")}</span>
              <span>{t("audit.col.what")}</span>
              <span>{t("audit.col.on")}</span>
            </div>
            {lines.map((l) =>
              "change" in l ? (
                <ChangeRow
                  key={`op${l.change.seqs[0]}`}
                  t={t}
                  c={l.change}
                  names={names}
                  when={when(l.change.at)}
                  onUndone={() => void load()}
                />
              ) : (
                actionRow(l.action)
              ),
            )}
          </div>
        )}
        {loading && <div className="page-loading" role="status" aria-busy="true" />}
        {more && !loading && (
          <button type="button" className="btn audit-more" onClick={() => void load(true)}>
            {t("audit.more")}
          </button>
        )}
      </div>
      {undoing && <UndoByDialog onClose={() => setUndoing(false)} onDone={() => void load()} />}
      {open !== null && <ActionPanel t={t} seq={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** A change a person made by hand, or an automation by its run: what, on which record and in what of it, and «Deshacer» while it can be. */
function ChangeRow({
  t,
  c,
  names,
  when,
  onUndone,
}: {
  t: T;
  c: HandChange;
  names: AuditNames;
  when: string;
  onUndone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // A collection's own change is said by the collection; a page by its title, in «Páginas».
  const schema = c.kind === "schema" || c.kind === "schema-create";
  const page = c.type === "page";
  const title = schema
    ? names.types[c.type] || t("audit.oneCollection")
    : names.titles[c.target] || t(page ? "page.untitled" : "audit.oneRecord");
  const fields = [
    ...(c.kind === "update" ? c.fields.map((f) => names.fields[f]).filter((f) => !!f) : []),
    ...(c.kind === "update" && c.body ? [t("audit.theText")] : []),
  ];
  const what = t(c.undoing ? "audit.did.undo" : `audit.did.${c.kind}`);
  const all = [what, ...(fields.length ? [fields.join(", ")] : [])].join(" · ");
  return (
    <div className={`audit-tr audit-change${c.undone ? " undone" : ""}`}>
      <span className="muted">{when}</span>
      <span className="audit-who">
        <span className="audit-dot" style={{ background: whoColor(c.by) }} />
        <span className="audit-ellipsis">{whoName(t, c.by, c.name)}</span>
      </span>
      <span className="audit-change-what" title={all}>
        <span className="audit-ellipsis">
          {what}
          {fields.length > 0 && <span className="muted"> · {fields.join(", ")}</span>}
        </span>
        {c.undone && <span className="muted">{t("log.change.undone")}</span>}
      </span>
      <span className="audit-change-on">
        <span className="audit-ellipsis muted">
          {names.types[c.type] && !schema ? `${names.types[c.type]} · ` : ""}
          {c.type &&
          c.kind !== "delete" &&
          c.kind !== "purge" &&
          (!schema || names.types[c.type]) ? (
            <button
              type="button"
              className="link-btn"
              onClick={() =>
                schema
                  ? openCollection(c.type)
                  : void (page ? openPage(c.target) : openRow(c.type, c.target))
              }
            >
              {title}
            </button>
          ) : (
            title
          )}
        </span>
        {c.undoable && !c.undoing && (
          <button
            type="button"
            className="btn ghost small"
            disabled={busy}
            aria-label={`${t("toast.undo")}: ${what} ${title}`}
            onClick={() => {
              setBusy(true);
              void undoHand(c.seqs).then(() => {
                setBusy(false);
                onUndone();
              });
            }}
          >
            {t("toast.undo")}
          </button>
        )}
      </span>
    </div>
  );
}

/** An action that did not go through though it was allowed: its fixed code (a model that did not answer), or null. */
const failure = (a: AuditAction): string | null =>
  a.result && "error" in a.result && a.result.error ? String(a.result.error) : null;

/** The months kept that made Boni take old points away (`observations.expire` in the server's keeper.ts); 0: not that. */
const keptMonths = (a: AuditAction) => Number(/^keep (\d+) months$/.exec(a.rule ?? "")?.[1] ?? 0);

/** What an action was, in words: «Buscó «dentista»», «Leyó un correo», «Creó», «Descargó una web». */
export function actionTitle(t: T, a: AuditAction): string {
  const verb = t(`audit.tool.${a.tool}`);
  const known = verb !== `audit.tool.${a.tool}`;
  const query = a.target?.query;
  const base = known ? verb : a.tool;
  if (a.decision === "deny") return t("audit.deniedAction", { what: base });
  const said = query ? `${base} «${query}»` : base;
  // Who decided it, when it took a proposal; and that it failed, with why in words, never its code.
  const failed = failure(a);
  if (failed) return t("audit.failedAction", { what: said, why: whyText(t, failed) });
  if (a.accepted)
    return t(a.accepted === "alone" ? "audit.acceptedAlone" : "audit.acceptedByYou", {
      what: said,
    });
  return said;
}

/** What it was on: the collections and how many records it saw (with the text or not), and what it changed. */
export function actionOn(t: T, a: AuditAction, names: AuditNames): string {
  if (a.tool === "net.fetch" && a.target?.url) return a.target.url;
  if (a.on) return a.on;
  const parts: string[] = [];
  const byType = new Map<string, AuditSeen[]>();
  for (const s of a.seen) byType.set(s.type, [...(byType.get(s.type) ?? []), s]);
  for (const [type, seen] of byType) {
    const name = names.types[type] ?? type;
    const text = seen.some((s) => s.body === "text");
    parts.push(
      seen.length === 1
        ? `${name} · ${names.titles[seen[0]?.entity ?? ""] || t("audit.oneRecord")}${text ? ` · ${t("audit.withText")}` : ""}`
        : `${name} · ${t("audit.records", { n: seen.length })}${text ? ` · ${t("audit.withText")}` : ""}`,
    );
  }
  for (const w of a.wrote.slice(0, 2))
    parts.push(
      `${t(`activity.kind.${w.kind}`)}: ${names.titles[w.target] || t("audit.oneRecord")}`,
    );
  if (a.wrote.length > 2) parts.push(t("audit.andMore", { n: a.wrote.length - 2 }));
  if (!parts.length) return actorKind(a.by) === "model" ? t("audit.noData") : "";
  return parts.join(" · ");
}

/** One action in full, on the right. */
function ActionPanel({ t, seq, onClose }: { t: T; seq: number; onClose: () => void }) {
  const lang = useStore((s) => s.settings.language);
  const [d, setD] = useState<AuditDetail | null | "loading" | "error">("loading");
  useEffect(() => {
    setD("loading");
    agentApi
      .auditAction(seq)
      .then(setD)
      .catch(() => setD("error"));
  }, [seq]);
  useBackLayer();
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
  const a = d && typeof d === "object" ? d.action : null;
  return (
    <aside className="side-panel audit-panel" aria-label={t("audit.detail")}>
      <header className="panel-head">
        <h2>{a ? whoName(t, a.by) : t("audit.detail")}</h2>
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
      <div className="panel-body audit-detail">
        {d === "loading" && <div className="page-loading" role="status" aria-busy="true" />}
        {(d === "error" || d === null) && <p className="muted">{t("audit.noDetail")}</p>}
        {a && d && typeof d === "object" && (
          <>
            <p className="muted small">{moment(a.at, localeOf(lang))}</p>
            <p className="audit-title">{actionTitle(t, a)}</p>
            {a.on && <p className="small">{a.on}</p>}
            <h3 className="models-sub">{t("audit.saw")}</h3>
            {a.seen.length === 0 ? (
              <p className="small">{t("audit.noData")}</p>
            ) : (
              <ul className="audit-seen">
                {a.seen.slice(0, 50).map((s) => (
                  <li key={s.entity}>
                    <span className="audit-seen-title">
                      {d.names.titles[s.entity] || t("audit.oneRecord")}
                    </span>
                    <span className="muted small">
                      {d.names.types[s.type] ?? s.type}
                      {s.fields.length
                        ? ` · ${s.fields.map((f) => d.names.fields[f] ?? f).join(", ")}`
                        : ""}
                    </span>
                    <span className={`small ${s.body === "text" ? "audit-text" : "audit-notext"}`}>
                      {s.body === "text"
                        ? t("audit.withText")
                        : s.body === "shape"
                          ? t("audit.textShape")
                          : t("audit.withoutText")}
                      {s.shapes.length
                        ? ` · ${t("audit.shapes", { fields: s.shapes.map((f) => d.names.fields[f] ?? f).join(", ") })}`
                        : ""}
                      {s.files.length ? ` · ${t("audit.withFile", { n: s.files.length })}` : ""}
                    </span>
                  </li>
                ))}
                {a.seen.length > 50 && (
                  <li className="muted small">{t("audit.andMore", { n: a.seen.length - 50 })}</li>
                )}
              </ul>
            )}
            <h3 className="models-sub">{t("audit.wrote")}</h3>
            {d.call ? (
              <pre className="audit-answer">{answerText(d.call.response)}</pre>
            ) : d.ops.length ? (
              <ul className="audit-seen">
                {d.ops.slice(0, 50).map((o) => (
                  <li key={o.seq}>
                    <span className="audit-seen-title">
                      {d.names.titles[o.target] || t("audit.oneRecord")}
                    </span>
                    <span className="muted small">{t(`activity.kind.${o.kind}`)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small">{t("audit.nothing")}</p>
            )}
            {a.target && Object.keys(a.target).length > 0 && (
              <>
                <h3 className="models-sub">{t("audit.args")}</h3>
                <dl className="audit-args">
                  {Object.entries(a.target).map(([k, v]) => (
                    <div key={k}>
                      <dt>{k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <p className="muted small">
              {a.decision === "deny"
                ? t("audit.denied", { rule: a.rule ?? "" })
                : t("audit.allowed")}
              {keptMonths(a) ? ` · ${t("audit.kept", { n: keptMonths(a) })}` : ""}
              {failure(a) ? ` · ${t("audit.failed", { error: whyText(t, failure(a) ?? "") })}` : ""}
            </p>
            {a.run && (
              <button
                type="button"
                className="btn ghost small"
                onClick={() => showAudit({ run: a.run as string })}
              >
                {t("audit.wholeRun")}
              </button>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

/** A model's answer as text: its text fields one per line, otherwise its JSON, never markup. */
function answerText(v: unknown): string {
  if (typeof v === "string") return v.slice(0, 20000);
  return JSON.stringify(v, null, 2).slice(0, 20000);
}
