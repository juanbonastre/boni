import { withoutButtons } from "@boni/views";
import { useEffect, useMemo, useRef, useState } from "react";
import { OwnCards } from "./components/DatabaseBlock.tsx";
import { AllNear } from "./components/Images.tsx";
import { type DataRow, parseViewFirst, type ViewDrawn, type ViewFirst } from "./core/agent.ts";
import { readJson } from "./core/storage.ts";
import { type ViewOf, viewFile } from "./core/viewWidget.ts";
import { type DrawnCards, host } from "./host.ts";
import { useCalcs } from "./ownCalcs.ts";
import { deviceFiles } from "./store.ts";
import { useTheme } from "./theme.ts";

/** What does not come in this long is left out of the picture, which says so. The phone waits a minute (WidgetRenderer.kt). */
const WAIT_MS = 20_000;

/**
 * The cards of a view of his own drawn to become pictures (`?picture=@view:<collection>:<view>`, docs/vistas.md §8):
 * the phone's widget of a list shows them as the app draws them. Like a chart's (Picture.tsx), this page is never
 * shown. The list is the one that the app has just kept for the widget: it is read here, never asked for nor written.
 * When nothing is waited for, the app is told where each card is.
 */
export function OwnShot({
  of: { type, view },
  theme,
}: {
  of: ViewOf;
  /** The widget's: what the phone calls light is not always what its WebView does. */
  theme?: "light" | "dark";
}) {
  useTheme(theme);
  const [list, setList] = useState<{ at: number; list: ViewFirst } | null>(null);
  useEffect(() => {
    void readJson<{ at?: unknown; list?: unknown }>(deviceFiles, viewFile({ type, view })).then(
      (kept) => {
        const list = parseViewFirst(kept?.list);
        if (!list || typeof kept?.at !== "number") return host.phone?.pictureReady(null);
        if (list.own && list.rows.length) return setList({ at: kept.at, list });
        host.phone?.pictureReady(kept.at, { mark: list.mark, whole: true, cards: [] });
      },
    );
  }, [type, view]);
  return list?.list.own ? <Shot at={list.at} list={list.list} own={list.list.own} /> : null;
}

function Shot({ at, list, own }: { at: number; list: ViewFirst; own: ViewDrawn }) {
  const box = useRef<HTMLDivElement>(null);
  const spec = useMemo(() => withoutButtons(own.spec), [own.spec]);
  const rows = useMemo(
    () => list.rows.map((r): DataRow => ({ id: r.id, values: r.values ?? {}, updated: 0 })),
    [list.rows],
  );
  const calcs = useCalcs(own.type, spec, own.slots, rows, own.titles);
  const waits =
    !calcs.missed &&
    rows.some((r) => spec.calcs?.some((c) => calcs.of(r, c.id) === undefined) ?? false);
  const now = useRef({ waits, short: false });
  now.current = { waits, short: !!calcs.missed || calcs.failed.some((f) => f.limit) };

  useEffect(() => {
    const until = Date.now() + WAIT_MS;
    let seen = 0;
    // Looked at by a timer: a page that is never on the screen may get no frames, nor what depends on them.
    const timer = setInterval(() => {
      const el = box.current;
      if (!el) return;
      const images = [...el.querySelectorAll("img")];
      const coming =
        now.current.waits ||
        !!el.querySelector('[data-state="asked"]') ||
        images.some((i) => !i.complete);
      const late = coming && Date.now() > until;
      // Twice the same, for what has just come to be laid out.
      seen = coming ? 0 : seen + 1;
      if (seen < 2 && !late) return;
      clearInterval(timer);
      const short = late || now.current.short || !!el.querySelector('[data-state="missed"]');
      const cards = cardsOf(el, rows);
      host.phone?.pictureReady(at, { mark: list.mark, whole: !short, cards });
    }, 150);
    return () => clearInterval(timer);
  }, [at, list, rows]);

  return (
    <AllNear value={true}>
      <div ref={box} className="picture-cards own-widget">
        <OwnCards
          type={own.type}
          rows={rows}
          spec={spec}
          slots={own.slots}
          titles={own.titles}
          inside
        />
      </div>
    </AllNear>
  );
}

/** The ones in the picture, whole or not: which of them it shows is for the phone to say. */
const cardsOf = (el: HTMLElement, rows: readonly DataRow[]): DrawnCards["cards"] =>
  [...el.querySelectorAll(".own-item")].flatMap((card, i) => {
    const { x, y, width: w, height: h } = card.getBoundingClientRect();
    const row = rows[i];
    return row && y < window.innerHeight ? [{ id: row.id, x, y, w, h }] : [];
  });
