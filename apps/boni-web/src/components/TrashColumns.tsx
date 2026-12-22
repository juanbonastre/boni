/**
 * The deleted columns in «Papelera», each with its collection and «Restaurar» (its values come back with it): once
 * its toast is gone, a deleted column is found here. Nothing shows while there are none.
 */
import { Columns3, RotateCcw } from "lucide-react";
import { useEffect } from "react";
import { whenWords } from "../automations/runWords.ts";
import { deviceZone } from "../core/clock.ts";
import { closeTrashColumns, loadTrashColumns, restoreTrashedColumn, useStore } from "../store.ts";

export function TrashColumns() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const columns = useStore((s) => s.trashColumns);
  useEffect(() => {
    void loadTrashColumns();
    return closeTrashColumns;
  }, []);
  if (!columns?.length) return null;
  return (
    <section aria-label={t("trash.columns")}>
      <h3 className="menu-head">{t("trash.columns")}</h3>
      {columns.map((c) => (
        <div key={`${c.type}/${c.id}`} className="find-row static trash-column">
          <span className="find-icon">
            <Columns3 size={15} strokeWidth={1.8} />
          </span>
          <span className="find-name">{c.name}</span>
          <span className="find-path trash-where">
            {[
              c.collection,
              ...(c.deleted ? [whenWords(t, lang, deviceZone(), c.deleted, Date.now())] : []),
            ].join(" · ")}
          </span>
          <button
            type="button"
            className="btn ghost small"
            aria-label={`${t("page.restore")}: ${c.name}`}
            onClick={() => void restoreTrashedColumn(c)}
          >
            <RotateCcw size={14} strokeWidth={1.8} />
            {t("page.restore")}
          </button>
        </div>
      ))}
    </section>
  );
}
