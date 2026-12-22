// Inicio on the phone (docs/design-guide.md, «El móvil»): what waits, what the owner was in, today, and his charts.
import {
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Inbox,
  LogIn,
  Pin,
  Plus,
} from "lucide-react";
import { useEffect, useState } from "react";
import { signedOut } from "../core/account.ts";
import * as B from "../core/chartBuilder.ts";
import * as M from "../core/chartMath.ts";
import { today as deviceToday, untilTomorrow } from "../core/clock.ts";
import type { ChartSpec } from "../core/contract.ts";
import { toneOf } from "../core/palette.ts";
import {
  changeChart,
  configured,
  dismissRejected,
  inPages,
  loadInbox,
  loadToday,
  openCollection,
  openEditor,
  openPage,
  openRow,
  openRowById,
  openSettings,
  showChart,
  showTab,
  tickToday,
  useStore,
  useVisibleCharts,
} from "../store.ts";
import { useChartData } from "./ChartCard.tsx";
import { LargeTitle, Tick } from "./MobileParts.tsx";
import { SignedOut } from "./SignedOut.tsx";

const initials = (user: string) =>
  user
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "?";

/**
 * Inicio (decided 2026-10-31: Inicio is today): what waits in the Bandeja, what he was in a moment ago («Seguir
 * con»), what his calendars hold today (a task with its box) and the charts he keeps on Inicio. The account's
 * initial opens the settings; captures the server could not take wait at the top until he dismisses them.
 */
