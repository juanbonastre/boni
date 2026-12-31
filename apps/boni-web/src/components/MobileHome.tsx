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
import { doneClass } from "../core/agent.ts";
import * as B from "../core/chartBuilder.ts";
import * as M from "../core/chartMath.ts";
import type { ChartSpec } from "../core/contract.ts";
import { toneOf } from "../core/palette.ts";
import {
  changeChart,
  configured,
  inboxCount,
  inPages,
  loadInbox,
  newChart,
  openCollection,
  openEditor,
  openOutside,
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
import { FreeButton } from "./FreeTime.tsx";
import { GoingOn } from "./GoingOn.tsx";
import { MobileLeft } from "./LeftUndone.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { LargeTitle, Tick } from "./MobileParts.tsx";
import { Part } from "./Part.tsx";
import { RejectedList } from "./Rejected.tsx";
import { PhoneSamples } from "./SampleTables.tsx";
import { SignedOut } from "./SignedOut.tsx";
import { CalendarLink, dayWords, OutsideOf, TodayLeft, useToday } from "./TodayView.tsx";

const initials = (user: string) =>
  user
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "?";

/**
 * Inicio (decided 2026-10-31: Inicio is today): what waits in the Bandeja, what he was in a moment ago («Seguir
 * con»), what his calendars hold today and his tasks (each with its box) and the charts he keeps on Inicio. The account's
 * initial opens the settings; captures the server could not take wait at the top until he dismisses them.
 */
export function MobileHome() {
  const t = useStore((s) => s.t);
  const settings = useStore((s) => s.settings);
  const waiting = useStore(inboxCount);
  const recent = useStore((s) => s.recent);
  const rejected = useStore((s) => s.rejected.length > 0);
  // The day it is, for the date on top and for its list.
  const { day, items: today, failed, again } = useToday();
  const all = useVisibleCharts();
  const charts = all.filter((c) => c.home);
  // The others, folded: taken off Inicio, a chart was nowhere on the phone (task 219).
  const off = all.filter((c) => !c.home);
  const [offOpen, setOffOpen] = useState(false);
  useEffect(() => {
    void loadInbox();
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
        sub={dayWords(day, settings.language)}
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
      {rejected && (
        <div className="m-card rejected">
          <h3>{t("queue.rejected")}</h3>
          <RejectedList />
        </div>
      )}
      {waiting > 0 && (
        <button type="button" className="m-banner" onClick={() => showTab("inbox")}>
          <Inbox size={20} strokeWidth={1.8} />
          <span>{t("home.waiting", { n: waiting })}</span>
          <ChevronRight size={18} strokeWidth={1.8} />
        </button>
      )}
      <Part>
        <GoingOn />
      </Part>
      <PhoneSamples />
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
                    onClick={() =>
                      void (x.external ? openOutside(x.id) : openRowById(x.id, x.type, x.time))
                    }
                  >
                    <span className={`m-item-title${doneClass(x.done, x.look)}`}>
                      {x.title || t("page.untitled")}
                    </span>
                    <span className="m-item-sub">
                      {`${x.start ?? t("home.allDay")} · `}
                      {x.external ? <OutsideOf item={x} /> : x.collection}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-hint">{t("home.todayNone")}</p>
          )}
          <TodayLeft className="m-hint" />
          <FreeButton className="m-off-home" />
          <CalendarLink className="m-off-home" />
        </section>
      )}
      {/* Nothing of the day, not even of before: it is said, not left out (task 386). */}
      {today === null && failed && (
        <section>
          <h2 className="m-label">{t("home.today")}</h2>
          <LoadFailed failed={failed} again={again} />
        </section>
      )}
      <Part>
        <MobileLeft day={day} />
      </Part>
      <section>
        <h2 className="m-label">{t("tab.charts")}</h2>
        {charts.length > 0 ? (
          <div className="m-list">
            {charts.map((spec) => (
              <Part key={spec.id} on={spec}>
                <ChartRow spec={spec} />
              </Part>
            ))}
          </div>
        ) : (
          <p className="m-hint">{t(off.length ? "home.noCharts" : "home.noChartsYet")}</p>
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
                    <Part on={spec}>
                      <ChartRow spec={spec} />
                    </Part>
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
        <button type="button" className="m-add" onClick={() => openEditor(newChart(), true)}>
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
