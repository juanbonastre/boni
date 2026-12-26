/**
 * A row beside its table (task 231, problem 390): its page in the side panel, with the table in sight; the next row
 * pressed takes its place. «Agrandar» shows it in full. In a window with no room for both it lies over the table, which
 * is as it was when the panel closes.
 */
import { ChevronLeft, Maximize2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { closePanel, openSideWhole, useStore, writeInSide } from "../store.ts";
import { Beside } from "./beside.ts";
import { titleOf } from "./MobileParts.tsx";
import { Part } from "./Part.tsx";
import { RowMore } from "./RowMore.tsx";
import { RowView } from "./RowView.tsx";
import { ThingIcon } from "./ThingIcon.tsx";

export function RowSide() {
  const t = useStore((s) => s.t);
  const side = useStore((s) => s.side);
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === s.side?.type));
  const ref = useRef<HTMLElement>(null);
  const id = side?.id;
  const last = useRef(id);
  if (id) last.current = id;
  useLayoutEffect(() => () => focusRowAgain(ref.current, last.current), []);
  useEffect(() => {
    // Over the page the table is out of sight, and what was pressed in it with it: the keys go on here.
    if (ref.current && getComputedStyle(ref.current).position === "fixed") ref.current.focus();
    // A board scrolls sideways: its card stays in view beside the panel. A table stays where it is.
    else if (id)
      rowInMain(id)?.closest(".db-card")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [id]);
  if (!side) return null;
  const { row } = side;
  const inside = () => writeInSide(true);
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      className="side-panel row-side panel-enter"
      aria-label={type?.name}
      // After the app's own (App.tsx), which says the main area.
      onPointerDownCapture={inside}
      onFocusCapture={inside}
      onDropCapture={inside}
    >
      <div className="panel-head">
        {/* Over the page, the way back; beside it, the cross at the end. */}
        <button
          type="button"
          className="icon-btn row-side-back"
          onClick={closePanel}
          title={t("mobile.back")}
          aria-label={t("mobile.back")}
        >
          <ChevronLeft size={16} strokeWidth={1.8} />
        </button>
        <h2
          {...(type && row
            ? pointAttrs({ kind: "row", id: row.id }, chipTitle(type.name, titleOf(type, row)))
            : {})}
        >
          {type && <ThingIcon of={type} size={14} none={null} />}
          <span>{type?.name}</span>
        </h2>
        <button
          type="button"
          className="icon-btn row-side-only"
          onClick={() => openSideWhole()}
          title={t("panel.enlarge")}
          aria-label={t("panel.enlarge")}
        >
          <Maximize2 size={16} strokeWidth={1.8} />
        </button>
        <RowMore type={side.type} id={side.id} />
        <button
          type="button"
          className="icon-btn row-side-only"
          onClick={closePanel}
          title={t("settings.close")}
          aria-label={t("settings.close")}
        >
          <X size={16} strokeWidth={1.8} />
        </button>
      </div>
      <Beside.Provider value={true}>
        <Part key={side.id} on={row}>
          <RowView />
        </Part>
      </Beside.Provider>
    </aside>
  );
}

/** The row where the main area draws it. */
const rowInMain = (id: string) =>
  document.querySelector<HTMLElement>(`.main .db [data-row="${CSS.escape(id)}"]`);

/** The panel closed with the focus in it, or nowhere: back to the row it showed, in the table, without moving it. */
function focusRowAgain(panel: HTMLElement | null, id: string | undefined) {
  const at = document.activeElement;
  if (!id || !(at === document.body || panel?.contains(at))) return;
  // Once it is out of the page: in a narrow window the table is out of sight until then.
  queueMicrotask(() => {
    if (document.activeElement !== document.body && document.activeElement?.isConnected) return;
    const row = rowInMain(id);
    const name = row?.querySelector<HTMLElement>(".db-title-open, .db-card-title .db-cell");
    (name ?? row)?.focus({ preventScroll: true });
  });
}
