/**
 * A page's button that starts an automation (docs/automatizaciones.md AU-111, AU-131): the server starts the run and
 * answers at once; the app follows it with the button waiting (only that one: the page goes on being used), then asks
 * for what it showed in the page's blocks, and says what it did, or why not, where the owner is. A button of an action is
 * a turn of the conversation (`pressButton`). What a page starts by itself (AU-116) goes the same way once `pageEvents.ts` lets it through, and says less: nobody pressed anything.
 */
import { type Cell, openedBy } from "@boni/automations";
import {
  type ButtonArgs,
  type ControlBlock,
  controlsOf,
  heldValue,
  type PageBlock,
  pressedAs,
  refTo,
} from "@boni/views";
import type { Page } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { impossibleYear } from "../core/chartProblems.ts";
import { actsOn, rowStarts, type Startable } from "../core/pageLinks.ts";
import { host, phoneLayout } from "../host.ts";
import {
  agentApi,
  editingDoc,
  errorText,
  inPages,
  isNote,
  isWriting,
  oncePageRead,
  openBlockPanel,
  openPage,
  openPageOpening,
  pageChanged,
  pageSaved,
  pageStored,
  pressButton,
  pressedOther,
  rowStored,
  setPageBlocks,
  showAutomation,
  toast,
  useStore,
  whenAnswered,
  whereNow,
} from "../store.ts";
import { automationsClient, type RunView } from "./client.ts";
import { draftFromPage, draftFromRow } from "./edit.ts";
import { lostNames } from "./lost.ts";
import { type Ask, eventQueue } from "./pageEvents.ts";
import { notStartedWords } from "./pageWords.ts";
import { refusedWords } from "./publishing.ts";
import { bad, didWords, ended, failureWords, howWords } from "./runWords.ts";
import { localeOf, namer, said } from "./words.ts";

const client = automationsClient(agentApi);
const { getState: get, setState: set } = useStore;
const langOf = () => (get().settings.language === "en" ? "en" : "es");
type Button = Extract<PageBlock, { type: "action" }>;

/** What connects his pages and the automations, asked again; what was known stays when the server cannot be reached. */
export async function loadPageLinks() {
  await askPageLinks();
  return get().pageLinks;
}

/** The same, telling a server that has none of it (`links` null) from one that did not answer (null). */
export async function askPageLinks() {
  try {
    const links = await agentApi.pageLinks();
    set({ pageLinks: links });
    return { links };
  } catch {
    // Offline, or not his own device: the page's buttons say so when pressed.
    return null;
  }
}

/** A button of a page that runs something, pressed. */
export async function pressPageButton(page: string, b: Button): Promise<void> {
  const key = `${page}:${b.id}`;
  if (get().starting[key]) return;
  const open = get().page;
  const as = open?.id === page ? pressedAs(b, controlsOf(open.spec.blocks)) : undefined;
  if (b.does !== "flow" || !b.flow) return pressButton(page, b.id, b.label, as);
  set((s) => ({ starting: { ...s.starting, [key]: true } }));
  try {
    await start(page, b, as);
  } finally {
    set((s) => {
      const { [key]: _done, ...starting } = s.starting;
      return { starting };
    });
  }
}

async function start(page: string, b: Button, as?: string) {
  try {
    await pageSaved(page);
    const from = whereNow();
    const made = await agentApi.startAutomation(page, b.id, as);
    if (!made) return;
    const view = await seen(page, made.id, made.run);
    if (view && !opens(view, from, page)) say(b.label, page, made.id, view);
  } catch (e) {
    if (e instanceof ApiError && e.code === "page-changed") return pressedOther(page);
    notStarted(e, b.flow as string);
    // One of before still runs (started elsewhere, or lost sight of): the button waits for that one, and what it shows
    // is painted.
    const at = runningOf(e);
    if (at) await seen(page, at.automation, at.run).catch(() => {});
  }
}

