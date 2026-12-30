import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  KeyRound,
  MoreHorizontal,
  Search,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  type CatalogueModel,
  type DirectModel,
  type EvalCase,
  type ListedModel,
  MODEL_CONNECTIONS,
  type ModelAccountRow,
  type ModelChoice,
  type ModelConnection,
  type ModelKind,
  type ModelParts,
  type ModelsList,
  type ModelUses,
  type ModelWhere,
  type ModelsView as View,
} from "../core/agent.ts";
import { numberText, parseNumber } from "../core/answers.ts";
import { ApiError } from "../core/api.ts";
import { useBackLayer } from "../core/back.ts";
import { deviceZone } from "../core/clock.ts";
import { useAskBeforeLeaving } from "../core/leaving.ts";
import { calledModel, markParts, modelName, moved, nameOfId, used } from "../core/modelChoices.ts";
import { evalFailText, refusedWhy } from "../core/runText.ts";
import { agentApi, errorText, loadModelChoices, toast, useStore } from "../store.ts";
import { MenuButton } from "./Menu.tsx";

type T = ReturnType<typeof useStore.getState>["t"];
type Eur = (x: number) => string;
const same = (a: ModelChoice, b: ModelChoice) =>
  a.connection === b.connection && a.model === b.model && a.zdr === b.zdr;
/** Jev, the decision model: the code's choices only, on TypeSafe or through OpenRouter. */
const DECIDERS: ModelChoice[] = [
  { connection: "openrouter", model: "typesafe/jev-1.14", zdr: false },
  { connection: "typesafe", model: "jev-1.14.0", zdr: false },
];

/**
 * Why a change was refused, in words: the server's codes of «Modelos» are not the person's. What it was refused for
 * having changed meanwhile (on another device, or a model removed) also has the page read again: `stale`.
 */
function refusedText(t: T, e: unknown): { text: string; stale: boolean } {
  const code = e instanceof ApiError ? e.code : "";
  if (code === "bad-key") return { text: t("models.badKey"), stale: false };
  if (code === "not-offered") return { text: t("models.notOffered"), stale: true };
  if (code === "not-found" || code === "bad-request")
    return { text: t("models.changedElsewhere"), stale: true };
  return { text: errorText(t, e), stale: false };
}

/** A field just opened takes the focus (problem 446). */
const focusIn = (el: HTMLElement | null) => el?.focus();
/** The button that opened a field, drawn again as the field goes, takes the focus back when `closed` said so. */
function useOpener() {
  const back = useRef<string | null>(null);
  return {
    closed: (id: string) => {
      back.current = id;
    },
    opener: (id: string) => (el: HTMLElement | null) => {
      if (!el || back.current !== id) return;
      back.current = null;
      el.focus();
    },
  };
}

/** A model's evaluation in the list's words (AU-234): «22 de 24», «· Caducada», «· Parcial», «Sin evaluar», or that the
 *  last try reached no model («Fallida», «· La última falló»). */
export function markText(t: T, m: ListedModel): string {
  const p = markParts(m.evaluation);
  if (!p) return t(m.failed ? "models.failed" : "models.unevaluated");
  return [
    t("models.mark", { right: p.right, total: p.total }),
    ...(p.expired ? [t("models.expired")] : []),
    ...(p.partial ? [t("models.partial")] : []),
    ...(m.failed ? [t("models.lastFailed")] : []),
  ].join(" · ");
}

/** Where something is used, as «Quitar» and «Claves» ask it (AU-233): rows, automations, conversations. */
function whereText(t: T, lang: string, w: ModelUses): string {
  const parts = [
    ...w.rows.map((k) => `«${t("models.usedRow", { kind: t(`models.kind.${k}`) })}»`),
    ...(w.automations ? [t("models.usedAutomations", { n: w.automations })] : []),
    ...(w.conversations ? [t("models.usedConversations", { n: w.conversations })] : []),
  ];
  return new Intl.ListFormat(lang === "en" ? "en-GB" : "es-ES", { type: "conjunction" }).format(
    parts,
  );
}

/** The question before a change that leaves something without its model (AU-233, AU-241), with its two answers. */
function Ask({
  t,
  lines,
  yes,
  onYes,
  onNo,
}: {
  t: T;
  lines: string[];
  yes: string;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="models-ask" role="alert">
      {lines.map((l, i) => (
        <p key={i} className="models-line">
          {l}
        </p>
      ))}
      <span className="models-actions">
        <button type="button" className="btn" onClick={onNo}>
          {t("models.cancel")}
        </button>
        <button type="button" className="btn danger" onClick={onYes}>
          {yes}
        </button>
      </span>
    </div>
  );
}

/**
 * The question's lines (AU-233, AU-241): where the model is used, then one line per tag a change leaves «Sin modelo»
 * with how many automations use it («Barato se queda sin modelo. La usan 3 automatizaciones.»), from the list's own
 * counts (`tags[].uses`); a tag the list does not have, or no automation uses, says only that it is left.
 */
