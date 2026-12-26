/**
 * What the widgets of the computer with a list have in common, the day's (task 325) and that of a view he saved (task
 * 336): the card with its menu, why there is nothing to show yet, and since when is what is shown.
 */
import { MoreHorizontal } from "lucide-react";
import { type ReactNode, useState } from "react";
import { dayOfInstant, hourOf, moment } from "../core/format.ts";
import type { NotLoaded } from "../core/notLoaded.ts";
import { isOffline, useStore } from "../store.ts";
import { PopButton } from "./Popover.tsx";

export function ListCard({
  label,
  title,
  widgetMenu,
  children,
}: {
  label: string;
  title: ReactNode;
  widgetMenu: (close: () => void) => ReactNode;
  children: ReactNode;
}) {
  const t = useStore((s) => s.t);
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <section
      className={`card chart-card compact widget-card day-card${menuOpen ? " controls-open" : ""}`}
      aria-label={label}
    >
      <header className="card-head">
        <div className="card-titles">{title}</div>
        <div className="card-controls" onPointerDown={(e) => e.stopPropagation()}>
          <PopButton
            className="ctl"
            title={t("controls.more")}
            label={<MoreHorizontal size={15} strokeWidth={1.8} />}
            onOpenChange={setMenuOpen}
          >
            {(close) => widgetMenu(close)}
          </PopButton>
        </div>
      </header>
      {children}
    </section>
  );
}

/** Nothing to show yet: why, unless it is only on its way. */
export function NotHere({ missed }: { missed: NotLoaded | null }) {
  const t = useStore((s) => s.t);
  const offline = useStore(isOffline);
  return (
    <div className="card-empty muted day-empty">
      {offline || missed?.why === "offline"
        ? t("chart.offlineNoData")
        : missed
          ? t("chart.failed")
          : t("chart.loading")}
    </div>
  );
}

/** Under a list that is not the server's of now: why, and since when it is, as under a chart. */
export function SinceWhen({
  at,
  missed,
  kept,
}: {
  /** When the server said it, and why it has not said it again since it was asked to. */
  at: number | null;
  missed: NotLoaded | null;
  /** It is the one the device kept. */
  kept: boolean;
}) {
  const t = useStore((s) => s.t);
  const offline = useStore(isOffline);
  if (at === null || (!missed && !offline && !kept)) return null;
  const why =
    offline || missed?.why === "offline"
      ? t("chart.offline")
      : missed
        ? t("chart.failed")
        : undefined;
  const today = dayOfInstant(at) === dayOfInstant(Date.now());
  const of = today
    ? t("chart.ofToday", { hour: hourOf(at) })
    : t("chart.ofDay", { when: moment(at) });
  return (
    <div className="card-note" title={why}>
      <span className="ring" />
      <span>
        {why && <span className="why">{why} · </span>}
        <span className="of">{of}</span>
      </span>
    </div>
  );
}
