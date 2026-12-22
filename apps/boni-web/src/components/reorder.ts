/**
 * Dragging one of a list to another's place (task 219): a view's tab, a column by its head or in «Propiedades», a value of
 * a list. The item dragged takes the place of the one it is left on; a line marks the side it will land on. What holds
 * the list also offers it without a pointer (a menu's «Mover…», the grip's arrows).
 */
import { type DragEvent, useState } from "react";

export function useReorder(ids: readonly string[], onMove: (id: string, to: string) => void) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const done = () => {
    setDragged(null);
    setOver(null);
  };
  return {
    /** What is taken hold of. */
    grab: (id: string) => ({
      draggable: true,
      onDragStart: (e: DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", id);
        setDragged(id);
      },
      onDragEnd: done,
    }),
    /** Where it may be left. */
    place: (id: string) => ({
      onDragOver: (e: DragEvent) => {
        if (!dragged) return;
        e.preventDefault();
        if (over !== id) setOver(id);
      },
      onDrop: (e: DragEvent) => {
        if (!dragged) return;
        e.preventDefault();
        if (dragged !== id) onMove(dragged, id);
        done();
      },
    }),
    /** The class that says where it lands. */
    mark: (id: string) =>
      dragged === id
        ? "dragging"
        : dragged && over === id
          ? ids.indexOf(dragged) < ids.indexOf(id)
            ? "drop-after"
            : "drop-before"
          : "",
  };
}
