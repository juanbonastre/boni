/**
 * «Hoy» in a widget of the computer (task 325): the day, a line for each thing the calendars hold today and, under them,
 * what was left undone, each task with its box. What it says is the server's or says of when it is, never another day's.
 */
import { type ReactNode, useState } from "react";
import { doneClass, type LeftTask, type TodayItem } from "../core/agent.ts";
import { dayText } from "../core/recordLine.ts";
import { host } from "../host.ts";
import { changeLeft, leftKey, openOutside, tickToday, useStore } from "../store.ts";
import { ListCard, NotHere, SinceWhen } from "./ListCard.tsx";
import { dayWords, OutsideOf, TodayLeft, useToday } from "./TodayView.tsx";

const open = (screen: string) => host.desktop?.openMain(screen);
const NONE: LeftTask[] = [];

export function TodayCard({ widgetMenu }: { widgetMenu: (close: () => void) => ReactNode }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const { day, items } = useToday();
  const left = useStore((s) => (s.todayDay === day ? s.todayLeft : NONE));
  const leftTotal = useStore((s) => s.todayLeftTotal);
  const at = useStore((s) => s.todayAt);
  const missed = useStore((s) => s.todayMissed);
  const kept = useStore((s) => s.todayKept);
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
    <ListCard
      label={t("home.today")}
      title={<h3 className="card-title day-of">{dayWords(day, lang)}</h3>}
      widgetMenu={widgetMenu}
    >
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
        <NotHere missed={missed} />
      )}
      {items && <SinceWhen at={at} missed={missed} kept={kept} />}
    </ListCard>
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
  item: Pick<TodayItem, "id" | "title" | "external" | "time" | "look"> & { collection: string };
  done: boolean;
  box: boolean;
  when: string;
  tick: () => void;
}) {
  const t = useStore((s) => s.t);
  const title = item.title || t("page.untitled");
  return (
    <li className={`day-line${doneClass(done, item.look)}`}>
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
        title={item.external ? `${title} · ${item.collection}` : title}
        // Of an event that repeats in one record, on the day it is of here.
        onClick={() =>
          item.external
            ? void openOutside(item.id)
            : open(`note:${item.id}${item.time ? `@${item.time}` : ""}`)
        }
      >
        {title}
      </button>
      {item.external && (
        <span className="day-of-calendar">
          <OutsideOf item={item} />
        </span>
      )}
      {when && <span className="day-when">{when}</span>}
    </li>
  );
}