/** A run he started that opens a page and waits first, for his answer, for its hour or for another automation. */
interface ToOpen {
  automation: string;
  /** Where he was, and the page it came from. */
  from: string;
  by: string;
  /** When this app began to wait for it. */
  since: number;
  /** Looked at again at its hour. */
  timer?: ReturnType<typeof setTimeout>;
  /** Followed already. */
  on?: true;
  /** Answered again. */
  more?: true;
}
const toOpen = new Map<string, ToOpen>();
/** How long a run just answered is waited for before it is let go: its turn may be behind another's, with a model. */
const TURN_MS = 10 * 60_000;
/** The longest a timer takes (24 days); a wait may be of 30. */
const TIMER_MS = 2 ** 31 - 1;
/** How long after the hour of the one it called a run says it waits (the server's), and how often it is looked at then. */
const CALLER_MS = 60_000;
const LOOK_MS = 5_000;
/** Whether a waiting run has a question of its own left: those go on when he answers, not at an hour. */
const left = (v: RunView) => v.asks.some((a) => a.questions.some((q) => !q.answered));
/**
 * He answered a question of `run`, in the Bandeja or in «Ejecuciones»: one that opens a page at its end (AU-134) is
 * followed again, and opens it, or offers it where he is now (task 258). So is the one that called it, however deep: its
 * run's name begins the called one's (AU-112). Any other run is not followed.
 */
export async function runAnswered(run: string): Promise<void> {
  for (const [key, w] of [...toOpen])
    if (run === key || run.startsWith(`${key}.`)) {
      w.more = true;
      await goesOn(key, w);
    }
}
/** A run that waited goes on: followed until it ends, or waits again for something that takes its time. */
async function goesOn(run: string, w: ToOpen): Promise<void> {
  if (w.on || toOpen.get(run) !== w) return;
  w.on = true;
  clearTimeout(w.timer);
  try {
    // It goes on after its last answer, when its turn comes: until then it says it waits, with nothing left to answer.
    let answered = false;
    const until = Date.now() + TURN_MS;
    let view: RunView | null;
    for (let wait = 250; ; wait = Math.min(wait * 1.5, 5_000)) {
      if (w.more) answered = true;
      delete w.more;
      view = await followed(w.automation, run, wait);
      if (view?.run.state !== "waiting" || Date.now() > until) break;
      if (w.more) continue;
      // It waits for his answer, or for an hour still to come.
      if (left(view) || (!answered && (view.run.until ?? 0) > Date.now())) break;
    }
    // Still waiting for another, it is looked at again soon: the page is not asked for all it shows each time.
    if (view && (answered || view.run.state !== "waiting")) await showDone(w.by, view);
    toOpen.delete(run);
    // After a long wait he is at something else, though nothing on the screen moved: offered, never put before him.
    const long = !answered && Date.now() - w.since > TURN_MS;
    if (view) opens(view, long ? "" : w.from, w.by, w.since);
    // Another of its questions, answered as this one was looked at.
    if (w.more) await runAnswered(run);
  } catch {
    toOpen.delete(run);
    // Lost sight of: «Ejecuciones» has it, with a link to the page.
  }
}
whenAnswered((run) => void runAnswered(run));

/** The page an automation opened last: starting nothing as it opens (D-79), until he comes to it by himself. */
let openedByRun: string | null = null;
/**
 * «Abrir página» of a run he started (AU-134): its last one, in front of him if he is still where he started it and is
 * not writing; anywhere else, offered. One that failed after it opens nothing. False when it has none. The server says
 * which, with those of the runs it called (task 263); one from before says only its steps.
 */
function opens(view: RunView, from: string, by: string, since = Date.now()): boolean {
  if (
    view.run.state === "waiting" &&
    (view.mayOpen || view.automation?.steps.some((s) => openedBy(s)))
  ) {
    const w: ToOpen = { automation: view.run.automation, from, by, since };
    toOpen.set(view.run.id, w);
    // Its hour: the server goes on with it within the minute after (AU-119). One that waits for another says an hour a
    // minute after that one's, and goes on as soon as it ends: looked at from then on, every few seconds.
    if (!left(view)) {
      const at = view.run.until ?? 0;
      const ms =
        view.run.line?.waits === "automation"
          ? Math.max(at - CALLER_MS - Date.now(), LOOK_MS)
          : Math.max(at - Date.now(), 0) + 1_000;
      w.timer = setTimeout(() => void goesOn(view.run.id, w), Math.min(ms, TIMER_MS));
    }
  }
  const done = Object.values(view.steps).flatMap((s) =>
    s.pageOpen?.open ? [s.pageOpen.page] : [],
  );
  const page = view.opens ?? done.at(-1);
  if (!page || view.run.state !== "done") return false;
  const { t, pages } = get();
  const go = () => {
    // The page it was started from, and stays on, opens nothing.
    if (editingDoc()?.id === page && get().view.kind === "page") return;
    openedByRun = page;
    // One that did not load, and was left, does start what it starts when he comes to it by himself.
    let there = false;
    const off = useStore.subscribe(({ view }) => {
      const here = view.kind === "page" && view.id === page;
      if (here) there = true;
      else if (there) {
        off();
        if (openedByRun === page) openedByRun = null;
      }
    });
    void (phoneLayout() ? inPages(() => openPage(page)) : openPage(page));
  };
  if (whereNow() === from && document.visibilityState === "visible" && !isWriting()) go();
  else
    toast(
      t("auto.page.ready", {
        page: pages?.find((p) => p.id === page)?.title || t("page.untitled"),
      }),
      {
        label: t("button.flow.open"),
        run: go,
      },
    );
  return true;
}

