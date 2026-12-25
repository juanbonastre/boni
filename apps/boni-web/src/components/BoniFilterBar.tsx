// The bar that says what Boni filters a collection by (F9, `screen.filter`), the same over the table and on the phone.
import type { DatabaseView } from "@boni/views";
import { X } from "lucide-react";
import type { DataType } from "../core/agent.ts";
import { clearBoniFilter, useStore } from "../store.ts";
import { itemText, useFilterTitles } from "./DatabaseBlock.tsx";

/** Boni's filter over this collection, when there is one. */
export const useBoniFilter = (type: string) =>
  useStore((s) => (s.boniFilter?.type === type ? s.boniFilter : null));

/** What it filters by in the view's words, «Guardar en la vista» (the owner's own action) and ×. */
export function BoniFilterBar({
  type,
  view,
  onView,
  onKept,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  onKept?: () => void;
}) {
  const t = useStore((s) => s.t);
  const boni = useBoniFilter(type.id);
  useFilterTitles(type, boni?.rules ?? []);
  if (!boni) return null;
  return (
    <div className="boni-filter" role="status" key={boni.n}>
      <span className="boni-filter-what">
        {t("db.boniFilter")} {boni.rules.map((r) => itemText(type, r, t)).join(" · ")}
        {boni.caption ? <span className="muted"> — {boni.caption}</span> : null}
      </span>
      <button
        type="button"
        className="link-btn small"
        onClick={() => {
          onView({ ...view, filter: [...(view.filter ?? []), ...boni.rules] });
          onKept?.();
          clearBoniFilter();
        }}
      >
        {t("db.boniFilterKeep")}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("db.boniFilterClear")}
        aria-label={t("db.boniFilterClear")}
        onClick={clearBoniFilter}
      >
        <X size={14} strokeWidth={1.8} />
      </button>
    </div>
  );
}
