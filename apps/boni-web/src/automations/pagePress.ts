/**
 * A page's button that starts an automation (docs/automatizaciones.md AU-111, AU-131): the server starts the run and
 * answers at once; the app follows it with the button waiting (only that one: the page goes on being used), then asks
 * for what it showed in the page's blocks, and says what it did, or why not, where the owner is. A button of a flow of
 * before is a turn of the conversation, as it was (`pressButton`).
 */
import { controlsOf, type PageBlock, refTo } from "@boni/views";
import type { Page } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { actsOn } from "../core/pageLinks.ts";
import { host } from "../host.ts";
import {
  agentApi,
  editingDoc,
  errorText,
  pageSaved,
  pressButton,
  setPageBlocks,
  showAutomation,
  toast,
  useStore,
} from "../store.ts";
import { automationsClient, type RunView } from "./client.ts";
import { draftFromPage } from "./edit.ts";
import { lostNames } from "./lost.ts";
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
  if (b.does !== "flow" || !b.flow) return pressButton(page, b.id, b.label);
  const { flow } = b;
  set((s) => ({ starting: { ...s.starting, [key]: true } }));
  let before = false;
  try {
    before = !(await isAutomation(flow));
    if (!before) await start(page, b);
  } finally {
    set((s) => {
      const { [key]: _done, ...starting } = s.starting;
      return { starting };
    });
  }
  if (before) await pressButton(page, b.id, b.label);
}

async function start(page: string, b: Button) {
  const { t } = get();
  try {
    await pageSaved(page);
    const made = await agentApi.startAutomation(page, b.id);
    if (!made) return;
    const view = await seen(made.id, made.run);
    if (view) say(b, page, made.id, view);
  } catch (e) {
    if (!(e instanceof ApiError)) return toast(errorText(t, e));
    if (e.code === "personal-device-only") return toast(t("mail.error.personal-device-only"));
    const problems = (e.body as { problems?: unknown[] } | null)?.problems;
    // Published, and what it names is gone since (its block): what is wrong, and «Ver» opens it to put it right.
    if (e.code === "invalid" && problems?.length)
      return toast(
        said(t, "problem", problems[0] as never, localeOf(langOf()), lostNames(get().dataTypes)),
        { label: t("button.start.see"), run: () => showAutomation(b.flow as string) },
      );
    toast(notStartedWords(t, e.code, e.body) ?? errorText(t, e));
    // One of before still runs (started elsewhere, or lost sight of): the button waits for that one, and what it shows
    // is painted.
    const { automation, run } = (e.body ?? {}) as { automation?: string; run?: string };
    if (e.code === "running" && automation && run) await seen(automation, run).catch(() => {});
  }
}

/** The run followed to its end; then what it saved and what it showed, the page's numbers and results, is asked again. */
async function seen(automation: string, run: string) {
  const view = await followed(automation, run);
  set((s) => ({ shownTick: s.shownTick + 1, refreshTick: s.refreshTick + 1 }));
  return view;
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

/** What it did, in one line with «Ver»; nothing when all it did is seen in the page. */
function say(b: Button, page: string, automation: string, view: RunView) {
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
    return toast(`${b.label}: ${why ?? howWords(t, lang, { ...r, ms: null }, step)}`, see);
  }
  const wrote = (r.line?.writes.length ?? 0) + (r.line?.asked.length ?? 0) > 0;
  if (!wrote && !r.line?.reply && actsOn(pageLinks, automation, page).length) return;
  const did =
    r.line?.reply ||
    didWords(t, lang, r, (key) => dataTypes?.find((d) => d.key === key)?.name) ||
    howWords(t, lang, { ...r, ms: null }, step);
  toast(`${b.label}: ${did}`, see);
}

/**
 * «Nueva automatización» of a button (AU-133): made from this page, open to it, with a field for each of its controls;
 * the button names it and fills them, and its editor opens. Until it is published the button says so.
 */
export async function newFromPage(page: Page, b: Button): Promise<void> {
  const { t, dataTypes } = get();
  const collections = Object.fromEntries((dataTypes ?? []).map((d) => [d.key, d.name]));
  const { draft, inputs } = draftFromPage(
    b.label || t("auto.new.name"),
    controlsOf(page.spec.blocks),
    namer(t, collections),
  );
  try {
    const made = await client.create(draft, page.id);
    const now = editingDoc();
    if (now?.id === page.id)
      setPageBlocks(
        now.spec.blocks.map((x): PageBlock => {
          if (x.id !== b.id || x.type !== "action") return x;
          // Only what every button has: what it did before is not this one's.
          const { id, type, at } = x;
          const from = Object.entries(inputs).map(([key, c]) => [key, refTo(c)]);
          return {
            id,
            type,
            label: b.label,
            ...(at ? { at } : {}),
            does: "flow",
            flow: made.id,
            ...(from.length ? { inputs: Object.fromEntries(from) } : {}),
          };
        }),
      );
    // Saved first: the editor asks which buttons start it.
    await pageSaved(page.id).catch(() => {});
    showAutomation(made.id);
  } catch (e) {
    toast(errorText(t, e));
  }
}
