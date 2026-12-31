/**
 * «Hoy» on the computer (task 236, problem 303): what the owner's calendars hold today and his tasks of
 * today, one click from anywhere, as Inicio says it on the phone, and under it what was left undone (LeftUndone.tsx); in
 * a browser, also the way to Boni Calendar's page (problem 425).
 */
import { CalendarDays, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { doneClass, type TodayItem } from "../core/agent.ts";
import { today as deviceToday, untilTomorrow } from "../core/clock.ts";
import type { NotLoaded } from "../core/notLoaded.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { host } from "../host.ts";
import type { Lang } from "../i18n.ts";
import { loadToday, openOutside, openRowHere, tickToday, useStore, watchDay } from "../store.ts";
import { FreeButton } from "./FreeTime.tsx";
import { GoingOn } from "./GoingOn.tsx";
import { LeftUndone } from "./LeftUndone.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Part } from "./Part.tsx";
import { LargeHeading } from "./titleInView.tsx";

/** While an external calendar has not come to the server, today is asked for again after so long, each time longer. */
const COMING_MS = [3000, 10_000, 30_000, 120_000];
/** With external calendars, today is read again as often as Boni Calendar does: nothing says that one changed. */
const OUTSIDE_MS = 10 * 60_000;

/**
 * The day it is and its list. At midnight both change at once (problem 331), and a list of another day never shows as
 * today's: `items` is null until the day's own has come. `failed`: why the last time it was asked for it did not come.
 */
export function useToday(): {
  day: string;
  items: TodayItem[] | null;
  failed: NotLoaded | null;
  again: () => Promise<void>;
} {
  const server = useStore((s) => s.settings.serverUrl);
  const user = useStore((s) => s.settings.user);
  const [day, setDay] = useState(() => deviceToday());
  const [failed, setFailed] = useState<NotLoaded | null>(null);
  const items = useStore((s) => (s.todayDay === day ? s.today : null));
  const again = useCallback(async () => setFailed(await loadToday()), []);
  useEffect(() => {
    let midnight: ReturnType<typeof setTimeout>;
    const look = () => {
      setDay(deviceToday());
      void again();
      clearTimeout(midnight);
      // Two seconds into the day: the server, whose clock says which it is, is in it too.
      midnight = setTimeout(look, untilTomorrow() + 2000);
    };
    look();
    // Back on the app after a while: today may be another day, and the calendars may have changed.
    const back = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange", back);
    };
  }, [server, user, again]);
  // What another device or Boni changes meanwhile shows by itself.
  const changed = useCallback(() => {
    // A computer that slept over midnight: this comes before its timer.
    setDay(deviceToday());
    void again();
  }, [again]);
  useEffect(() => watchDay(changed), [server, user, changed]);
  const at = useStore((s) => s.todayAt);
  const outside = useStore((s) => s.todayMissing !== null);
  const coming = useStore((s) => (s.todayMissing?.length ?? 0) > 0);
  const tries = useRef(0);
  useEffect(() => {
    if (!coming) tries.current = 0;
    if (!outside) return;
    const soon = coming ? COMING_MS[tries.current++] : undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void again();
    }, soon ?? OUTSIDE_MS);
    return () => clearInterval(timer);
  }, [at, outside, coming, again]);
  return { day, items, failed, again };
}

/**
 * Under a list that leaves some of today out: «Se muestran 30 de 42» (task 245), and the external calendars whose events
 * the server does not have yet (task 386).
 */
export function TodayLeft({ className }: { className: string }) {
  const t = useStore((s) => s.t);
  const n = useStore((s) => s.today?.length ?? 0);
  const all = useStore((s) => s.todayTotal);
  const missing = useStore((s) => s.todayMissing);
  return (
    <>
      {n > 0 && all > n && <p className={className}>{t("db.left", { n, all })}</p>}
      {missing && missing.length > 0 && (
        <p className={className}>{t("outside.missing", { names: missing.join(", ") })}</p>
      )}
    </>
  );
}

/** Whose an event of an external calendar is, and that it opens in another app: Boni Calendar (task 386). */
export function OutsideOf({ item }: { item: Pick<TodayItem, "collection"> }) {
  const t = useStore((s) => s.t);
  return (
    <>
      {`${item.collection} `}
      <ExternalLink
        className="outside-mark"
        size={12}
        strokeWidth={1.8}
        role="img"
        aria-label={t("outside.opens")}
      />
    </>
  );
}

/** «jueves, 24 de diciembre». */
export const dayWords = (day: string, lang: Lang) =>
  new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${day}T12:00:00Z`));

/** The way to Boni Calendar's page, where this server gives it (a browser); the installed apps have their own icon. */
export function CalendarLink({ className }: { className: string }) {
  if (!host.calendarPage) return null;
  return (
    <a className={className} href={host.calendarPage}>
      <CalendarDays size={15} strokeWidth={1.8} />
      Boni Calendar
    </a>
  );
}

export function TodayView() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { day, items, failed, again } = useToday();
  return (
    <div className="content page-doc today-page" tabIndex={-1}>
      <div className="doc">
        <div className="today-head">
          <LargeHeading>{t("home.today")}</LargeHeading>
          <div className="today-ways">
            <FreeButton className="btn" />
            <CalendarLink className="btn" />
          </div>
        </div>
        <p className="today-day">{dayWords(day, lang)}</p>
        <Part>
          <GoingOn />
        </Part>
        {items ? (
          <>
            {items.length ? (
              <ul
                className="today-list"
                aria-label={t("home.today")}
                data-boni-action="entities.dated"
              >
                {items.map((x) => (
                  <li
                    key={x.id}
                    className="today-item"
                    // One of an external calendar is no record: Boni cannot be told of it by its id.
                    {...(x.external
                      ? {}
                      : pointAttrs({ kind: "row", id: x.id }, chipTitle(x.collection, x.title)))}
                  >
                    <span className="today-time">{x.start ?? t("home.allDay")}</span>
                    <span className="today-box">
                      {x.doneField && (
                        <input
                          type="checkbox"
                          className="blk-check"
                          checked={x.done}
                          aria-label={`${t("list.done")}: ${x.title || t("page.untitled")}`}
                          onChange={() => void tickToday(x)}
                        />
                      )}
                    </span>
                    <button
                      type="button"
                      className="today-main"
                      data-boni-action="screen.open"
                      onClick={() =>
                        void (x.external
                          ? openOutside(x.id)
                          : openRowHere(x.type, x.id, undefined, x.time))
                      }
                    >
                      <span className={`today-title${doneClass(x.done, x.look)}`}>
                        {x.title || t("page.untitled")}
                      </span>
                      <span className="today-of">
                        {x.external ? <OutsideOf item={x} /> : x.collection}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="today-none">{t("home.todayNone")}</p>
            )}
            <TodayLeft className="today-none" />
          </>
        ) : failed ? (
          <LoadFailed failed={failed} again={again} />
        ) : (
          <div className="find-loading" aria-hidden="true" />
        )}
        <LeftUndone day={day} />
      </div>
    </div>
  );
}
