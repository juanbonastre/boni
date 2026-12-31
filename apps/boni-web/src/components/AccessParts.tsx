/**
 * What one of those who reach a collection may do in parts of it (Ajustes → Privacidad, docs/datos.md §6.6): a field, or
 * the records a filter matches, each with less than the collection. What is at «Nada» is for it as if it did not exist.
 * Names come from the store: plain text.
 */

import { PART_LEVELS } from "@boni/entities/shared";
import type { DatabaseFilter } from "@boni/views";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { AccessPart, AccessPartEdit, DataType, PartLevel, Reached } from "../core/agent.ts";
import { loadDataTypes, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";
import { FilterEditor, filterText, opsFor, ruleReady } from "./DatabaseBlock.tsx";

/** The conditions a filter may have (the server's `filterErrors`). */
const MAX_CONDITIONS = 20;
/** What a record says in its page, which is no column. */
const TEXT = "$body";

type Draft =
  | { kind: "field"; field: string; level: PartLevel }
  | { kind: "filter"; id?: string; filter: DatabaseFilter[]; level: PartLevel };

export function AccessParts({
  collection,
  type,
  who,
  actor,
  save,
  onClose,
}: {
  collection: string;
  type: string;
  who: string;
  actor: Reached;
  /** Asks the server; false when it did not take it, which has been said. */
  save: (part: AccessPartEdit) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const def = useStore((s) => s.dataTypes)?.find((x) => x.id === type);
  const [draft, setDraft] = useState<Draft | null>(null);
  // One change at a time: a double click must not add the part twice.
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void loadDataTypes();
  }, []);
  const send = async (part: AccessPartEdit) => {
    if (busy) return;
    setBusy(true);
    try {
      if (await save(part)) setDraft(null);
    } finally {
      setBusy(false);
    }
  };
  const fieldName = (id: string) =>
    id === TEXT
      ? t("access.parts.text")
      : (def?.fields.find((f) => f.id === id)?.name ?? t("db.colGone"));
  const said = (p: AccessPart) =>
    p.field !== null
      ? t("access.parts.field", { name: fieldName(p.field) })
      : p.filter && def
        ? p.filter.map((f) => filterText(def, f, t)).join(t("rules.and"))
        : t("access.parts.strange");
  const limited = new Set(actor.parts.map((p) => p.field));
  const free = [
    ...(def?.fields ?? []).map((f) => ({ id: f.id, name: f.name })),
    { id: TEXT, name: t("access.parts.text") },
  ].filter((f) => !limited.has(f.id) && levelsOf(f.id).length > 0);
  /** What a record is not itself without has no «Nada». */
  function levelsOf(field: string | null) {
    return actor.partOptions.filter(
      (l) => l !== "none" || field === null || !actor.needs.includes(field),
    );
  }
  const levels = (value: PartLevel, options: readonly PartLevel[]) =>
    // One chosen before the collection had less stays said.
    [...new Set([value, ...options])]
      .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
      .map((l) => (
        <option key={l} value={l}>
          {t(`access.level.${l}`)}
        </option>
      ));
  const title = t("access.parts.title", { who, name: collection });
  return (
    <Modal label={title} title={title} onClose={onClose} className="access-parts">
      <div className="modal-body">
        <p className="muted small">{t("access.parts.help")}</p>
        {actor.above > 0 && (
          <p className="muted small">{t("access.parts.above", { n: actor.above })}</p>
        )}
        <ul className="rules-list">
          {actor.parts.length === 0 && !draft && (
            <li className="muted small">{t("access.parts.none")}</li>
          )}
          {actor.parts.map((p) => {
            if (draft?.kind === "filter" && draft.id === p.id) return null;
            const what = said(p);
            return (
              <li key={p.id} className="rule-row">
                <span className="rule-when" title={what}>
                  {what}
                  {p.all && <span className="muted small">{t(`access.parts.${p.all}`)}</span>}
                </span>
                <select
                  className="input auto-width"
                  aria-label={what}
                  title={t(`access.parts.level.${p.level}`)}
                  value={p.level}
                  disabled={busy}
                  onChange={(e) =>
                    // The part stays the same one, also with a filter this app cannot read.
                    void send({ id: p.id, level: e.target.value as PartLevel })
                  }
                >
                  {levels(p.level, levelsOf(p.field))}
                </select>
                {p.filter && def && (
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("rules.edit")}
                    aria-label={`${t("rules.edit")}: ${what}`}
                    onClick={() =>
                      setDraft({
                        kind: "filter",
                        id: p.id,
                        filter: p.filter ?? [],
                        level: p.level,
                      })
                    }
                  >
                    <Pencil size={14} strokeWidth={1.8} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title={t("access.parts.remove")}
                  aria-label={`${t("access.parts.remove")}: ${what}`}
                  disabled={busy}
                  onClick={() => void send({ id: p.id, level: null })}
                >
                  <Trash2 size={14} strokeWidth={1.8} />
                </button>
              </li>
            );
          })}
        </ul>
        {draft && def ? (
          <div className="rule-editor">
            {draft.kind === "field" ? (
              <label className="unlock-field">
                <span>{t("access.parts.which")}</span>
                <select
                  className="input"
                  data-first
                  value={draft.field}
                  onChange={(e) => {
                    const field = e.target.value;
                    const can = levelsOf(field);
                    setDraft({
                      ...draft,
                      field,
                      level: can.includes(draft.level) ? draft.level : (can[0] ?? draft.level),
                    });
                  }}
                >
                  {free.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <p className="rule-label">{t("rules.when")}</p>
                <div className="db-filters">
                  <FilterEditor
                    type={def}
                    rules={draft.filter}
                    onChange={(filter) => setDraft({ ...draft, filter })}
                  />
                </div>
                {draft.filter.length > MAX_CONDITIONS && (
                  <p className="muted small" role="status">
                    {t("access.parts.many", { n: MAX_CONDITIONS })}
                  </p>
                )}
              </>
            )}
            <label className="unlock-field">
              <span>{t("access.parts.level")}</span>
              <select
                className="input"
                value={draft.level}
                onChange={(e) => setDraft({ ...draft, level: e.target.value as PartLevel })}
              >
                {levels(draft.level, levelsOf(draft.kind === "field" ? draft.field : null))}
              </select>
              <span className="muted small">{t(`access.parts.level.${draft.level}`)}</span>
            </label>
            <div className="unlock-actions">
              <button type="button" className="btn" onClick={() => setDraft(null)}>
                {t("protect.cancel")}
              </button>
              <button
                type="button"
                className="btn primary"
                disabled={
                  busy ||
                  (draft.kind === "filter" &&
                    !(
                      draft.filter.length &&
                      draft.filter.length <= MAX_CONDITIONS &&
                      draft.filter.every(ruleReady)
                    ))
                }
                onClick={() => {
                  const { kind: _k, ...part } = draft;
                  void send(part);
                }}
              >
                {t("access.parts.save")}
              </button>
            </div>
          </div>
        ) : (
          def &&
          actor.partOptions.length > 0 && (
            <div className="access-parts-add">
              <button
                type="button"
                className="btn"
                disabled={!free.length}
                onClick={() => {
                  const f = firstOf(free, def);
                  if (f) setDraft({ kind: "field", field: f, level: levelsOf(f)[0] ?? "read" });
                }}
              >
                <Plus size={14} strokeWidth={1.8} />
                {t("access.parts.addField")}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const f = def.fields.find((x) => x.id !== def.titleField) ?? def.fields[0];
                  setDraft({
                    kind: "filter",
                    filter: f ? [{ field: f.id, op: opsFor(f)[0] ?? "is" }] : [],
                    level: actor.partOptions[0] ?? "none",
                  });
                }}
              >
                <Plus size={14} strokeWidth={1.8} />
                {t("access.parts.addFilter")}
              </button>
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

/** From more to less, as the collection's own select. */
const ORDER: readonly PartLevel[] = [...PART_LEVELS].reverse();

/** The field a new part starts on: the title is the one least often kept from somebody. */
const firstOf = (free: readonly { id: string }[], def: DataType) =>
  (free.find((f) => f.id !== def.titleField) ?? free[0])?.id;