export function MobileHome() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const waiting = useStore(
    (s) => s.inbox.length + s.requests.length + s.cellNotices.length + s.instructionNotices.length,
  );
  const recent = useStore((s) => s.recent);
  const rejected = useStore((s) => s.rejected);
  // The day it is, for the date on top and for its list: at midnight both change at once (problem 331), and a list of
  // another day never shows as today's.
  const [day, setDay] = useState(() => deviceToday());
  const today = useStore((s) => (s.todayDay === day ? s.today : null));
  const all = useVisibleCharts();
  const charts = all.filter((c) => c.home);
  // The others, folded: taken off Inicio, a chart was nowhere on the phone (task 219).
  const off = all.filter((c) => !c.home);
  const [offOpen, setOffOpen] = useState(false);
  useEffect(() => {
    void loadInbox();
    let midnight: ReturnType<typeof setTimeout>;
    const look = () => {
      setDay(deviceToday());
      void loadToday();
      clearTimeout(midnight);
      // Two seconds into the day: the server, whose clock says which it is, is in it too.
      midnight = setTimeout(look, untilTomorrow() + 2000);
    };
    look();
    // Back on the app after a while: today may be another day, and the calendars may have changed.
    const again = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange", again);
    };
  }, [settings.serverUrl, settings.user]);
  if (signedOut(settings))
    return (
      <main className="m-scroll center">
        <SignedOut />
      </main>
    );
  if (!configured(settings))
    return (
      <main className="m-scroll center">
        <div className="empty-state">
          <img src="./favicon.png" alt="" width={56} height={56} />
          <p>{t("home.setup")}</p>
          <button type="button" className="btn primary" onClick={() => openSettings()}>
            {t("home.setupButton")}
          </button>
        </div>
      </main>
    );
  return (
    <main className="m-scroll m-screen">
      <LargeTitle
        title={t("tab.home")}
        sub={new Intl.DateTimeFormat(settings.language === "en" ? "en-GB" : "es-ES", {
          weekday: "long",
          day: "numeric",
          month: "long",
          timeZone: "UTC",
        }).format(new Date(`${day}T12:00:00Z`))}
        right={
          <button
            type="button"
            className="m-avatar"
            onClick={() => openSettings()}
            title={t("top.settings")}
            aria-label={t("top.settings")}
          >
            {initials(settings.user ?? "")}
          </button>
        }
      />
      {settings.legacyToken && (
        <button type="button" className="m-banner warn" onClick={() => openSettings()}>
          <LogIn size={20} strokeWidth={1.8} />
          <span>{t("account.legacy")}</span>
          <ChevronRight size={18} strokeWidth={1.8} />
        </button>
      )}
      {rejected.length > 0 && (
        <div className="m-card rejected">
          <h3>{t("queue.rejected")}</h3>
          {rejected.map((item) => (
            <div key={item.request.client_id} className="m-row-line">
              <span className="m-row-text">
                {String(item.request.values.concept ?? "")}{" "}
                {String(item.request.values.amount ?? "")}: {item.error}
              </span>
              <button
                type="button"
                className="btn ghost"
                onClick={() => void dismissRejected(item.request.client_id)}
              >
                {t("queue.dismiss")}
              </button>
            </div>
          ))}
        </div>
      )}
      {waiting > 0 && (
        <button type="button" className="m-banner" onClick={() => showTab("inbox")}>
          <Inbox size={20} strokeWidth={1.8} />
          <span>{t("home.waiting", { n: waiting })}</span>
          <ChevronRight size={18} strokeWidth={1.8} />
        </button>
      )}
      {recent.length > 0 && (
        <section>
          <h2 className="m-label">{t("home.continue")}</h2>
          <div className="m-carousel">
            {recent.slice(0, 8).map((r) => (
              <button
                key={`${r.kind}:${r.id}`}
                type="button"
                className="m-tile"
                onClick={() =>
                  void inPages(() =>
                    r.kind === "page"
                      ? openPage(r.id)
                      : r.kind === "collection"
                        ? openCollection(r.id)
                        : openRow(r.type, r.id),
                  )
                }
              >
                {r.kind === "collection" ? (
                  <Database size={18} strokeWidth={1.8} />
                ) : (
                  <FileText size={18} strokeWidth={1.8} />
                )}
                <span>{r.title || t("page.untitled")}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {today !== null && (
        <section>
          <h2 className="m-label">{t("home.today")}</h2>
          {today.length ? (
            <ul className="m-group">
              {today.map((x) => (
                <li key={x.id} className="m-item">
                  {x.doneField && (
                    <Tick
                      on={x.done}
                      label={x.done ? t("list.undone") : t("list.done")}
                      toggle={() => void tickToday(x)}
                    />
                  )}
                  <button
                    type="button"
                    className="m-item-main"
                    onClick={() => void openRowById(x.id, x.type)}
                  >
                    <span className={`m-item-title${x.done ? " done" : ""}`}>
                      {x.title || t("page.untitled")}
                    </span>
                    <span className="m-item-sub">
                      {[x.start ?? t("home.allDay"), x.collection].join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-hint">{t("home.todayNone")}</p>
          )}
        </section>
      )}
      <section>
        <h2 className="m-label">{t("tab.charts")}</h2>
        {charts.length > 0 ? (
          <div className="m-list">
            {charts.map((spec) => (
              <ChartRow key={spec.id} spec={spec} />
            ))}
          </div>
        ) : (
          <p className="m-hint">{t("home.noCharts")}</p>
        )}
        {off.length > 0 && (
          <>
            <button
              type="button"
              className="m-off-home"
              aria-expanded={offOpen}
              onClick={() => setOffOpen(!offOpen)}
            >
              {t("home.offCharts", { n: off.length })}
              <ChevronDown
                size={18}
                strokeWidth={1.8}
                className={`chev${offOpen ? " open" : ""}`}
              />
            </button>
            {offOpen && (
              <div className="m-list">
                {off.map((spec) => (
                  <div key={spec.id} className="m-chart-line">
                    <ChartRow spec={spec} />
                    <button
                      type="button"
                      className="m-icon"
                      title={t("charts.pinHome")}
                      aria-label={`${t("charts.pinHome")}: ${spec.title}`}
                      onClick={() =>
                        void changeChart({ ...spec, home: true }, t("charts.pinnedHome"))
                      }
                    >
                      <Pin size={20} strokeWidth={1.8} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <button
          type="button"
          className="m-add"
          onClick={() => openEditor(B.newSpec(t("charts.newTitle")), true)}
        >
          <Plus size={20} strokeWidth={1.8} />
          {t("charts.new")}
        </button>
      </section>
    </main>
  );
}

/** A chart on Inicio: its colour, name, period and total; a tap opens it on the whole screen. */
function ChartRow({ spec }: { spec: ChartSpec }) {
  const t = useStore((s) => s.t);
  const { data } = useChartData(spec.id);
  const value = data?.total != null ? M.formatAuto(data.total, data.unit ?? "EUR") : "";
  return (
    <button type="button" className="m-chart-row" onClick={() => showChart(spec.id)}>
      <span className="card-dot" style={{ background: toneOf(spec.color) ?? "var(--accent)" }} />
      <span className="m-chart-row-text">
        <span className="m-chart-row-name">{spec.title}</span>
        <span className="m-chart-row-sub">{B.periodLabel(t, spec.period)}</span>
      </span>
      {value && <span className="m-chart-row-value">{value}</span>}
      <ChevronRight size={20} strokeWidth={1.8} className="m-chevron" />
    </button>
  );
}