function askLines(t: T, lang: string, w: ModelWhere, tags: ModelsList["tags"]): string[] {
  return [
    ...(used(w) ? [t("models.removeAsk", { where: whereText(t, lang, w) })] : []),
    ...w.tagsLeft.map((name) => {
      const n = tags.find((g) => g.name === name)?.uses.automations ?? 0;
      return n > 0
        ? t("models.leftAskUses", { tags: name, uses: t("models.rowUses", { n }) })
        : t("models.leftAsk", { tags: name });
    }),
  ];
}

/** A row «De la cuenta» as it answers now (AU-236): its tag with the model it takes, the model, or «Sin modelo». */
function rowText(t: T, list: ModelsList, r: ModelAccountRow): string {
  const answers = r.answers ? nameOfId(r.answers) : null;
  if (r.value?.startsWith("tag:")) {
    const tag = list.tags.find((x) => x.id === r.value)?.name ?? "";
    return `${tag} · ${answers ?? t("models.noModel")}`;
  }
  if (!answers) return t("models.noModel");
  return r.value ? answers : `${answers} · ${t("models.fromServer")}`;
}

/**
 * «De la cuenta» (AU-236): a row per kind of call, each a model or a tag. «Cambiar» offers what its kind may choose and
 * says, before saving, how many automations follow it («La usan 6 automatizaciones»).
 */
