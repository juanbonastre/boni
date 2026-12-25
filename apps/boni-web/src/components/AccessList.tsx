/**
 * Who else reaches a collection and up to where (Ajustes → Privacidad, docs/datos.md §6.4): one row for each assistant,
 * automation, extension and the mail, with a select. The first choice is what it does by itself, and is what everyone has
 * until the owner chooses less. Names come from the store: plain text.
 */
import { useState } from "react";
import type { AccessLevel, AccessPartEdit, AiLevel, Reached } from "../core/agent.ts";
import { useStore } from "../store.ts";
import { AccessParts } from "./AccessParts.tsx";
import { Disclosure } from "./Disclosure.tsx";

/** What it can do now is less than what is chosen here: another choice, above this one, says so. */
const heldBack = (a: Reached) => a.level !== (a.set ?? a.most);
/** One limited in a part does not change the collection's columns: it would open what is kept from it. */
const byParts = (a: Reached) =>
  a.level === "write" && (a.set ?? a.most) === "admin" && a.parts.length + a.above > 0;

export function AccessList({
  collection,
  type,
  seen,
  actors,
  choose,
  part,
}: {
  collection: string;
  /** Its id, and how one of its parts is limited; neither for a series, seen whole or not at all. */
  type?: string;
  /** What the AI sees of it: the ceiling of the assistants and the extensions. */
  seen: AiLevel;
  actors: readonly Reached[];
  choose: (actor: string, level: AccessLevel | null) => void;
  part?: (actor: string, edit: AccessPartEdit) => Promise<boolean>;
}) {
  const t = useStore((s) => s.t);
  const [parts, setParts] = useState<string | null>(null);
  if (!actors.length) return null;
  const nameOf = (a: Reached) => a.name ?? t("access.mail");
  const less = actors.filter((a) => a.set !== null || a.parts.length > 0).length;
  const partsOf = (a: Reached) =>
    a.parts.length ? t("access.parts.open", { n: a.parts.length }) : t("access.parts.openNone");
  const open = actors.find((a) => a.actor === parts);
  const names = actors.map(nameOf).join(", ");
  return (
    <Disclosure
      title={t("access.who")}
      label={`${t("access.who")}: ${collection}`}
      summary={less ? `${t("access.less", { n: less })} · ${names}` : names}
    >
      {actors.map((a) => {
        const byAi = seen !== "visible" && (a.kind === "assistant" || a.kind === "extension");
        const now = heldBack(a)
          ? t(byAi ? "access.now.ai" : byParts(a) ? "access.now.parts" : "access.now.above", {
              level: t(`access.level.${a.level}`),
            })
          : null;
        const value = a.set ?? a.most;
        return (
          <div className="setting" key={a.actor}>
            <div className="setting-label">
              <span>{nameOf(a)}</span>
              <span className="muted small">
                {t(`access.kind.${a.kind}`)}
                {now && ` · ${now}`}
              </span>
            </div>
            <div className="setting-control with-gap">
              {(a.partOptions.length > 0 || a.parts.length > 0) && (
                <button
                  type="button"
                  className="btn ghost small"
                  aria-haspopup="dialog"
                  aria-label={`${partsOf(a)}: ${nameOf(a)}, ${collection}`}
                  onClick={() => setParts(a.actor)}
                >
                  {partsOf(a)}
                </button>
              )}
              <select
                className="input auto-width"
                aria-label={`${nameOf(a)}, ${collection}`}
                title={t(`access.level.${value}.help`)}
                value={value}
                onChange={(e) => {
                  const level = e.target.value as AccessLevel;
                  choose(a.actor, level === a.most ? null : level);
                }}
              >
                {/* From everything to nothing. */}
                {[a.most, ...a.options.toReversed()].map((l) => (
                  <option key={l} value={l}>
                    {t(`access.level.${l}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
        );
      })}
      {open && type && part && (
        <AccessParts
          collection={collection}
          type={type}
          who={nameOf(open)}
          actor={open}
          save={(edit) => part(open.actor, edit)}
          onClose={() => setParts(null)}
        />
      )}
    </Disclosure>
  );
}
