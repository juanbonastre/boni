/**
 * «Sin hacer de días anteriores» (task 323): under «Hoy», on the computer and on the phone's Inicio, the tasks whose day
 * passed with their box unticked, each to tick, to put on today or to open.
 */
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { LeftTask } from "../core/agent.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { dayText } from "../core/recordLine.ts";
import { changeLeft, leftKey, openRowById, openRowHere, useStore } from "../store.ts";
import { Tick } from "./MobileParts.tsx";

/** How many are shown until he asks for the rest: today is what this page is for. */
const FEW = 5;
const NONE: LeftTask[] = [];

/** The list as it is shown, and what one press on a row does. */
function useLeft(day: string, list: RefObject<HTMLUListElement | null>) {
  const items = useStore((s) => (s.todayDay === day ? s.todayLeft : NONE));
  const total = useStore((s) => s.todayLeftTotal);
  const [all, setAll] = useState(false);
  /** On their way to the server, and to what: shown so at once, and pressed again they would be asked twice. */
  const [going, setGoing] = useState<ReadonlyMap<string, "done" | "today">>(new Map());
  /** The row whose control was pressed, and which: it goes, and the focus goes on in the one that takes its place. */
  const left = useRef<{ key: string; at: number; control: string } | null>(null);
  const shown = all ? items : items.slice(0, FEW);
  useLayoutEffect(() => {
    const was = left.current;
    // A reading asked before the press may come in between, with the row still there.
    if (!was || items.some((x) => leftKey(x) === was.key)) return;
    left.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    const rows = list.current?.children;
    const row = rows?.[Math.min(was.at, rows.length - 1)];
    const next = row?.querySelector<HTMLElement>(was.control) ?? row?.querySelector("button");
    // The last one gone: the day's own list, or its page.
    (next ?? document.querySelector<HTMLElement>(".today-page"))?.focus();
  }, [items]);
  const press = async (x: LeftTask, to: "done" | "today") => {
    const key = leftKey(x);
    if (going.has(key)) return;
    setGoing((s) => new Map(s).set(key, to));
    left.current = {
      key,
      at: shown.indexOf(x),
      control: to === "done" ? "[data-left=done]" : "[data-left=today]",
    };
    if (!(await changeLeft(x, to))) left.current = null;
    setGoing((s) => new Map([...s].filter(([k]) => k !== key)));
  };
  return { items, shown, total, all, setAll, going, press };
}

/** «Ver 10 más», and with all of them there how many the server left out. */
function More({
  left,
  button,
  hint,
}: {
  left: ReturnType<typeof useLeft>;
  button: string;
  hint: string;
}) {
  const t = useStore((s) => s.t);
  const { items, total, all, setAll } = left;
  return (
    <>
      {all && total > items.length && (
        <p className={hint}>{t("db.left", { n: items.length, all: total })}</p>
      )}
      {items.length > FEW && (
        <button type="button" className={button} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? t("today.less") : t("today.more", { n: total - FEW })}
        </button>
      )}
    </>
  );
}

/** On the computer, a line each as «Hoy»'s: its day where the hour is, and «Pasar a hoy» at its end. */
export function LeftUndone({ day }: { day: string }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const list = useRef<HTMLUListElement>(null);
  const left = useLeft(day, list);
  if (!left.items.length) return null;
  return (
    <section className="today-left">
      <h2>{t("today.left")}</h2>
      <ul ref={list} className="today-list" aria-label={t("today.left")}>
        {left.shown.map((x) => {
          const title = x.title || t("page.untitled");
          const going = left.going.get(leftKey(x));
          return (
            <li
              key={leftKey(x)}
              className="today-item"
              aria-busy={!!going}
              {...pointAttrs({ kind: "row", id: x.id }, chipTitle(x.collection, x.title))}
            >
              <span className="today-time">{dayText(x.day, lang, day)}</span>
              <span className="today-box">
                <input
                  type="checkbox"
                  className="blk-check"
                  data-left="done"
                  checked={going === "done"}
                  aria-label={`${t("list.done")}: ${title}`}
                  onChange={() => void left.press(x, "done")}
                />
              </span>
              <button
                type="button"
                className="today-main"
                data-boni-action="screen.open"
                onClick={() => void openRowHere(x.type, x.id, undefined, x.time)}
              >
                <span className="today-title">{title}</span>
                <span className="today-of">
                  {[x.start, x.collection].filter(Boolean).join(" · ")}
                </span>
              </button>
              {x.moves && (
                <button
                  type="button"
                  className="btn small"
                  data-left="today"
                  aria-label={`${t("today.move")}: ${title}`}
                  onClick={() => void left.press(x, "today")}
                >
                  {t("today.move")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <More left={left} button="link-btn" hint="today-none" />
    </section>
  );
}

/** On the phone's Inicio, a row each as «Hoy»'s, its day under its name. */
export function MobileLeft({ day }: { day: string }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const list = useRef<HTMLUListElement>(null);
  const left = useLeft(day, list);
  if (!left.items.length) return null;
  return (
    <section className="m-left">
      <h2 className="m-label">{t("today.left")}</h2>
      <ul ref={list} className="m-group">
        {left.shown.map((x) => {
          const title = x.title || t("page.untitled");
          const going = left.going.get(leftKey(x));
          const when = [dayText(x.day, lang, day), x.start].filter(Boolean).join(", ");
          return (
            <li key={leftKey(x)} className="m-item" aria-busy={!!going}>
              <Tick
                on={going === "done"}
                label={`${t("list.done")}: ${title}`}
                toggle={() => void left.press(x, "done")}
              />
              <button
                type="button"
                className="m-item-main"
                onClick={() => void openRowById(x.id, x.type, x.time)}
              >
                <span className="m-item-title">{title}</span>
                <span className="m-item-sub">{[when, x.collection].join(" · ")}</span>
              </button>
              {x.moves && (
                <button
                  type="button"
                  className="m-left-move"
                  data-left="today"
                  aria-label={`${t("today.move")}: ${title}`}
                  onClick={() => void left.press(x, "today")}
                >
                  {t("today.move")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <More left={left} button="m-off-home" hint="m-hint" />
    </section>
  );
}
