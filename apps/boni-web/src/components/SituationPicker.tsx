/**
 * The situation a «Cuando empieza o acaba una situación» waits for (D-127), or that has to go on too (`none`, D-179): one
 * of his, by its name, or where to make one.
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