/** Why it did not start, said where he is. */
function notStarted(e: unknown, flow: string) {
  const { t } = get();
  if (!(e instanceof ApiError)) return toast(errorText(t, e));
  if (e.code === "personal-device-only") return toast(t("mail.error.personal-device-only"));
  const problems = (e.body as { problems?: unknown[] } | null)?.problems;
  // Published, and what it names is gone since (its block): what is wrong, and «Ver» opens it to put it right.
  if (e.code === "invalid" && problems?.length)
    return toast(
      said(t, "problem", problems[0] as never, localeOf(langOf()), lostNames(get().dataTypes)),
      { label: t("button.start.see"), run: () => showAutomation(flow) },
    );
  toast(notStartedWords(t, e.code, e.body) ?? errorText(t, e));
}

/** The run that goes already, when that is why another did not start. */
function runningOf(e: unknown): { automation: string; run: string } | null {
  if (!(e instanceof ApiError) || e.code !== "running") return null;
  const { automation, run } = (e.body ?? {}) as { automation?: string; run?: string };
  return automation && run ? { automation, run } : null;
}

/**
 * The run followed to its end; then what it saved and what it showed, the page's numbers and results, is asked again,
 * and the page itself when the run put a value in one of its controls.
 */
async function seen(page: string, automation: string, run: string) {
  const view = await followed(automation, run);
  await showDone(page, view);
  return view;
}
async function showDone(page: string, view: RunView | null) {
  if (Object.values(view?.steps ?? {}).some((s) => s.pageSet?.set && s.pageSet.page === page))
    await pageChanged(page);
  set((s) => ({ shownTick: s.shownTick + 1, refreshTick: s.refreshTick + 1 }));
}

// ---------------------------------------------------------------- what a page starts by itself

const events = eventQueue(startEvent);

/** His hand put `value` in a control of an open page (never an undo, a link, Boni or an automation). */
export function controlChanged(page: Page, c: ControlBlock, value: string | number | null): void {
  if (!c.onChange || isNote(page.id)) return;
  events.changed(
    {
      page: page.id,
      block: c.id,
      label: c.name,
      flow: c.onChange.flow,
      passes: JSON.stringify(c.onChange.inputs ?? {}),
    },
    heldValue(c) ?? "",
    value ?? "",
    // A year still being written («0002-05») is a value of its kind, and none he means.
    (c.kind === "month" || c.kind === "period") &&
      typeof value === "string" &&
      impossibleYear(value),
  );
}

/** A page opened in front of him; its answer takes the start back, when he leaves before it. */
export function pageOpened(page: Page): () => void {
  const byRun = openedByRun === page.id;
  openedByRun = null;
  if (byRun || isNote(page.id)) return () => {};
  if (page.spec.onOpen) return startOpening(page);
  // As this device kept it, it starts nothing; the server's copy, once read, may say otherwise (task 263), unless he set
  // it here himself meanwhile.
  let back = () => {};
  const off = oncePageRead(page.id, (read) => {
    if (!get().page?.spec.onOpen) back = startOpening(read);
  });
  return () => {
    off();
    back();
  };
}
function startOpening(page: Page): () => void {
  const { onOpen } = page.spec;
  if (!onOpen) return () => {};
  const ask = {
    page: page.id,
    block: null,
    label: page.title,
    flow: onOpen.flow,
    passes: JSON.stringify(onOpen.inputs ?? {}),
  };
  let back: (() => void) | null = null;
  // One opened in a window he is not looking at waits for him.
  const look = () => {
    if (back || document.visibilityState !== "visible") return;
    back = events.opened(ask);
  };
  look();
  document.addEventListener("visibilitychange", look);
  return () => {
    document.removeEventListener("visibilitychange", look);
    back?.();
  };
}