export function AccountRows({
  t,
  list,
  readOnly,
  onList,
  onStale,
}: {
  t: T;
  list: ModelsList;
  readOnly: boolean;
  onList: (l: ModelsList) => void;
  /** What the page shows is no longer what the server has: it is read again. */
  onStale: () => void;
}) {
  const fail = (e: unknown) => {
    const { text, stale } = refusedText(t, e);
    toast(text);
    if (stale) onStale();
  };
  const [editing, setEditing] = useState<{ kind: ModelKind; value: string } | null>(null);
  const choices = useStore((s) => (editing ? s.modelChoices[editing.kind] : undefined));
  const save = async () => {
    if (!editing) return;
    try {
      const l = await agentApi.setAccountRow(editing.kind, editing.value || null);
      if (l) onList(l);
      setEditing(null);
      toast(t("models.saved"));
    } catch (e) {
      fail(e);
    }
  };
  return (
    <ul className="models-account">
      {list.account.map((r) => (
        <li key={r.kind}>
          <span className="models-account-kind">{t(`models.kind.${r.kind}`)}</span>
          {editing?.kind === r.kind ? (
            <span className="models-account-edit">
              <select
                className="input"
                ref={focusIn}
                aria-label={t(`models.kind.${r.kind}`)}
                value={editing.value}
                onChange={(e) => setEditing({ kind: r.kind, value: e.target.value })}
              >
                <option value="">{t("models.fromServer")}</option>
                {/* What the row has now, while the choices come or when it is no longer offered. */}
                {editing.value &&
                  !choices?.tags.some((g) => g.id === editing.value) &&
                  !choices?.models.some((m) => m.id === editing.value) && (
                    <option value={editing.value}>{rowText(t, list, r)}</option>
                  )}
                {(choices?.tags.length ?? 0) > 0 && (
                  <optgroup label={t("models.tags")}>
                    {choices?.tags.map((g) => (
                      <option key={g.id} value={g.id} disabled={g.state !== "ok"}>
                        {t("auto.agent.model.tagIs", {
                          tag: g.name,
                          model:
                            g.state === "ok" && g.answers
                              ? nameOfId(g.answers)
                              : t(g.state === "expired" ? "models.expired" : "models.noModel"),
                        })}
                      </option>
                    ))}
                  </optgroup>
                )}
                {(choices?.models.length ?? 0) > 0 && (
                  <optgroup label={t("auto.agent.model.models")}>
                    {choices?.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {modelName(m.model)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
              <span className="muted small models-account-uses">
                {r.automations > 0
                  ? t("models.rowUses", { n: r.automations })
                  : t("models.rowUsesNone")}
              </span>
              <span className="models-actions">
                <button type="button" className="btn" onClick={() => setEditing(null)}>
                  {t("models.cancel")}
                </button>
                <button type="button" className="btn primary" onClick={() => void save()}>
                  {t("models.save")}
                </button>
              </span>
            </span>
          ) : (
            <>
              <span className="models-account-value">{rowText(t, list, r)}</span>
              {/* Its provider refuses the account: who answers meanwhile (task 133), under the row. */}
              {r.instead && (
                <span className="muted small models-account-instead">
                  {t("models.instead", {
                    model: nameOfId(r.instead.id),
                    provider: t(`models.conn.${r.instead.connection}`),
                    why: refusedWhy(t, r.instead.why),
                  })}
                </span>
              )}
              {!readOnly && (
                <button
                  type="button"
                  className="btn ghost small"
                  aria-label={`${t("models.change")} · ${t(`models.kind.${r.kind}`)}`}
                  onClick={() => {
                    void loadModelChoices(r.kind);
                    setEditing({ kind: r.kind, value: r.value ?? "" });
                  }}
                >
                  {t("models.change")}
                </button>
              )}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The list of loaded models (AU-232), in the person's order: name, connection, privacy, tags, evaluation and the
 * month's spending; a click opens one. The order changes by dragging a row or with «Subir» and «Bajar» in its menu;
 * the server's models are not moved (they are not in the person's order).
 */
export function ModelRows({
  t,
  list,
  eur,
  readOnly,
  onOpen,
  onList,
  onStale,
}: {
  t: T;
  list: ModelsList;
  eur: Eur;
  readOnly: boolean;
  onOpen: (id: string) => void;
  onList: (l: ModelsList) => void;
  onStale: () => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const own = useMemo(() => list.models.filter((m) => !m.server).map((m) => m.id), [list]);
  const order = async (ids: string[]) => {
    if (ids.join("\n") === own.join("\n")) return;
    try {
      const l = await agentApi.orderModels(ids);
      if (l) onList(l);
    } catch (e) {
      const { text, stale } = refusedText(t, e);
      toast(text);
      if (stale) onStale();
    }
  };
  if (!list.models.length) return <p className="muted">{t("models.none")}</p>;
  return (
    <ul className="models-items" aria-label={t("models.list")}>
      {list.models.map((m) => {
        const i = own.indexOf(m.id);
        const moves = !readOnly && i >= 0;
        return (
          <li
            key={m.id}
            className={`models-item${dragging === m.id ? " dragging" : ""}`}
            draggable={moves}
            onDragStart={(e) => {
              if (!moves) return;
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", m.id);
              setDragging(m.id);
            }}
            onDragEnd={() => setDragging(null)}
            onDragOver={(e) => {
              if (dragging && moves) e.preventDefault();
            }}
            onDrop={(e) => {
              e.preventDefault();
              const from = dragging;
              setDragging(null);
              if (from && moves) void order(moved(own, from, m.id));
            }}
          >
            {moves && (
              <GripVertical
                className="models-grip"
                size={14}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              className="models-item-main"
              title={m.model}
              onClick={() => onOpen(m.id)}
            >
              <span className="models-name">{modelName(m.model)}</span>
              <span className="models-item-about">
                <span className="muted small">{t(`models.conn.${m.connection}`)}</span>
                <span className={`models-badge ${m.privacy}`}>
                  {t(`models.privacy.${m.privacy}`)}
                </span>
                {m.server && <span className="models-badge">{t("models.fromServer")}</span>}
                {m.tags.map((g) => (
                  <span key={g.id} className="models-tag">
                    {g.name}
                  </span>
                ))}
                <span className="models-mark">{markText(t, m)}</span>
              </span>
              <span className="models-amount">{m.eur > 0 ? eur(m.eur) : "—"}</span>
            </button>
            {moves && own.length > 1 && (
              <MenuButton
                className="icon-btn models-move"
                label=""
                ariaLabel={`${t("models.move")} · ${modelName(m.model)}`}
                icon={<MoreHorizontal size={15} strokeWidth={1.8} />}
                items={[
                  ...(i > 0 ? [{ id: "up", label: t("models.up") }] : []),
                  ...(i < own.length - 1 ? [{ id: "down", label: t("models.down") }] : []),
                ]}
                onPick={(id) => {
                  const to = own[id === "up" ? i - 1 : i + 1];
                  if (to) void order(moved(own, m.id, to));
                }}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The budget's fields. */
const BUDGET_LABEL = {
  monthly: "models.monthly",
  warn: "models.warnAt",
  rate: "models.rate",
} as const;

/** The month's budget line and its change (under the spending tile). */
export function Budget({
  t,
  view,
  eur,
  readOnly,
  onChanged,
}: {
  t: T;
  view: View;
  eur: Eur;
  readOnly: boolean;
  onChanged: (v: View) => void;
}) {
  type Form = { monthly: string; warn: string; rate: string };
  const [edit, setEdit] = useState<Form | null>(null);
  // What the form opened with: only what he changes in it is sent, so what another device changed meanwhile stays.
  const [was, setWas] = useState<Form | null>(null);
  const lang = useStore((s) => s.settings.language);
  const { closed, opener } = useOpener();
  const [errors, setErrors] = useState<{ monthly?: string; warn?: string; rate?: string }>({});
  const { budget } = view;
  const shown = () => ({
    monthly: numberText(budget.monthlyEur, lang),
    warn: numberText(Math.round(budget.warnAt * 100), lang),
    rate: numberText(view.usdToEur, lang),
  });
  useAskBeforeLeaving(!!edit && JSON.stringify(edit) !== JSON.stringify(was));
  const save = async () => {
    if (!edit) return;
    // Read as a cell reads a number, in the app's language; what is not one, or is out of its limits, is said beside
    // its field and the form stays (problem 83).
    const read = (text: string, ok: (n: number) => boolean, limit: string) => {
      const n = parseNumber(text, lang);
      const why = n === null ? (text.trim() ? "ask.badNumber" : limit) : ok(n) ? null : limit;
      return { n: n ?? 0, why: why ? t(why) : undefined };
    };
    // The server's limits (packages/agent/src/models.ts, `configErrors`).
    const monthly = read(edit.monthly, (n) => n >= 0 && n <= 10_000, "models.monthlyLimit");
    const warn = read(edit.warn, (n) => n > 0 && n <= 100, "models.warnLimit");
    const rate = read(edit.rate, (n) => n > 0.1 && n < 10, "models.rateLimit");
    setErrors({ monthly: monthly.why, warn: warn.why, rate: rate.why });
    if (monthly.why || warn.why || rate.why) return;
    try {
      const v = await agentApi.setModelBudget({
        ...(edit.monthly !== was?.monthly ? { monthlyEur: monthly.n } : {}),
        ...(edit.warn !== was?.warn ? { warnAt: warn.n / 100 } : {}),
        ...(edit.rate !== was?.rate ? { usdToEur: rate.n } : {}),
      });
      if (v) onChanged(v);
      closed("budget");
      setEdit(null);
      toast(t("models.saved"));
    } catch (e) {
      toast(errorText(t, e));
    }
  };
  return (
    <section className="card models-card open models-spend">
      <div className="models-more">
        {edit ? (
          <div className="models-form">
            {(["monthly", "warn", "rate"] as const).map((k) => (
              <div key={k} className="models-field">
                <label className="field">
                  <span className="field-label">{t(BUDGET_LABEL[k])}</span>
                  <input
                    className="input"
                    ref={k === "monthly" ? focusIn : undefined}
                    inputMode={k === "warn" ? "numeric" : "decimal"}
                    value={edit[k]}
                    aria-invalid={errors[k] ? true : undefined}
                    aria-describedby={errors[k] ? `budget-${k}-error` : undefined}
                    onChange={(e) => {
                      setEdit({ ...edit, [k]: e.target.value });
                      setErrors({ ...errors, [k]: undefined });
                    }}
                  />
                </label>
                {errors[k] && (
                  <span id={`budget-${k}-error`} className="field-error" role="alert">
                    {errors[k]}
                  </span>
                )}
              </div>
            ))}
            <span className="models-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  closed("budget");
                  setEdit(null);
                }}
              >
                {t("models.cancel")}
              </button>
              <button type="button" className="btn primary" onClick={() => void save()}>
                {t("models.save")}
              </button>
            </span>
          </div>
        ) : (
          <p className="models-line">
            <span className="muted">
              {/* Without a budget (0) there is neither a cap nor a warning; with «Aviso del presupuesto» off (one
                  of Boni's flows), nothing is told at the warning. */}
              {t(
                budget.monthlyEur > 0
                  ? view.notice
                    ? "models.budget"
                    : "models.budgetQuiet"
                  : "models.budgetNone",
                { eur: eur(budget.monthlyEur), pct: Math.round(budget.warnAt * 100) },
              )}
            </span>
            {!readOnly && (
              <button
                type="button"
                className="btn ghost small"
                ref={opener("budget")}
                onClick={() => {
                  setErrors({});
                  const now = shown();
                  setEdit(now);
                  setWas(now);
                }}
              >
                {t("models.budgetEdit")}
              </button>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

/** The cases of an evaluation, each failed one with who failed and what, in words (task 132, I-40). */
function Cases({ t, cases }: { t: T; cases: EvalCase[] }) {
  return (
    <ul className="models-cases">
      {cases.map((c, i) => {
        const why = c.ok ? null : evalFailText(t, c.failed);
        return (
          <li key={i} className={c.ok ? "ok" : "fail"}>
            <span>{c.ok ? "✓" : "✕"}</span> <span className="models-case">{c.name}</span>
            {why && <span className="muted small"> · {why}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * «Claves»: each connection's key, put and removed here, never shown again. Removing one asks first where the models
 * of its connection are used (AU-233): the server says it without changing anything (`dry`).
 */
export function Connections({
  t,
  view,
  tags,
  open,
  readOnly,
  onToggle,
  onChanged,
}: {
  t: T;
  view: View;
  /** The list's tags, with how many automations use each: the question says it (AU-241). */
  tags: ModelsList["tags"];
  open: boolean;
  readOnly: boolean;
  onToggle: () => void;
  onChanged: (v: View) => void;
}) {
  const lang = useStore((s) => s.settings.language);
  const [typing, setTyping] = useState<{ connection: ModelConnection; key: string } | null>(null);
  const [asking, setAsking] = useState<{ connection: ModelConnection; lines: string[] } | null>(
    null,
  );
  const { closed, opener } = useOpener();
  const save = async (connection: ModelConnection, key: string | null) => {
    try {
      const v = await agentApi.setModelKey(connection, key);
      if (v) onChanged(v);
      closed(connection);
      setTyping(null);
      setAsking(null);
      toast(t("models.saved"));
    } catch (e) {
      toast(refusedText(t, e).text);
    }
  };
  const remove = async (connection: ModelConnection) => {
    try {
      const where = (await agentApi.keyUses(connection)).filter(
        (w) => used(w) || w.tagsLeft.length > 0,
      );
      if (!where.length) return void (await save(connection, null));
      setAsking({
        connection,
        lines: where.flatMap((w) => [
          ...(used(w)
            ? [t("models.keyAsk", { model: nameOfId(w.id), where: whereText(t, lang, w) })]
            : []),
          ...askLines(t, lang, { ...w, rows: [], automations: 0, conversations: 0 }, tags),
        ]),
      });
    } catch (e) {
      toast(refusedText(t, e).text);
    }
  };
  const mine = view.connections.filter((c) => c.mine).length;
  return (
    <section className={`card models-card${open ? " open" : ""}`}>
      <button type="button" className="models-row" aria-expanded={open} onClick={onToggle}>
        <span className="models-row-main">
          <span className="models-name">{t("models.connections")}</span>
          <span className="muted small">
            {view.connections
              .filter((c) => c.mine || c.server)
              .map((c) => {
                const conn = t(`models.conn.${c.connection}`);
                return c.refused ? t("models.connRefusedShort", { conn }) : conn;
              })
              .join(", ")}
          </span>
        </span>
        {mine > 0 && <KeyRound size={14} strokeWidth={1.8} aria-hidden="true" />}
        {open ? (
          <ChevronDown size={15} strokeWidth={1.8} aria-hidden="true" />
        ) : (
          <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
        )}
      </button>
      {open && (
        <div className="models-more">
          <p className="models-line muted">{t("models.keyHelp")}</p>
          <ul className="models-list">
            {MODEL_CONNECTIONS.map((connection) => {
              const c = view.connections.find((x) => x.connection === connection);
              const state = c?.mine
                ? t("models.connMine")
                : c?.server
                  ? t("models.connServer")
                  : t("models.connNone");
              return (
                <li key={connection} className="models-conn">
                  <span className="models-list-main">
                    {t(`models.conn.${connection}`)}
                    <span className="muted small"> · {state}</span>
                    {c?.refused && (
                      <span className="field-error">
                        {t("models.connRefused", { why: refusedWhy(t, c.refused) })}
                      </span>
                    )}
                  </span>
                  {asking?.connection === connection ? (
                    <Ask
                      t={t}
                      lines={asking.lines}
                      yes={t("models.removeKey")}
                      onYes={() => void save(connection, null)}
                      onNo={() => setAsking(null)}
                    />
                  ) : typing?.connection === connection ? (
                    <form
                      className="models-key"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (typing.key.trim()) void save(connection, typing.key.trim());
                      }}
                    >
                      <input
                        className="input"
                        ref={focusIn}
                        type="password"
                        autoComplete="off"
                        aria-label={t("models.keyLabel", { conn: t(`models.conn.${connection}`) })}
                        value={typing.key}
                        onChange={(e) => setTyping({ connection, key: e.target.value })}
                      />
                      <button
                        type="button"
                        className="btn"
                        onClick={() => {
                          closed(connection);
                          setTyping(null);
                        }}
                      >
                        {t("models.cancel")}
                      </button>
                      <button type="submit" className="btn primary" disabled={!typing.key.trim()}>
                        {t("models.save")}
                      </button>
                    </form>
                  ) : (
                    !readOnly && (
                      <span className="models-actions">
                        {c?.mine && (
                          <button
                            type="button"
                            className="btn ghost small"
                            onClick={() => void remove(connection)}
                          >
                            {t("models.removeKey")}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn ghost small"
                          ref={opener(connection)}
                          onClick={() => setTyping({ connection, key: "" })}
                        >
                          {t("models.setKey")}
                        </button>
                      </span>
                    )
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A page in the list's place, on the tab's own edges: its «‹» or Escape goes back (before Ajustes' own Escape). */
function Panel({
  t,
  title,
  onClose,
  children,
}: {
  t: T;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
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
  }, [onClose]);
  return (
    <aside className="models-panel" aria-label={title}>
      <header className="models-head">
        <button
          type="button"
          className="icon-btn models-back"
          onClick={onClose}
          title={t("models.back")}
          aria-label={t("models.back")}
        >
          <ChevronLeft size={16} strokeWidth={1.8} />
        </button>
        <h3 title={title}>{title}</h3>
      </header>
      <div className="models-panel-body">{children}</div>
    </aside>
  );
}

/**
 * «Añadir modelo» (AU-233): the Claude models his own Anthropic key reaches (D-122, there even when OpenRouter's list
 * cannot be read), OpenRouter's catalogue with the route that keeps nothing, and the decision models; a model added enters at the end of the list, «Sin evaluar», offered nowhere until evaluated.
 */
export function AddPanel({
  t,
  view,
  onClose,
  onAdded,
}: {
  t: T;
  view: View | null;
  onClose: () => void;
  onAdded: (l: ModelsList, c: ModelChoice) => void;
}) {
  const lang = useStore((s) => s.settings.language);
  const usd = (x: number) =>
    new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", { maximumFractionDigits: 3 }).format(
      x,
    );
  const [catalogue, setCatalogue] = useState<CatalogueModel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<ModelChoice | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    agentApi
      .catalogue()
      .then(setCatalogue)
      .catch(() => setFailed(true));
  }, []);
  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      (catalogue ?? [])
        .filter((m) => !q || `${m.name} ${m.id}`.toLowerCase().includes(q))
        .sort((a, b) => a.input + a.output - (b.input + b.output))
        .slice(0, 60),
    [catalogue, q],
  );
  const direct = (view?.direct ?? []).filter(
    (m) => !q || `anthropic ${calledModel(m.model)} ${m.model}`.toLowerCase().includes(q),
  );
  const hasKey = (c: ModelConnection) =>
    view?.connections.some((x) => x.connection === c && (x.mine || x.server)) ?? true;
  const add = async () => {
    if (!picked) return;
    setProblem(null);
    try {
      const l = await agentApi.addModel(picked);
      if (l) onAdded(l, picked);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setProblem(
        code === "exists"
          ? t("models.exists")
          : code === "full"
            ? t("models.full")
            : errorText(t, e),
      );
    }
  };
  const option = (
    o: ModelChoice,
    item?: Omit<DirectModel, "model"> & { name: string; note: string },
  ) => (
    <li key={`${o.connection}|${o.model}`}>
      <button
        type="button"
        className={`models-option${picked && same(picked, o) ? " on" : ""}`}
        aria-pressed={!!picked && same(picked, o)}
        title={o.model}
        onClick={() => setPicked(o)}
      >
        <span className="models-name">{item?.name ?? calledModel(o.model)}</span>
        {item ? (
          <>
            <span className="muted small">
              {t("models.perM", { in: usd(item.input), out: usd(item.output) })}
            </span>
            {item.long && (
              <span className="muted small">
                {t("models.perMLong", {
                  in: usd(item.long.input),
                  out: usd(item.long.output),
                  n: usd(item.long.over),
                })}
              </span>
            )}
            <span className="muted small">{item.note}</span>
          </>
        ) : (
          <span className="muted small">{t(`models.conn.${o.connection}`)}</span>
        )}
      </button>
    </li>
  );
  return (
    <Panel t={t} title={t("models.add")} onClose={onClose}>
      <label className="cols-search">
        <Search size={14} strokeWidth={1.8} aria-hidden />
        <input
          value={query}
          placeholder={t("models.search")}
          aria-label={t("models.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {!catalogue && !failed && (
        <p className="muted small" role="status">
          {t("models.loadingCatalogue")}
        </p>
      )}
      {failed && <p className="decide-error">{t("models.noCatalogue")}</p>}
      {(catalogue || failed) && shown.length + direct.length === 0 && (
        <p className="muted small">{t("models.empty")}</p>
      )}
      <ul className="models-pick">
        {direct.length > 0 && (
          <li className="models-sub" aria-hidden="true">
            {t("models.direct")}
          </li>
        )}
        {direct.map((m) =>
          option(
            { connection: "anthropic", model: m.model, zdr: false },
            {
              ...m,
              name: calledModel(m.model),
              note: `${t("models.conn.anthropic")} · ${t("models.privacy.deletes-in-30-days")}`,
            },
          ),
        )}
        {direct.length > 0 && shown.length > 0 && (
          <li className="models-sub" aria-hidden="true">
            {t("models.viaRouter")}
          </li>
        )}
        {shown.map((m) =>
          option(
            { connection: "openrouter", model: m.id, zdr: true },
            { ...m, note: t("models.providers", { n: m.providers.length }) },
          ),
        )}
        {!q && (
          <li className="models-sub" aria-hidden="true">
            {t("models.deciders")}
          </li>
        )}
        {!q && DECIDERS.map((d) => option(d))}
      </ul>
      {picked && (
        <div className="models-compare">
          <p className="models-line">{picked.model}</p>
          {!hasKey(picked.connection) && (
            <p className="models-line muted">
              {t("models.needsKeyOf", { conn: t(`models.conn.${picked.connection}`) })}
            </p>
          )}
          {problem && (
            <p className="decide-error" role="alert">
              {problem}
            </p>
          )}
          <span className="models-actions">
            <button type="button" className="btn primary" onClick={() => void add()}>
              {t("models.addThis")}
            </button>
          </span>
        </div>
      )}
    </Panel>
  );
}

/**
 * «Quitar» undone (problem 351): the model loaded again, with its tags, its place in the list and the rows «De la
 * cuenta» that named it, as `before` had them. Its evaluation and its spending never went (AU-233).
 */
async function restoreModel(m: ListedModel, before: ModelsList): Promise<ModelsList> {
  const put = await agentApi.addModel({ connection: m.connection, model: m.model, zdr: m.zdr });
  let now = put ?? before;
  if (m.tags.length) {
    const ids: string[] = [];
    for (const g of m.tags) {
      // A tag only this model had went with it: made again by its name.
      const has = now.tags.find((x) => x.id === g.id) ?? now.tags.find((x) => x.name === g.name);
      const id = has?.id ?? (await agentApi.addTag(g.name));
      if (id) ids.push(id);
    }
    const r = await agentApi.tagModel(m.id, ids, true);
    if (r && !("where" in r)) now = r;
  }
  // Its place among those there now: one added meanwhile stays at the end.
  const was = before.models.filter((x) => !x.server).map((x) => x.id);
  const own = now.models.filter((x) => !x.server).map((x) => x.id);
  const order = [...was.filter((id) => own.includes(id)), ...own.filter((id) => !was.includes(id))];
  if (order.join("\n") !== own.join("\n")) now = (await agentApi.orderModels(order)) ?? now;
  for (const r of before.account)
    if (r.value === m.id && !now.account.find((x) => x.kind === r.kind)?.value)
      now = (await agentApi.setAccountRow(r.kind, m.id)) ?? now;
  return now;
}

/**
 * A model opened from the list (AU-232 to AU-237): its route and privacy, «Etiquetas», «Evaluación» with «Ver los
 * casos» in their groups and «Evaluar», «Se usa en», its month and «Quitar». Names and values, no explanations.
 */
export function ModelPanel({
  t,
  model: m,
  list,
  eur,
  readOnly,
  onClose,
  onList,
  onStale,
}: {
  t: T;
  model: ListedModel;
  list: ModelsList;
  eur: Eur;
  readOnly: boolean;
  onClose: () => void;
  onList: (l: ModelsList) => void;
  onStale: () => void;
}) {
  const lang = useStore((s) => s.settings.language);
  const locale = lang === "en" ? "en-GB" : "es-ES";
  const [parts, setParts] = useState<ModelParts | null>(null);
  const [showCases, setShowCases] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Why «Evaluar» did not start: said under it (at the end of the page it was out of sight).
  const [refused, setRefused] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [ask, setAsk] = useState<
    { what: "tags"; tags: string[]; lines: string[] } | { what: "remove"; lines: string[] } | null
  >(null);
  const tags = !readOnly && !m.server;
  const running = list.evaluating === m.id;
  // A finished evaluation brings new cases: asked again when they are open.
  const at = m.evaluation?.at ?? 0;
  useEffect(() => {
    if (!showCases) return;
    let gone = false;
    agentApi
      .modelEvaluation(m.id)
      .then((p) => !gone && setParts(p))
      .catch((e) => !gone && setProblem(errorText(t, e)));
    return () => {
      gone = true;
    };
  }, [showCases, m.id, at]);
  const fail = (e: unknown, say = setProblem) => {
    const code = e instanceof ApiError ? e.code : "";
    const { text, stale } = refusedText(t, e);
    if (stale) onStale();
    say(
      code === "no-key"
        ? t("models.needsKeyOf", { conn: t(`models.conn.${m.connection}`) })
        : code === "busy"
          ? t("models.busy")
          : text,
    );
  };
  const setTags = async (next: string[], confirm: boolean) => {
    setProblem(null);
    try {
      const r = await agentApi.tagModel(m.id, next, confirm);
      if (r && "where" in r)
        setAsk({ what: "tags", tags: next, lines: askLines(t, lang, r.where, list.tags) });
      else if (r) {
        setAsk(null);
        onList(r);
      }
    } catch (e) {
      fail(e);
    }
  };
  const addTag = async () => {
    const name = typed.trim();
    if (!name) return;
    // The server tells tags apart whatever their capitals.
    const has = list.tags.find((g) => g.name.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (has && m.tags.some((g) => g.id === has.id))
      return setProblem(t("models.tagHas", { tag: has.name }));
    setProblem(null);
    try {
      const id = has?.id ?? (await agentApi.addTag(name));
      if (!id) return;
      setTyped("");
      if (!m.tags.some((g) => g.id === id)) await setTags([...m.tags.map((g) => g.id), id], false);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "";
      setProblem(
        code === "full"
          ? t("models.tagsFull")
          : code === "invalid" || code === "bad-request"
            ? t("models.tagInvalid")
            : errorText(t, e),
      );
    }
  };
  const remove = async (confirm: boolean) => {
    setProblem(null);
    try {
      const r = await agentApi.removeModel(m.id, confirm);
      if (r && "where" in r)
        setAsk({ what: "remove", lines: askLines(t, lang, r.where, list.tags) });
      else if (r) {
        onClose();
        onList(r);
        toast(t("models.removed"), {
          label: t("toast.undo"),
          run: () =>
            void restoreModel(m, list)
              .then(onList)
              .catch((e) => {
                toast(errorText(t, e));
                // What did come back is shown as it is.
                void agentApi
                  .modelsList()
                  .then((l) => l && onList(l))
                  .catch(() => undefined);
              }),
        });
      }
    } catch (e) {
      fail(e);
    }
  };
  const evaluate = async () => {
    setRefused(null);
    try {
      const l = await agentApi.evaluateListed(m.id);
      if (l) onList(l);
    } catch (e) {
      fail(e, setRefused);
    }
  };
  const date = (ms: number) =>
    new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: deviceZone() }).format(ms);
  const u = m.uses;
  return (
    <Panel t={t} title={modelName(m.model)} onClose={onClose}>
      <div className="role-detail">
        <p className="muted small">
          {m.model} · {t(`models.conn.${m.connection}`)}
        </p>
        <span className="models-line">
          <span className={`models-badge ${m.privacy}`}>{t(`models.privacy.${m.privacy}`)}</span>
          {m.server && <span className="models-badge">{t("models.fromServer")}</span>}
        </span>
      </div>
      {(tags || m.tags.length > 0) && (
        <section className="models-part" aria-label={t("models.tags")}>
          <h3 className="models-sub">{t("models.tags")}</h3>
          <span className="models-line">
            {m.tags.map((g) => (
              <span key={g.id} className="models-tag">
                {g.name}
                {tags && (
                  <button
                    type="button"
                    className="models-tag-x"
                    aria-label={t("models.tagRemove", { tag: g.name })}
                    title={t("models.tagRemove", { tag: g.name })}
                    onClick={() =>
                      void setTags(
                        m.tags.filter((x) => x.id !== g.id).map((x) => x.id),
                        false,
                      )
                    }
                  >
                    <X size={11} strokeWidth={2} />
                  </button>
                )}
              </span>
            ))}
          </span>
          {tags && (
            <form
              className="models-key"
              onSubmit={(e) => {
                e.preventDefault();
                void addTag();
              }}
            >
              <input
                className="input"
                list="models-tag-names"
                maxLength={24}
                aria-label={t("models.tagName")}
                placeholder={t("models.tagName")}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
              <datalist id="models-tag-names">
                {list.tags
                  .filter((g) => !m.tags.some((x) => x.id === g.id))
                  .map((g) => (
                    <option key={g.id} value={g.name} />
                  ))}
              </datalist>
              <button type="submit" className="btn" disabled={!typed.trim()}>
                {t("models.tagAdd")}
              </button>
            </form>
          )}
          {ask?.what === "tags" && (
            <Ask
              t={t}
              lines={ask.lines}
              yes={t("models.save")}
              onYes={() => void setTags(ask.tags, true)}
              onNo={() => setAsk(null)}
            />
          )}
        </section>
      )}
      <section className="models-part" aria-label={t("models.evaluation")}>
        <h3 className="models-sub">{t("models.evaluation")}</h3>
        <p className="models-line">
          <span className="models-mark">{markText(t, m)}</span>
          {m.evaluation && (
            <span className="muted small">
              {t("models.evaluatedOn", { date: date(m.evaluation.at), eur: eur(m.cost ?? 0) })}
            </span>
          )}
          {m.evaluation && (
            <button
              type="button"
              className="btn ghost small"
              aria-expanded={showCases}
              onClick={() => setShowCases(!showCases)}
            >
              {t("models.cases")}
            </button>
          )}
        </p>
        {showCases &&
          parts &&
          (["agent", "reading", "decision"] as const).map((k) => {
            const p = parts.parts[k];
            return p ? (
              <div key={k} className="models-cases-part">
                <h4 className="models-sub">
                  {t("models.part", {
                    kind: t(`models.kind.${k}`),
                    right: p.right,
                    total: p.total,
                  })}
                </h4>
                <Cases t={t} cases={p.cases} />
              </div>
            ) : null;
          })}
        {m.failed && !running && (
          <p className="muted small">{evalFailText(t, { who: "provider", what: m.failed })}</p>
        )}
        {running && (
          <p className="muted small" role="status">
            {t("models.evaluating")}
          </p>
        )}
        {!readOnly && (
          <span className="models-actions">
            <button
              type="button"
              className="btn"
              disabled={!!list.evaluating}
              onClick={() => void evaluate()}
            >
              {t("models.evaluate")}
            </button>
          </span>
        )}
        {refused && (
          <p className="decide-error" role="alert">
            {refused}
          </p>
        )}
      </section>
      <section className="models-part" aria-label={t("models.usedIn")}>
        <h3 className="models-sub">{t("models.usedIn")}</h3>
        <p className="models-line">{used(u) ? whereText(t, lang, u) : t("models.unused")}</p>
        <p className="models-line">{t("models.monthEur", { eur: eur(m.eur) })}</p>
      </section>
      {problem && (
        <p className="decide-error" role="alert">
          {problem}
        </p>
      )}
      {ask?.what === "remove" && (
        <Ask
          t={t}
          lines={ask.lines}
          yes={t("models.remove")}
          onYes={() => void remove(true)}
          onNo={() => setAsk(null)}
        />
      )}
      {!readOnly && !m.server && !ask && (
        <span className="models-actions">
          <button type="button" className="btn danger" onClick={() => void remove(false)}>
            {t("models.remove")}
          </button>
        </span>
      )}
    </Panel>
  );
}
