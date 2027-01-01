/**
 * «Hoy»: its day, its tasks ticked and what was left undone.
 */

import {
  type DataRow,
  type LeftTask,
  parseToday,
  saidToday,
  type Today,
  type TodayItem,
} from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { deviceZone, today } from "../core/clock.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { readJson } from "../core/storage.ts";
import { type RowWrite, rowWrite, stillKept, type UnsentWrite } from "../core/unsent.ts";
import { agent, configured, pageRole, rowsChanged, unreached, whyNot } from "./connection.ts";
import { keptAt, keptN, noRoom, UNSENT_FILE } from "./kept.ts";
import { keep } from "./lists.ts";
import { memoriesKey } from "./memories.ts";
import { fromDevice, sendWrite } from "./sending.ts";
import { errorText, FILES, get, hostRef, set, setUnsent, store, unsent } from "./state.ts";
import { placeNow, toast, toastUndo } from "./toasts.ts";
import { putRow } from "./views.ts";

/**
 * «Hoy», Inicio's and the computer's: what the calendars hold today in this device's timezone; offline it keeps what it
 * had of the day. Why it could not be read, or null.
 */
export async function loadToday(): Promise<NotLoaded | null> {
  if (!configured(get().settings)) return null;
  const day = today();
  const of = memoriesKey(get());
  const asked = ++todayAsked;
  // Asked before midnight and answered after: that list is yesterday's, and another is on its way. So is one asked
  // for before a task was taken out of it or ticked, or by an account that is not in any more.
  const late = () => day !== today() || asked < todayFrom || of !== memoriesKey(get());
  try {
    const got = await agent.today(deviceZone());
    if (late()) return null;
    const at = Date.now();
    if (pageRole === "widget" && got)
      await keep(FILES.today, {
        ...{ of, day, at, zone: deviceZone() },
        today: saidToday(got),
      } satisfies KeptToday);
    await showDay(day, at, got, late);
    set({ todayMissed: null, todayKept: false });
    return null;
  } catch (e) {
    // Offline or a server that failed: the last list stays.
    const failed = failedOf(e);
    if (!late()) set({ todayMissed: failed });
    return failed;
  }
}
/** The day's list on the screen, with what was ticked here and waits for the server as it was left. */
async function showDay(day: string, at: number, got: Today | null, late: () => boolean) {
  const waits = await ticksKept();
  if (late()) return;
  const now = got && withTicks(got, waits);
  set({
    today: now?.items ?? null,
    todayTotal: now?.total ?? 0,
    todayDay: day,
    todayAt: at,
    todayLeft: now?.left ?? [],
    todayLeftTotal: now?.leftTotal ?? 0,
    todayMissing: now?.missing ?? null,
  });
}
/** An event of an external calendar, opened where it lives: Boni Calendar (task 386). */
export async function openOutside(event: string) {
  const got = await (hostRef.openCalendar?.(event).catch(() => "error" as const) ?? "none");
  if (got !== "opened") toast(get().t(got === "none" ? "outside.noCalendar" : "outside.failed"));
}
/** The last list the server said, on the device for a widget to open on it (task 325): whose, of which day and when. */
interface KeptToday {
  of: string;
  day: string;
  at: number;
  /** The timezone its hours are of. */
  zone: string;
  today: unknown;
}
/** A widget of the day opens on the list it kept, if it is of this day, zone and account. It says its hour until another comes. */
export async function openToday() {
  const kept = await readJson<Partial<KeptToday>>(store, FILES.today);
  const day = today();
  if (kept?.of !== memoriesKey(get()) || kept.day !== day || kept.zone !== deviceZone()) return;
  if (typeof kept.at !== "number") return;
  const asked = todayAsked;
  set({ todayKept: true });
  await showDay(day, kept.at, parseToday(kept.today), () => asked !== todayAsked);
}

/**
 * What was written here and has not reached the server. A widget's page sends nothing of what it keeps: the main window
 * does, and takes it out of the device's list, which is read again for it.
 */
