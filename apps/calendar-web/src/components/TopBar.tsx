/** The calendar's top bar: the month shown, today, previous and next, the kind of view and the panels. */
import { civilFromDays, monthNames } from "@boni/calendar";
import { Check, ChevronDown, ChevronLeft, ChevronRight, PanelLeft, PanelRight } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "../i18n.ts";
import { useApp, useVisible, type ViewKind, visibleDays, wholeDays } from "../store.ts";
import { Menu } from "./Menu.tsx";
import { WaitLine } from "./WaitLine.tsx";

/** `text` once it has lasted a second, and nothing as soon as it is empty: a cut nobody notices moves nothing. */
function useLasting(text: string): string {
  const [lasting, setLasting] = useState(false);
  const some = text !== "";
  useEffect(() => {
    if (!some) return setLasting(false);
    const timer = setTimeout(() => setLasting(true), 1000);
    return () => clearTimeout(timer);
  }, [some]);
  return lasting ? text : "";
}

export function TopBar() {
  const view = useApp((s) => s.view);
  const nDays = useApp((s) => s.nDays);
  const settings = useApp((s) => s.settings);
  const sidebarOpen = useApp((s) => s.sidebarOpen);
  const detailMode = useApp((s) => s.detailMode);
  const popoverId = useApp((s) => s.popoverId);
  const selectedId = useApp((s) => s.selectedId);
  const start = useVisible((s) => s.start);
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState(String(nDays));
  const n = useApp(visibleDays);
  const focus = view === "month" ? start : start + Math.floor(n / 2);
  const { y, m } = civilFromDays(focus);
  // Days of two months: both are said.
  const a = civilFromDays(start);
  const b = civilFromDays(view === "month" ? start : start + n - 1);
  const two = view !== "month" && a.m !== b.m;

  const choose = (v: ViewKind, days?: number) => {
    useApp.getState().setView(v, days);
    setOpen(false);
  };
  const chooseCustom = () => {
    const days = wholeDays(Number(custom));
    setCustom(String(days));
    choose("days", days);
  };
  const label =
    view === "day"
      ? t("view.day")
      : view === "week"
        ? t("view.week")
        : view === "month"
          ? t("view.month")
          : t("view.days", { n: nDays });

  const compact = useApp((s) => s.compact);
  const sample = useApp((s) => s.source === "sample");
  const offline = useApp((s) => s.source === "server" && s.remote.status === "offline");
  const unsent = useApp((s) => s.unsent);
  // What is shown is the last copy, and what is changed waits: said while it lasts (task 215).
  const cut = useLasting(
    [
      ...(offline ? [t("server.offline")] : []),
      ...(unsent ? [t("server.unsent", { n: unsent })] : []),
    ].join(" · "),
  );
  const long = monthNames(settings.locale, "long");
  const short = monthNames(settings.locale, "short");
  const name = two
    ? a.y === b.y
      ? `${short[a.m - 1]} – ${short[b.m - 1]}`
      : `${short[a.m - 1]} ${a.y} – ${short[b.m - 1]}`
    : long[m - 1];
  const shown = two ? b.y : y;
  // In little room, «Dic–Ene ’27»: both months still, and the year they end in.
  const brief = two ? `${short[a.m - 1]}–${short[b.m - 1]}` : (short[m - 1] ?? "");
  const briefYear = two ? `’${String(b.y).slice(2)}` : String(y);
  return (
    <header className="topbar">
      <WaitLine />
      {!sidebarOpen && (
        <button
          type="button"
          className="icon-btn"
          title={t("sidebar.toggle")}
          onClick={() => useApp.getState().toggleSidebar()}
        >
          <PanelLeft size={16} strokeWidth={1.8} />
        </button>
      )}
      <div className="title-box">
        <h1 className="title" aria-label={`${name} ${shown}`} title={`${name} ${shown}`}>
          <span className="title-month" data-short={brief}>
            {compact ? brief : name}
          </span>{" "}
          <span className="title-year" data-short={briefYear}>
            {compact ? briefYear : shown}
          </span>
        </h1>
        {/* Without a server the calendar is the invented sample, made anew at every start. */}
        {sample && <span className="title-note">{t("sample.notSaved")}</span>}
        {cut && (
          <span className="title-note" role="status" title={cut}>
            {cut}
          </span>
        )}
      </div>
      <span className="spacer" />
      <div className="view-picker">
        <button
          type="button"
          className="pill"
          onClick={() => setOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={open}
        >
          {label}
          <ChevronDown size={14} strokeWidth={1.8} />
        </button>
        <Menu open={open} onClose={() => setOpen(false)} className="view-menu">
          {(
            [
              ["day", t("view.day"), "D"],
              ["week", t("view.week"), "W"],
              ["month", t("view.month"), "M"],
            ] as const
          ).map(([k, name, key]) => (
            <button
              type="button"
              key={k}
              role="menuitemradio"
              aria-checked={view === k}
              className="menu-item"
              onClick={() => choose(k)}
            >
              <span className="menu-check">{view === k && <Check size={14} />}</span>
              {name}
              <kbd>{key}</kbd>
            </button>
          ))}
          <div className="menu-sep" />
          <div className="menu-item custom">
            <span className="menu-check">{view === "days" && <Check size={14} />}</span>
            <label htmlFor="custom-days">{t("view.customN")}</label>
            <input
              id="custom-days"
              type="number"
              min={2}
              max={14}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") chooseCustom();
              }}
            />
            <button type="button" className="mini-btn" onClick={chooseCustom}>
              OK
            </button>
          </div>
        </Menu>
      </div>
      <button type="button" className="pill" onClick={() => useApp.getState().goToday()}>
        {t("nav.today")}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("nav.prev")}
        onClick={() => useApp.getState().step(-1)}
      >
        <ChevronLeft size={17} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("nav.next")}
        onClick={() => useApp.getState().step(1)}
      >
        <ChevronRight size={17} strokeWidth={1.8} />
      </button>
      {!compact && (
        <button
          type="button"
          className={`icon-btn ${detailMode === "panel" && (popoverId || selectedId) ? "active" : ""}`}
          title={t("panel.toggle")}
          onClick={() => {
            const s = useApp.getState();
            s.setDetailMode(s.detailMode === "panel" ? "popover" : "panel");
          }}
        >
          <PanelRight size={16} strokeWidth={1.8} />
        </button>
      )}
    </header>
  );
}
