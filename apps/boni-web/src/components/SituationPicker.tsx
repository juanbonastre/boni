/**
 * Situations of his, chosen by their names in a step: the one that a «Cuando empieza o acaba una situación» waits for
 * (D-127), that an «Empezar o acabar una situación» says (D-180), or that has to go on too (`none`, D-179), or where to make
 * one; and the several that a call may ring in (D-171).
 */
import { useEffect } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import { openSettings, useStore } from "../store.ts";

export function SituationPicker(p: {
  value: string;
  set: (id: string) => void;
  label: string;
  marked?: boolean;
  /** What it says when it is of none, where it may be so. */
  none?: string;
}) {
  const t = useStore((s) => s.t);
  const all = useStore((s) => s.pageLinks?.situations ?? null);
  useEffect(() => void loadPageLinks(), []);
  const gone = all !== null && !!p.value && !all.some((s) => s.id === p.value);
  return (
    <span className="auto-call-pick">
      {(all === null || all.length > 0 || !!p.value || !!p.none) && (
        <select
          className="input"
          aria-label={p.label}
          aria-invalid={p.marked || gone || undefined}
          value={p.value}
          onChange={(e) => p.set(e.target.value)}
        >
          {(p.none || !p.value) && <option value="">{p.none ?? t("auto.view.choose")}</option>}
          {!!p.value && !all?.some((s) => s.id === p.value) && (
            <option value={p.value}>{all ? t("situations.gone") : "…"}</option>
          )}
          {all?.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      )}
      {all?.length === 0 && !p.none && (
        <span className="muted small">{t("situations.noneYet")}</span>
      )}
      {!p.none && (
        <button type="button" className="link-btn" onClick={() => openSettings(true, "situations")}>
          {t(all?.length === 0 ? "situations.make" : "situations.see")}
        </button>
      )}
    </span>
  );
}

/** «Llamar también durante…» (D-171): several of them, or none; one deleted stays there to be taken out. */
export function SituationsPicker(p: {
  value: readonly string[];
  set: (ids: string[]) => void;
  label: string;
}) {
  const t = useStore((s) => s.t);
  const all = useStore((s) => s.pageLinks?.situations ?? null);
  useEffect(() => void loadPageLinks(), []);
  const gone = p.value.filter((id) => !all?.some((s) => s.id === id));
  return (
    <span className="auto-call-pick many">
      <fieldset className="auto-many" aria-label={p.label}>
        {[
          ...(all ?? []),
          ...gone.map((id) => ({ id, name: all ? t("situations.gone") : "…" })),
        ].map((s) => (
          <label key={s.id} className="auto-many-item">
            <input
              type="checkbox"
              checked={p.value.includes(s.id)}
              onChange={(e) =>
                p.set(e.target.checked ? [...p.value, s.id] : p.value.filter((id) => id !== s.id))
              }
            />
            <span>{s.name}</span>
          </label>
        ))}
      </fieldset>
      {all?.length === 0 && <span className="muted small">{t("situations.noneYet")}</span>}
      <button type="button" className="link-btn" onClick={() => openSettings(true, "situations")}>
        {t(all?.length === 0 ? "situations.make" : "situations.see")}
      </button>
    </span>
  );
}