async function ticksKept(): Promise<readonly UnsentWrite[]> {
  if (pageRole !== "widget" || !hostRef.desktop) return unsent;
  const n = keptN;
  const kept = fromDevice(await store.read(UNSENT_FILE).catch(() => null));
  if (n === keptN) setUnsent(stillKept(unsent, kept, keptAt));
  return [...kept, ...unsent];
}
/** `got` with the boxes as they were left here: one not ticked any more before today is out of its list. */
function withTicks(got: Today, waits: readonly UnsentWrite[]): Today {
  const box = (id: string, field: string | null) => {
    let last: RowWrite | null = null;
    for (const w of waits)
      if (field && w.kind === "row" && w.id === id && !w.gone && field in w.values)
        if (!last || w.at >= last.at) last = w;
    return field && last ? last.values[field] === true : null;
  };
  const left = got.left.filter((x) => x.time !== null || !box(x.id, x.doneField));
  return {
    ...got,
    items: got.items.map((x) =>
      x.time === null ? { ...x, done: box(x.id, x.doneField) ?? x.done } : x,
    ),
    left,
    leftTotal: got.leftTotal - (got.left.length - left.length),
  };
}

/** The times «Hoy» was asked for, and the first of them whose answer still says how it is. */
let todayAsked = 0;
let todayFrom = 0;

/**
 * A task of «Hoy» ticked or unticked: at once on the screen, then on the server («Deshacer» in the notice). Not reached,
 * it stays as it was left and goes later, once, as what is written in a cell does (task 325); refused, it goes back.
 */
export async function tickToday(item: TodayItem, undo = false) {
  const { doneField: field, id, type } = item;
  if (!field) return;
  const of = memoriesKey(get());
  const t = get().t;
  const title = item.title || t("page.untitled");
  const done = !item.done;
  const flip = (on: boolean) =>
    set((s) => ({
      today:
        s.today?.map((x) => (x.id === id && x.time === item.time ? { ...x, done: on } : x)) ?? null,
    }));
  const back = {
    label: t("toast.undo"),
    run: () => void tickToday({ ...item, done }, true),
  };
  flip(done);
  // Of a series kept in one record, that day's alone: the calendar takes it out of the rest, with the server there.
  if (item.time && item.day && done) {
    const one = { id, day: item.day, time: item.time };
    if (!(await dealWith(one, type, title, "done"))) flip(false);
    return;
  }
  try {
    const saved = (await tick(id, field, done)) as DataRow | null | undefined;
    if (of !== memoriesKey(get())) return;
    if (saved && get().rows[type]) putRow(type, saved);
    todayFrom = todayAsked + 1;
    rowsChanged(type);
    if (!undo) toast(t(done ? "today.done" : "today.undone", { title }), back);
    void loadToday();
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    // One that did not fit on the device has said so.
    if (unreached(e))
      return noRoom
        ? undefined
        : toast(t(done ? "today.kept" : "today.keptUndone", { title }), back);
    flip(item.done);
    toast(whyNot(e, "row"));
  }
}
/** A task's box, over the other value or none: kept on the device until the server has it (`sendWrite`). */
async function tick(id: string, field: string, done: boolean): Promise<unknown> {
  await ticksKept();
  const was = { [field]: done ? [false, null] : [true] };
  return await sendWrite(rowWrite(id, { [field]: done }, undefined, Date.now(), was));
}

/** What tells one left undone from another: a series kept in one record has its times apart. */
export const leftKey = (x: Pick<LeftTask, "id" | "time">) => `${x.id} ${x.time ?? ""}`;
/**
 * One left undone, ticked or put on today (task 323): out of its list once the server has it, with «Deshacer». Refused
 * or not reached it stays, and it says why; one that changed elsewhere is read again. Whether it was done.
 */
