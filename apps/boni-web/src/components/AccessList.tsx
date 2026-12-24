/**
 * Who else reaches a collection and up to where (Ajustes → Privacidad, docs/datos.md §6.4): one row for each assistant,
 * automation, extension and the mail, with a select. The first choice is what it does by itself, and is what everyone has
 * until the owner chooses less. Names come from the store: plain text.
 */
import type { AccessLevel, AiLevel, Reached } from "../core/agent.ts";
import { useStore } from "../store.ts";
import { Disclosure } from "./SettingsModal.tsx";

/** What it can do now is less than what is chosen here: another choice, above this one, says so. */
const heldBack = (a: Reached) => a.level !== (a.set ?? a.most);

export function AccessList({
  collection,
  seen,
  actors,
  choose,
}: {
  collection: string;
  /** What the AI sees of it: the ceiling of the assistants and the extensions. */
  seen: AiLevel;
  actors: readonly Reached[];
  choose: (actor: string, level: AccessLevel | null) => void;
}) {
  const t = useStore((s) => s.t);
  if (!actors.length) return null;
  const nameOf = (a: Reached) => a.name ?? t("access.mail");
  const less = actors.filter((a) => a.set !== null).length;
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
          ? t(byAi ? "access.now.ai" : "access.now.above", {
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
            <div className="setting-control">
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
    </Disclosure>
  );
}