/** The most runs of others it waits for before it lets go: each is followed to its end. */
const TURNS = 3;
/** What `events` lets through, started: the control waits while it runs, as a button does. */
async function startEvent(a: Ask): Promise<void> {
  const key = `${a.page}:${a.block ?? ""}`;
  set((s) => ({ starting: { ...s.starting, [key]: true } }));
  try {
    if (!get().pageLinks) await loadPageLinks();
    // What the server would read is the page as it was.
    if (!(await pageStored(a.page))) {
      // His change did not reach it, and it starts nothing once it does: said, or he would wait for a result.
      if (a.block !== null) toast(get().t("page.start.not-saved", { name: a.label }));
      return;
    }
    for (let turn = 1; ; turn++) {
      try {
        const from = whereNow();
        const made = await agentApi.startByPage(a.page, a.block);
        const view = made && (await seen(a.page, made.id, made.run));
        if (view && !opens(view, from, a.page)) say(a.label, a.page, made.id, view, true);
        return;
      } catch (e) {
        const at = runningOf(e);
        if (!at || turn === TURNS) throw e;
        await seen(a.page, at.automation, at.run);
      }
    }
  } catch (e) {
    const code = e instanceof ApiError ? e.code : "";
    // Off is his own doing; and nothing is said for opening a page on another's device or with no connection.
    if (code === "off") return;
    if (a.block === null && (!code || code === "not-personal" || code === "personal-device-only"))
      return;
    // His word is given where it is set: there it goes, while that page is the open one.
    if (code === "needs-word")
      return toast(get().t("button.start.needs-word"), {
        label: get().t("button.start.see"),
        run: () => {
          if (editingDoc()?.id !== a.page) return;
          if (a.block === null) openPageOpening();
          else openBlockPanel(a.block);
        },
      });
    notStarted(e, a.flow);
  } finally {
    set((s) => {
      const { [key]: _done, ...starting } = s.starting;
      return { starting };
    });
  }
}

/** The run once it has ended or waits for an answer; null when nothing is left of it. */
async function followed(automation: string, run: string, first = 250): Promise<RunView | null> {
  let wait = first;
  for (let lost = 0; ; ) {
    await moment(run, wait);
    wait = Math.min(wait * 1.5, 2_500);
    try {
      const v = await client.runView(automation, run);
      if (ended(v.run)) return v;
      lost = 0;
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      // A connection that comes and goes does not lose the run, which goes on in the server.
      if (++lost > 5) throw e;
    }
  }
}

/** `ms`, or less: until the computer's app hears of that run. */
const moment = (run: string, ms: number) =>
  new Promise<void>((done) => {
    const over = () => {
      clearTimeout(timer);
      off();
      done();
    };
    const timer = setTimeout(over, ms);
    const off = host.onEvent((e) => {
      if (e.type === "run" && e.run === run && e.state !== "running") over();
    });
  });

/**
 * What it did, in one line with «Ver»; nothing when all it did is seen in the page, nor, for one the page started by
 * itself (`alone`), when it wrote and answered nothing.
 */
function say(label: string, page: string, automation: string, view: RunView, alone = false) {
  const { t, dataTypes, pageLinks } = get();
  const lang = langOf();
  const r = view.run;
  const see = {
    label: t("button.start.see"),
    run: () => showAutomation(automation, { run: r.id }),
  };
  const step = (id: string) => view.automation?.steps.find((s) => s.id === id)?.name;
  if (r.state !== "done") {
    const why = bad(r) ? failureWords(t, lang, r) : null;
    return toast(`${label}: ${why ?? howWords(t, lang, { ...r, ms: null }, step)}`, see);
  }
  const wrote = (r.line?.writes.length ?? 0) + (r.line?.asked.length ?? 0) > 0;
  if (!wrote && !r.line?.reply && (alone || actsOn(pageLinks, automation, page).length)) return;
  const did =
    r.line?.reply ||
    didWords(t, lang, r, (key) => dataTypes?.find((d) => d.key === key)?.name) ||
    howWords(t, lang, { ...r, ms: null }, step);
  toast(`${label}: ${did}`, see);
}

/**
 * «Nueva automatización» of a button, a control or a page that opens (AU-133): made from this page, open to it, with a
 * field for each of its controls. `put` writes in the page what starts it, with those fields filled, and its editor opens.
 * Until it is published the page says so.
 */