export async function changeLeft(x: LeftTask, to: "done" | "today"): Promise<boolean> {
  return await dealWith(x, x.type, x.title || get().t("page.untitled"), to, x);
}
/** One left undone out of the list, on the screen. */
function outOfLeft(x: Pick<LeftTask, "id" | "time">) {
  const rest = get().todayLeft.filter((y) => leftKey(y) !== leftKey(x));
  const gone = get().todayLeft.length - rest.length;
  set((s) => ({ todayLeft: rest, todayLeftTotal: s.todayLeftTotal - gone }));
}
/** The change itself, of one left undone (`left`) or of today's time of a series kept in one record. */
async function dealWith(
  x: Pick<LeftTask, "id" | "day" | "time">,
  type: string,
  title: string,
  to: "done" | "today",
  left?: LeftTask,
): Promise<boolean> {
  const of = memoriesKey(get());
  const place = placeNow();
  const t = get().t;
  try {
    const undo = await agent.changeLeft(x, to, deviceZone());
    if (of !== memoriesKey(get())) return false;
    todayFrom = todayAsked + 1;
    if (left) outOfLeft(left);
    rowsChanged(type);
    toastUndo(
      t(to === "done" ? "today.done" : "today.moved", { title }),
      () => undoLeft(of, undo, type, place),
      place,
    );
    void loadToday();
    return true;
  } catch (e) {
    if (of !== memoriesKey(get())) return false;
    // Not reached: ticked as any row's box is, which waits here. The one of a series in one record cannot.
    if (left && to === "done" && left.doneField && left.time === null && unreached(e))
      return await tickLeft(left, left.doneField, title);
    const changed = e instanceof ApiError && e.status === 409;
    toast(changed ? t("memory.changed") : whyNot(e, "row"));
    if (changed) void loadToday();
    return false;
  }
}
/** One left undone ticked with no connection: out of its list, and back in it with «Deshacer». */
async function tickLeft(x: LeftTask, field: string, title: string): Promise<boolean> {
  const of = memoriesKey(get());
  const t = get().t;
  let waits = false;
  try {
    await tick(x.id, field, true);
  } catch (e) {
    if (of !== memoriesKey(get())) return false;
    waits = unreached(e);
    if (!waits) {
      toast(whyNot(e, "row"));
      return false;
    }
  }
  if (of !== memoriesKey(get())) return false;
  todayFrom = todayAsked + 1;
  const at = get().todayLeft.findIndex((y) => leftKey(y) === leftKey(x));
  outOfLeft(x);
  if (waits && noRoom) return true;
  toastUndo(t(waits ? "today.kept" : "today.done", { title }), async () => {
    if (of !== memoriesKey(get())) return;
    await tick(x.id, field, false).catch((e) => unreached(e) || toast(whyNot(e, "row")));
    if (of !== memoriesKey(get())) return;
    todayFrom = todayAsked + 1;
    const list = get().todayLeft;
    if (at >= 0 && !list.some((y) => leftKey(y) === leftKey(x)))
      set((s) => ({
        todayLeft: [...list.slice(0, at), x, ...list.slice(at)],
        todayLeftTotal: s.todayLeftTotal + 1,
      }));
    void loadToday();
  });
  return true;
}
/** Back undone on the day it was; not reached, its «Deshacer» is still there. */
async function undoLeft(of: string, seqs: number[], type: string, place: string) {
  // The notice outlives a change of account: another's store has another change under that number.
  if (of !== memoriesKey(get())) return;
  const t = get().t;
  try {
    await agent.undoHand(seqs);
  } catch (e) {
    if (of !== memoriesKey(get())) return;
    if (e instanceof ApiError && e.status < 500)
      toast(e.status === 409 ? t("log.cannotUndo") : errorText(t, e));
    else toastUndo(errorText(t, e), () => undoLeft(of, seqs, type, place), place);
    return;
  }
  if (of !== memoriesKey(get())) return;
  todayFrom = todayAsked + 1;
  rowsChanged(type);
  await loadToday();
}
