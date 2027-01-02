import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChartCard } from "./components/ChartCard.tsx";
import { Part } from "./components/Part.tsx";
import { MenuRow } from "./components/Popover.tsx";
import { TodayCard } from "./components/TodayCard.tsx";
import { ViewCard } from "./components/ViewCard.tsx";
import { dayOfInstant } from "./core/format.ts";
import { viewOf } from "./core/viewWidget.ts";
import { host } from "./host.ts";
import {
  charts,
  isOffline,
  openFromWidget,
  pressToast,
  refresh,
  removeWidget,
  TODAY_WIDGET,
  used,
  useStore,
} from "./store.ts";
import { useTheme } from "./theme.ts";
import { useShownView } from "./viewShown.ts";

const DRAG_THRESHOLD = 4;

/**
 * Nobody opens a widget again nor comes back to its window: it looks by itself, once a minute, whether what it shows is
 * still of now. On a new day it asks again (this month is another one, with nothing written), and after an answer that
 * did not come; without the server it asks once, so that it says since when its numbers are; and one with no live
 * changes to hear, every quarter of an hour. `behind`: what it shows is not the last the server would say.
 */
function useKeepsUp(behind: () => boolean) {
  const late = useRef(behind);
  useEffect(() => {
    let day = dayOfInstant(Date.now());
    used("widget.desktop");
    let alone = false;
    let minutes = 0;
    const timer = setInterval(() => {
      const s = useStore.getState();
      const today = dayOfInstant(Date.now());
      const offline = isOffline(s);
      minutes++;
      const deaf = s.settings.liveUnsupported && minutes % 15 === 0;
      if (today !== day || (offline ? !alone : late.current()) || deaf) refresh();
      if (today !== day) used("widget.desktop");
      day = today;
      alone = offline;
    }, 60_000);
    return () => clearInterval(timer);
  }, []);
}

/**
 * One desktop widget: a chart's card, the day's or that of a view he saved, in its own small window that sits on the
 * desktop, below the other windows (the shell makes it a "dock" window kept below, see apps/boni-desktop/widgets.cjs).
 */
export function WidgetPage({ widgetId, chartId }: { widgetId: string; chartId: string }) {
  const t = useStore((s) => s.t);
  if (chartId === TODAY_WIDGET)
    return (
      <Frame
        widgetId={widgetId}
        behind={() => !!useStore.getState().todayMissed}
        opens={[[t("widget.open"), () => openFromWidget("today")]]}
      >
        {(menu) => <TodayCard widgetMenu={menu} />}
      </Frame>
    );
  const view = viewOf(chartId);
  if (view)
    return (
      <Frame
        widgetId={widgetId}
        behind={() => !!useShownView.getState().missed}
        opens={[[t("widget.open"), () => openFromWidget(chartId.slice(1))]]}
      >
        {(menu) => <ViewCard of={view} widgetMenu={menu} />}
      </Frame>
    );
  return (
    <Frame
      widgetId={widgetId}
      behind={() => charts.behind}
      opens={[
        [t("widget.open"), () => openFromWidget(`chart:${chartId}`)],
        [t("widget.edit"), () => openFromWidget(`edit:${chartId}`)],
      ]}
    >
      {(menu) => <ChartCard chartId={chartId} compact className="widget-card" widgetMenu={menu} />}
    </Frame>
  );
}

/**
 * What every widget has around its card. It is fully interactive: hover for values, click to see a detail; its controls
 * show under the pointer (the period, a menu); drag anywhere to move it, the corner to resize it; right click opens the
 * same menu, whose first lines (`opens`) are the card's own.
 */
function Frame({
  widgetId,
  behind,
  opens,
  children,
}: {
  widgetId: string;
  behind: () => boolean;
  opens: [string, () => void][];
  children: (menu: (close: () => void) => ReactNode) => ReactNode;
}) {
  useTheme();
  useKeepsUp(behind);
  const t = useStore((s) => s.t);
  const toast = useStore((s) => s.toast);
  const desk = host.desktop!;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean; resize: boolean } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  // The shell takes note of the pointer and the window at the press, and moves the window with the real pointer
  // once it has moved a few pixels (a plain click stays a click on the chart).
  const onPointerDown = (e: React.PointerEvent, resize: boolean) => {
    if (e.button !== 0 || drag.current) return;
    const on = e.target as HTMLElement;
    if (
      !resize &&
      (on.closest("button, input, label, .menu, .pop-box, .card-controls, .toast") ||
        // The bar of a list that scrolls: past the room of what is in it.
        (on.scrollHeight > on.clientHeight && e.nativeEvent.offsetX >= on.clientWidth))
    )
      return;
    drag.current = { x: e.clientX, y: e.clientY, moved: false, resize };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    desk.widget.dragStart(resize ? "resize" : "move");
    if (resize) e.stopPropagation();
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
    d.moved = true;
    desk.widget.dragMove();
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    desk.widget.dragEnd();
    // the drag ends with a click on the chart: it must not open a detail
    if (d.moved) suppressClick.current = true;
  };

  const items: [string, () => void][] = [
    ...opens,
    [t("widget.refresh"), () => refresh()],
    [t("widget.hide"), () => desk.widget.hide()],
    [t("widget.remove"), () => void removeWidget(widgetId)],
  ];
  const widgetMenu = (close: () => void) => (
    <div className="menu-list" role="menu">
      {items.map(([label, run]) => (
        <MenuRow
          key={label}
          label={label}
          onClick={() => {
            close();
            run();
          }}
        />
      ))}
    </div>
  );

  return (
    <div
      className="widget"
      onPointerDown={(e) => onPointerDown(e, false)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onClickCapture={(e) => {
        if (suppressClick.current) {
          suppressClick.current = false;
          e.stopPropagation();
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <Part>{children(widgetMenu)}</Part>
      <div
        className="widget-resize"
        onPointerDown={(e) => onPointerDown(e, true)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        aria-hidden="true"
      />
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" onClick={() => pressToast()}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
      {menu && <WidgetMenu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}

function WidgetMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: [string, () => void][];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    // Inside the small window: shift left/up when it would stick out, by its size as laid out (it grows in from 97 %:
    // measured while it did, it ended 4 px below a 260 px window), and again if that size changes.
    const place = () => {
      const el = ref.current;
      if (!el) return;
      setPos({
        left: Math.max(4, Math.min(x, window.innerWidth - el.offsetWidth - 4)),
        top: Math.max(4, Math.min(y, window.innerHeight - el.offsetHeight - 4)),
      });
    };
    place();
    const ro = new ResizeObserver(place);
    if (ref.current) ro.observe(ref.current);
    return () => ro.disconnect();
  }, [x, y]);
  return (
    <>
      <div
        className="menu-catcher"
        onPointerDown={onClose}
        onContextMenu={(e) => e.preventDefault()}
      />
      <div ref={ref} className="menu" role="menu" style={pos}>
        {items.map(([label, run]) => (
          <button
            key={label}
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() => {
              onClose();
              run();
            }}
          >
            <span className="menu-text">{label}</span>
          </button>
        ))}
      </div>
    </>
  );
}
