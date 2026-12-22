/**
 * What a view sorts by, edited (task 219): each field with its direction, in the order they count, and the rest to add
 * one more, which breaks the ties of the ones before. The bar's «Ordenar» and the view's settings show this same list.
 */
import { type DatabaseView, MAX_SORTS, sortFrom, sortsOf } from "@boni/views";
import { ArrowDown, ArrowUp, X } from "lucide-react";
import type { DataType } from "../core/agent.ts";
import { useStore } from "../store.ts";
import { MenuRow, MenuSep } from "./Popover.tsx";

/** What a view sorts by in a few words: «Estado, Fecha»; with `arrows`, each one's direction. */
export const sortWords = (type: DataType, view: DatabaseView, arrows = false) =>
  sortsOf(view)
    .flatMap((s) => {
      const name = type.fields.find((f) => f.id === s.field)?.name;
      return name ? [arrows ? `${name} ${s.desc ? "↓" : "↑"}` : name] : [];
    })
    .join(", ");

export function SortEditor({
  type,
  view,
  onView,
  onDone,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
  /** «Quitar orden» was chosen: nothing is left to edit. */
  onDone?: () => void;
}) {
  const t = useStore((s) => s.t);
  // A column that is gone sorts nothing and is not shown; the next change drops it.
  const by = sortsOf(view).filter((s) => type.fields.some((f) => f.id === s.field));
  const nameOf = (id: string) => type.fields.find((f) => f.id === id)?.name ?? "";
  const put = (next: { field: string; desc?: boolean }[]) =>
    onView({ ...view, sort: sortFrom(next) });
  return (
    <>
      {by.map((s, i) => {
        const name = nameOf(s.field);
        const way = (desc: boolean) => {
          const label = t(desc ? "db.sortDesc" : "db.sortAsc");
          const Icon = desc ? ArrowDown : ArrowUp;
          return (
            <button
              type="button"
              role="menuitemradio"
              aria-checked={!!s.desc === desc}
              aria-label={by.length > 1 ? `${name}: ${label}` : label}
              title={label}
              className={`icon-btn tiny${!!s.desc === desc ? " on" : ""}`}
              onClick={() =>
                put(
                  by.map((x) =>
                    x.field === s.field ? { field: x.field, ...(desc ? { desc } : {}) } : x,
                  ),
                )
              }
            >
              <Icon size={14} strokeWidth={2} />
            </button>
          );
        };
        return (
          <div key={s.field} className="db-sort-row">
            <span className="db-sort-name">
              {i > 0 && <span className="muted">{t("db.sort.then")} </span>}
              {name}
            </span>
            {way(false)}
            {way(true)}
            {by.length > 1 && (
              <button
                type="button"
                className="icon-btn tiny"
                aria-label={t("db.sort.removeOne", { name })}
                title={t("db.sort.removeOne", { name })}
                onClick={() => put(by.filter((x) => x.field !== s.field))}
              >
                <X size={13} strokeWidth={2} />
              </button>
            )}
          </div>
        );
      })}
      {by.length > 0 && (
        <>
          <MenuRow
            label={t("db.sortRemove")}
            onClick={() => {
              onView({ ...view, sort: undefined });
              onDone?.();
            }}
          />
          {by.length < MAX_SORTS && (
            <>
              <MenuSep />
              <div className="menu-head">{t("db.sort.also")}</div>
            </>
          )}
        </>
      )}
      {by.length < MAX_SORTS &&
        type.fields
          .filter((f) => !by.some((s) => s.field === f.id))
          .map((f) => (
            <MenuRow key={f.id} label={f.name} onClick={() => put([...by, { field: f.id }])} />
          ))}
    </>
  );
}