export async function newFromPage(
  page: Page,
  name: string,
  put: (now: Page, flow: string, inputs: ButtonArgs | undefined) => void,
): Promise<void> {
  const { t, dataTypes } = get();
  const collections = Object.fromEntries((dataTypes ?? []).map((d) => [d.key, d.name]));
  const { draft, inputs } = draftFromPage(
    name || t("auto.newName"),
    controlsOf(page.spec.blocks),
    namer(t, collections),
  );
  try {
    const made = await client.create(draft, page.id);
    const now = editingDoc();
    const from = Object.entries(inputs).map(([key, c]) => [key, refTo(c)]);
    if (now?.id === page.id) put(now, made.id, from.length ? Object.fromEntries(from) : undefined);
    // Saved first: the editor asks what starts it.
    await pageSaved(page.id).catch(() => {});
    showAutomation(made.id);
  } catch (e) {
    toast(errorText(t, e));
  }
}

/** A button that starts `flow`: only what every button has, since what it did before is not this one's. */
export const buttonStarting = (
  now: Page,
  b: Button,
  flow: string,
  inputs: ButtonArgs | undefined,
): void =>
  setPageBlocks(
    now.spec.blocks.map((x): PageBlock => {
      if (x.id !== b.id || x.type !== "action") return x;
      const { id, type, at } = x;
      return {
        id,
        type,
        label: b.label,
        ...(at ? { at } : {}),
        does: "flow",
        flow,
        ...(inputs ? { inputs } : {}),
      };
    }),
  );

// ---------------------------------------------------------------- what the menu of a table's row starts (AU-138)

/** An automation started with `row`, and what else it asks for; what it did is said as a button's. */
export async function startWithRow(
  a: Startable,
  row: string,
  fields: Record<string, Cell>,
): Promise<void> {
  const key = `row:${a.id}`;
  if (get().starting[key]) return;
  set((s) => ({ starting: { ...s.starting, [key]: true } }));
  const { t } = get();
  try {
    // What the server would read is the row as it was: what he has just written in it goes first (task 258).
    if (!(await rowStored(row))) return toast(t("row.start.not-saved", { name: a.name }));
    const from = whereNow();
    const r = await client.run(a.id, { trigger: a.trigger, fields });
    if ("refused" in r) {
      const code = String(r.refused);
      toast(
        code === "no-row"
          ? t("row.start.gone")
          : (notStartedWords(t, code, r) ?? refusedWords(t, code)),
      );
      // One of before still runs: what it does is seen as it ends.
      if (code === "running" && r.run) await seen("", a.id, r.run).catch(() => {});
      return;
    }
    const view = await seen("", a.id, r.run.id);
    if (view && !opens(view, from, "")) say(a.name, "", a.id, view);
  } catch (e) {
    notStarted(e, a.id);
  } finally {
    set((s) => {
      const { [key]: _done, ...starting } = s.starting;
      return { starting };
    });
  }
}

/**
 * A button of a view of his own, pressed on `row` (docs/vistas.md §5): the automation its place gives it, which asks for
 * a row of that collection and nothing else. Any other, or one that is not there, is said.
 */
export async function startFromView(id: string, collection: string, row: string): Promise<void> {
  const { t } = get();
  try {
    const links = await agentApi.pageLinks();
    set({ pageLinks: links });
    const its = rowStarts(links, collection).find((s) => s.automation.id === id);
    if (!its || its.automation.inputs.length > 1) {
      // It asks for something else by now; or it is not in the list, and why is said.
      if (!links || links.startable.some((a) => a.id === id)) return toast(t("views.run.gone"));
      const gone = (e: unknown) => {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      };
      const has = await client.versions(id).catch(gone);
      const why = !has ? "no-flow" : has.running === null ? "unpublished" : "not-for-pages";
      return toast(t(`button.start.${why}`));
    }
    await startWithRow(its.automation, row, { [its.field.key]: row });
  } catch (e) {
    notStarted(e, id);
  }
}

/** «Nueva automatización» of a row's menu: open to pages, asking for a row of that collection, which its first step reads. */
export async function newFromRow(collection: { key: string; name: string }): Promise<void> {
  const { t, dataTypes } = get();
  const collections = Object.fromEntries((dataTypes ?? []).map((d) => [d.key, d.name]));
  try {
    const made = await client.create(
      draftFromRow(t("auto.newName"), collection, namer(t, collections)),
    );
    showAutomation(made.id);
  } catch (e) {
    toast(errorText(t, e));
  }
}
