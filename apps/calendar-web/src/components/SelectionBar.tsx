/** The bar over the calendar while several events are selected, or while they are being selected with the finger. */
import { Trash2, X } from "lucide-react";
import { t } from "../i18n.ts";
import { useApp } from "../store.ts";

export function SelectionBar() {
  const ids = useApp((s) => s.selectedIds);
  const picking = useApp((s) => s.picking);
  const compact = useApp((s) => s.compact);
  if (ids.length < (picking ? 1 : 2)) return null;
  return (
    <div className="selbar" role="toolbar">
      <span className="selbar-count">
        {ids.length === 1 ? t("sel.one") : t("sel.count", { n: ids.length })}
      </span>
      {!compact && !picking && <span className="selbar-hint">{t("sel.hint")}</span>}
      <button
        type="button"
        className="selbar-btn danger"
        onClick={() => useApp.getState().removeEvents(ids)}
      >
        <Trash2 size={14} /> {t("sel.delete")}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("sel.clear")}
        onClick={() => useApp.getState().clearSelection()}
      >
        <X size={15} />
      </button>
    </div>
  );
}
