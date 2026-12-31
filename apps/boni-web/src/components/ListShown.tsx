// What a list that ticks its rows has wherever it is drawn (D-168): its chips («Pendientes», «Hechas», «Todas») and the tick itself.
import { LIST_SHOWS, type ListShow } from "@boni/views";
import { type DataField, type DataRow, type DataType, fieldEditable } from "../core/agent.ts";
import { rowLine } from "../core/recordLine.ts";
import { phoneLayout } from "../host.ts";
import { editCell, toast, useStore } from "../store.ts";

/** What the list shows, one of the three: chips for a thumb on the phone, a small segmented control on the computer. */
export function ListShown({ show, onShow }: { show: ListShow; onShow: (s: ListShow) => void }) {
  const t = useStore((s) => s.t);
  const phone = phoneLayout();
  return (
    <div
      className={phone ? "m-chips" : "segmented small db-shown"}
      role="tablist"
      aria-label={t("list.filter")}
    >
      {LIST_SHOWS.map((s) => (
        <button
          key={s}
          type="button"
          role="tab"
          aria-selected={show === s}
          className={`${phone ? "m-chip" : ""}${show === s ? " on" : ""}`}
          onClick={() => onShow(s)}
        >
          {t(`list.filter.${s}`)}
        </button>
      ))}
    </div>
  );
}

/** A row's name as the notice of its tick says it. */
const nameOf = (
  def: DataType,
  row: DataRow,
  titles: Readonly<Record<string, string>>,
  hide?: readonly string[],
) => {
  const { t, settings } = useStore.getState();
  return rowLine(def, row, titles, settings.language, hide).title || t("page.untitled");
};

/** Done or not, at once, with «Deshacer» in the notice: a list of what is to do loses the row as it is ticked. */
export function tickRow(
  def: DataType,
  row: DataRow,
  box: DataField,
  titles: Readonly<Record<string, string>>,
  /** The fields its view hides: not said here either. */
  hide?: readonly string[],
) {
  const { t } = useStore.getState();
  // One that cannot be changed is not said to be done.
  if (!fieldEditable(def, box.id, row)) return;
  const had = row.values[box.id] ?? null;
  const was = had === true;
  void editCell(def.id, row.id, box.id, !was);
  toast(t(was ? "today.undone" : "today.done", { title: nameOf(def, row, titles, hide) }), {
    label: t("toast.undo"),
    run: () => void editCell(def.id, row.id, box.id, had),
  });
}
