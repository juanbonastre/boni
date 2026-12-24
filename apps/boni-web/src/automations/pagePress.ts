/**
 * A page's button that starts an automation (docs/automatizaciones.md AU-111, AU-131): the server starts the run and
 * answers at once; the app follows it with the button waiting (only that one: the page goes on being used), then asks
 * for what it showed in the page's blocks, and says what it did, or why not, where the owner is. A button of a flow of
 * before is a turn of the conversation, as it was (`pressButton`). What a page starts by itself (AU-116) goes the same way
 * once `pageEvents.ts` lets it through, and says less: nobody pressed anything.
 */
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
import { actsOn } from "../core/pageLinks.ts";
import { host } from "../host.ts";
import {
  agentApi,
  editingDoc,
  errorText,
  isNote,
  openBlockPanel,
  openPageOpening,
  pageChanged,
  pageSaved,
  pageStored,
  pressButton,
  pressedOther,
  setPageBlocks,
  showAutomation,
  toast,
  useStore,
} from "../store.ts";
import { automationsClient, type RunView } from "./client.ts";
import { draftFromPage } from "./edit.ts";
import { lostNames } from "./lost.ts";
import { type Ask, eventQueue } from "./pageEvents.ts";
import { notStartedWords } from "./pageWords.ts";
import { bad, didWords, ended, failureWords, howWords } from "./runWords.ts";
import { localeOf, namer, said } from "./words.ts";

const client = automationsClient(agentApi);
const { getState: get, setState: set } = useStore;
const langOf = () => (get().settings.language === "en" ? "en" : "es");
type Button = Extract<PageBlock, { type: "action" }>;

/** What connects his pages and the automations, asked again; what was known stays when the server cannot be reached. */
export async function loadPageLinks() {
  try {
    set({ pageLinks: await agentApi.pageLinks() });
  } catch {
    // Offline, or not his own device: the page's buttons say so when pressed.
  }
  return get().pageLinks;
}

/** Whether `id` is an automation and not a flow of before: one the server says nothing of is one it can refuse. */
async function isAutomation(id: string): Promise<boolean> {
  const known = (links = get().pageLinks) => links?.startable.some((a) => a.id === id) === true;
  if (known()) return true;
  const links = await loadPageLinks();
  if (!links || known(links)) return !!links;
  const flows = await agentApi.flows().catch(() => null);
  return !!flows && !flows.some((f) => f.id === id);
}

/** A button of a page that runs something, pressed. */
export async function pressPageButton(page: string, b: Button): Promise<void> {
  const key = `${page}:${b.id}`;
  if (get().starting[key]) return;
  const open = get().page;
  const as = open?.id === page ? pressedAs(b, controlsOf(open.spec.blocks)) : undefined;
  if (b.does !== "flow" || !b.flow) return pressButton(page, b.id, b.label, as);
  const { flow } = b;
  set((s) => ({ starting: { ...s.starting, [key]: true } }));
  let before = false;
  try {
    before = !(await isAutomation(flow));
    if (!before) await start(page, b, as);
  } finally {
    set((s) => {
      const { [key]: _done, ...starting } = s.starting;
      return { starting };
    });
  }
  if (before) await pressButton(page, b.id, b.label, as);
}

async function start(page: string, b: Button, as?: string) {
  try {
    await pageSaved(page);
    const made = await agentApi.startAutomation(page, b.id, as);
    if (!made) return;
    const view = await seen(page, made.id, made.run);
    if (view) say(b.label, page, made.id, view);
  } catch (e) {
    if (e instanceof ApiError && e.code === "page-changed") return pressedOther(page);
    notStarted(e, b.flow as string);
    // One of before still runs (started elsewhere, or lost sight of): the button waits for that one, and what it shows
    // is painted.
    const at = runningOf(e);
    if (at) await seen(page, at.automation, at.run).catch(() => {});
  }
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
  if (Object.values(view?.steps ?? {}).some((s) => s.pageSet?.set && s.pageSet.page === page))
    await pageChanged(page);
  set((s) => ({ shownTick: s.shownTick + 1, refreshTick: s.refreshTick + 1 }));
  return view;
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
  const { onOpen } = page.spec;
  if (!onOpen || isNote(page.id)) return () => {};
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
        const made = await agentApi.startByPage(a.page, a.block);
        const view = made && (await seen(a.page, made.id, made.run));
        if (view) say(a.label, a.page, made.id, view, true);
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
async function followed(automation: string, run: string): Promise<RunView | null> {
  let wait = 250;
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
    name || t("auto.new.name"),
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
