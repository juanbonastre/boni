/**
 * «Hoy» in a widget of the computer (task 325): the day, a line for each thing the calendars hold today and, under them,
 * what was left undone, each task with its box. What it says is the server's or says of when it is, never another day's.
 */
import { MoreHorizontal } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { LeftTask, TodayItem } from "../core/agent.ts";
import { dayOfInstant, hourOf, moment } from "../core/format.ts";
import { dayText } from "../core/recordLine.ts";
import { host } from "../host.ts";
import { changeLeft, isOffline, leftKey, tickToday, useStore } from "../store.ts";
import { PopButton } from "./Popover.tsx";
import { dayWords, TodayLeft, useToday } from "./TodayView.tsx";

const open = (screen: string) => host.desktop?.openMain(screen);
const NONE: LeftTask[] = [];

export function TodayCard({ widgetMenu }: { widgetMenu: (close: () => void) => ReactNode }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { day, items } = useToday();
  const left = useStore((s) => (s.todayDay === day ? s.todayLeft : NONE));
  const leftTotal = useStore((s) => s.todayLeftTotal);
  const [menuOpen, setMenuOpen] = useState(false);
  /** The ones left undone on their way to the server: ticked at once, and not asked twice. */
  const [going, setGoing] = useState<ReadonlySet<string>>(new Set());
  const press = async (x: LeftTask) => {
    const key = leftKey(x);
    if (going.has(key)) return;
    setGoing((s) => new Set(s).add(key));
    await changeLeft(x, "done");
    setGoing((s) => new Set([...s].filter((k) => k !== key)));
  };
  return (
    <section
      className={`card chart-card compact widget-card day-card${menuOpen ? " controls-open" : ""}`}
      aria-label={t("home.today")}
    >
      <header className="card-head">
        <div className="card-titles">
          <h3 className="card-title day-of">{dayWords(day, lang)}</h3>
        </div>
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
      {items ? (
        <div className="day-lists">
          {items.length ? (
            <ul className="day-list" aria-label={t("home.today")}>
              {items.map((x) => (
                <DayLine
                  key={`${x.id} ${x.time ?? ""}`}
                  item={x}
                  done={x.done}
                  box={x.doneField !== null}
                  when={x.start ?? ""}
                  tick={() => void tickToday(x)}
                />
              ))}
            </ul>
          ) : (
            <p className="day-none">{t("home.todayNone")}</p>
          )}
          <TodayLeft className="day-none" />
          {left.length > 0 && (
            <>
              <h4 className="day-left">{t("today.left")}</h4>
              <ul className="day-list" aria-label={t("today.left")}>
                {left.map((x) => (
                  <DayLine
                    key={leftKey(x)}
                    item={x}
                    done={going.has(leftKey(x))}
                    box
                    when={dayText(x.day, lang, day)}
                    tick={() => void press(x)}
                  />
                ))}
              </ul>
              {leftTotal > left.length && (
                <p className="day-none">{t("db.left", { n: left.length, all: leftTotal })}</p>
              )}
            </>
          )}
        </div>
      ) : (
        <NotHere />
      )}
      {items && <SinceWhen />}
    </section>
  );
}

/** One line: its box, or a mark where it has none; its name, that opens it in Boni; and its hour or its day. */
function DayLine({
  item,
  done,
  box,
  when,
  tick,
}: {
  item: Pick<TodayItem, "id" | "title">;
  done: boolean;
  box: boolean;
  when: string;
  tick: () => void;
}) {
  const t = useStore((s) => s.t);
  const title = item.title || t("page.untitled");
  return (
    <li className={`day-line${done ? " done" : ""}`}>
      {box ? (
        <label className="day-box">
          <input
            type="checkbox"
            className="blk-check"
            checked={done}
            aria-label={`${t("list.done")}: ${title}`}
            onChange={tick}
          />
        </label>
      ) : (
        <span className="day-box" aria-hidden="true">
          <span className="day-mark" />
        </span>
      )}
      <button
        type="button"
        className="day-title"
        title={title}
        onClick={() => open(`note:${item.id}`)}
      >
        {title}
      </button>
      {when && <span className="day-when">{when}</span>}
    </li>
  );
}

/** Nothing of today to show yet: why, unless it is only on its way. */
function NotHere() {
  const t = useStore((s) => s.t);
  const failed = useStore((s) => s.todayMissed);
  const offline = useStore(isOffline);
  return (
    <div className="card-empty muted day-empty">
      {offline || failed?.why === "offline"
        ? t("chart.offlineNoData")
        : failed
          ? t("chart.failed")
          : t("chart.loading")}
    </div>
  );
}

/** Under a list that is not the server's of now: why, and since when it is, as under a chart. */
function SinceWhen() {
  const t = useStore((s) => s.t);
  const at = useStore((s) => s.todayAt);
  const failed = useStore((s) => s.todayMissed);
  const offline = useStore(isOffline);
  const kept = useStore((s) => s.todayKept);
  if (at === null || (!failed && !offline && !kept)) return null;
  const why =
    offline || failed?.why === "offline"
      ? t("chart.offline")
      : failed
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
