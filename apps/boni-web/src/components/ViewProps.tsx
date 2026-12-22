/**
 * «Propiedades» of a view's settings (task 219): each column with its tick (shown or not) and a grip that moves it, by
 * dragging or with ↑ and ↓ on it. The title stays first and is not here.
 */
import type { DatabaseView } from "@boni/views";
import { GripVertical } from "lucide-react";
import type { DataType } from "../core/agent.ts";
import { fieldsInOrder, movedTo } from "../core/viewColumns.ts";
import { useStore } from "../store.ts";
import { MenuRow } from "./Popover.tsx";
import { useReorder } from "./reorder.ts";

/** The view with one of its columns put where another is (the hidden ones keep their place too). */
export const withColumnAt = (
  type: DataType,
  view: DatabaseView,
  id: string,
  to: string,
): DatabaseView => ({
  ...view,
  order: movedTo(
    fieldsInOrder(type.fields, type.titleField, view.order).filter((f) => f.id !== type.titleField),
    id,
    to,
  ).map((f) => f.id),
});

export function ViewProps({
  type,
  view,
  onView,
}: {
  type: DataType;
  view: DatabaseView;
  onView: (v: DatabaseView) => void;
}) {
  const t = useStore((s) => s.t);
  const props = fieldsInOrder(type.fields, type.titleField, view.order).filter(
    (f) => f.id !== type.titleField,
  );
  const ids = props.map((f) => f.id);
  const move = (id: string, to: string) => onView(withColumnAt(type, view, id, to));
  const drag = useReorder(ids, move);
  return (
    <>
      {props.map((f, i) => {
        const hidden = view.hide?.includes(f.id) ?? false;
        return (
          <div key={f.id} className={`menu-movable ${drag.mark(f.id)}`} {...drag.place(f.id)}>
            <MoveGrip
              name={f.name}
              before={ids[i - 1]}
              after={ids[i + 1]}
              move={(to) => move(f.id, to)}
              {...drag.grab(f.id)}
            />
            <MenuRow
              label={f.name}
              on={!hidden}
              apart
              onClick={() =>
                onView({
                  ...view,
                  hide: hidden
                    ? (view.hide ?? []).filter((x) => x !== f.id)
                    : [...(view.hide ?? []), f.id],
                })
              }
            />
          </div>
        );
      })}
      {props.length > 1 && <p className="muted small menu-note">{t("db.moveHint")}</p>}
    </>
  );
}

/** The grip of a row that can be moved: dragged, or its arrows. It keeps the focus where the row goes. */
export function MoveGrip({
  name,
  before,
  after,
  move,
  ...drag
}: {
  name: string;
  /** The ids beside it, if any. */
  before?: string;
  after?: string;
  move: (to: string) => void;
} & React.HTMLAttributes<HTMLButtonElement>) {
  const t = useStore((s) => s.t);
  return (
    <button
      type="button"
      className="menu-grip"
      aria-label={t("db.move", { name })}
      title={t("db.moveHow")}
      {...drag}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const to = e.key === "ArrowUp" ? before : after;
        if (!to) return;
        const el = e.currentTarget;
        move(to);
        requestAnimationFrame(() => el.isConnected && el.focus());
      }}
    >
      <GripVertical size={13} strokeWidth={1.8} aria-hidden />
    </button>
  );
}
