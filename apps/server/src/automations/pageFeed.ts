/**
 * The blocks of a page that take their data from an automation (docs/automatizaciones.md §5.11, AU-135, phase F17), on
 * the server: `feedPage` runs what feeds them, only to read, with the values the saved page holds, and gives what each block
 * draws. The app asks as the page opens, as a control changes and as its data does; a page with none of these blocks asks
 * nothing (A-15).
 *
 * - **Only one that reads** (`onlyReads`, by the version that runs, each time): a later version that begins to write, or
 *   to use the AI, feeds nothing until it stops, and the block says so.
 * - **It leaves nothing**: no run in «Ejecuciones», nothing in the log. The last result is kept beside the page (D-78), so the
 *   page shows it, with its hour, while it waits or without a connection.
 * - **Once**: two blocks, or two windows, that ask the same share one run; and the same with nothing changed since (the
 *   data's version, the automation's) is not computed again for a minute. One runs at a time, so a page of several never
 *   takes the server from the rest.
 */

import type { Automation, Cell } from "@boni/automations";
import { abilities, fedContent, PeopleFault, rowsAtEnd } from "@boni/automations";
import { join } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { controlsOf, feedsOf, MAX_FEEDS, type PageFeed, shownAs } from "@boni/views";
import { madeOf } from "../data.ts";
import { automationLabel } from "../ownerLabels.ts";
import { getPage } from "../pages.ts";
import { collectionNamed } from "./collections.ts";
import { passLabel } from "./controls.ts";
import { passedTo } from "./pageStart.ts";
import { FED, inHisWords, shownOn, startableOf } from "./pages.ts";
import { type FedRun, runToFeed } from "./publish.ts";
import { publishedOf } from "./published.ts";
import type { RunHand } from "./runs.ts";
import { leaving } from "./words.ts";

/** How long a result with nothing changed since is good for: what an automation says of «now» goes on. */
const GOOD_MS = 60_000;
/** How long a page waits for all of its blocks, less than an app waits for an answer (30 s): the rest come the next time. */
const ANSWER_MS = 25_000;
/** The most results a store keeps at hand. */
const KEPT = 50;

/** Why a block got nothing now, by a key the app says; `detail`: the field, or the step that failed. */
export interface FeedProblem {
  block: string;
  error: string;
  detail?: string;
}

/** What a run gave, or why it did not start when its turn came. */
type Fed = FedRun | { refused: string };

interface Feeds {
  /** The runs under way and the last ones, by what they were asked with. */
  runs: Map<string, { at: number; running: boolean; run: Promise<Fed> }>;
  /** They go one behind another. */
  last: Promise<unknown>;
}
const feeds = new WeakMap<UserStore, Feeds>();

/** One run for all that ask the same: under way, or asked for less than a minute ago with nothing changed since. */
function shared(store: UserStore, key: string, now: number, run: () => Promise<Fed>) {
  const f = feeds.get(store) ?? { runs: new Map(), last: Promise.resolve() };
  feeds.set(store, f);
  const had = f.runs.get(key);
  if (had && (had.running || now - had.at < GOOD_MS)) return had.run;
  const next = f.last.then(run);
  f.last = next.catch(() => {});
  f.runs.delete(key);
  const kept = { at: now, running: true, run: next };
  f.runs.set(key, kept);
  const gone = () => f.runs.get(key) === kept && f.runs.delete(key);
  next.then((r) => {
    kept.running = false;
    if ("refused" in r) gone();
  }, gone);
  for (const old of f.runs.keys()) {
    if (f.runs.size <= KEPT) break;
    f.runs.delete(old);
  }
  return next;
}

/** The end of the wait, nothing by then; it keeps no process alive. */
const tooLate = () => new Promise<null>((done) => setTimeout(() => done(null), ANSWER_MS).unref());

/** What feeds the blocks of `id`, run now; null when there is no such page. The page's results come with it, as `shownOn`. */
export async function feedPage(
  store: UserStore,
  id: string,
  hand: RunHand,
  late = tooLate(),
  /** Only these of its blocks (what changed elsewhere is of theirs alone, task 279); the rest stay as they were. */
  only?: readonly string[],
): Promise<
  | (ReturnType<typeof shownOn> & {
      problems: FeedProblem[];
      version: number;
      reads: Record<string, string[]>;
    })
  | null
> {
  const page = getPage(store, id);
  if (!page) return null;
  // What each block is made of, at the version the first began to be read (task 279): what changes meanwhile is asked.
  const version = store.version();
  const reads: Record<string, string[]> = {};
  const controls = controlsOf(page.spec.blocks);
  const said = passLabel(store, id);
  const problems: FeedProblem[] = [];
  let over = false;
  const one = async (block: string, as: "chart" | "number" | "table", feed: PageFeed) => {
    const no = (error: string, detail?: string) =>
      void problems.push({ block, error, ...(detail ? { detail } : {}) });
    const a = startableOf(store, feed.flow);
    const why = whyNot(store, feed.flow);
    if (!a || why) return no(why ?? "no-flow");
    // Out of time, or asked with what the page no longer holds: nothing more is put before what comes next.
    if (over || getPage(store, id)?.updated !== page.updated) return no("late");
    const passed = passedTo(store, a.inputs, feed.inputs, controls, said);
    if ("bad" in passed) return no("bad-value", passed.bad.name);
    const request = { trigger: a.trigger, fields: passed.fields as Record<string, Cell> };
    const label = { label: said, fields: passed.labels };
    const key = JSON.stringify([
      feed.flow,
      store.journal.automation(feed.flow)?.published,
      store.version(),
      hand.zone,
      request,
      label,
    ]);
    const run = shared(store, key, hand.now, async () => {
      // Others went before it: what it does, and whether it is on, is seen again as its turn comes (D-81).
      const why = whyNot(store, feed.flow);
      return why ? { refused: why } : runToFeed(store, feed.flow, request, label, hand);
    });
    const r = await Promise.race([run, late]);
    // It goes on, and is there for the next that asks the same.
    if (!r) {
      over = true;
      return no("late");
    }
    if ("refused" in r) return no(r.refused);
    if ("failed" in r) return no("failed", r.failed);
    try {
      const drawn = fedContent(as, rowsAtEnd(r.automation, r.run), automationLabel(feed.flow));
      const words = inHisWords(store, r.automation as Automation, drawn.content);
      store.journal.showInPage({
        page: id,
        block,
        automation: feed.flow,
        run: FED,
        at: r.run.started,
        content: JSON.stringify(words.content),
        label: JSON.stringify(leaving(store)(join(drawn.label, ...words.labels))),
        held: JSON.stringify(passed.held),
      });
    } catch (e) {
      if (!(e instanceof PeopleFault)) throw e;
      no(e.people.code);
    }
  };
  let n = 0;
  for (const { block, feed } of feedsOf(page.spec.blocks)) {
    const as = shownAs(block);
    if (!as || as === "text") continue;
    if (only && !only.includes(block.id)) {
      n++;
      continue;
    }
    if (n < MAX_FEEDS) reads[block.id] = madeOf(store, readBy(store, feed.flow), version).reads;
    if (n++ < MAX_FEEDS) await one(block.id, as, feed);
    else problems.push({ block: block.id, error: "many", detail: String(MAX_FEEDS) });
  }
  return { ...shownOn(store, id), problems, version, reads };
}

/**
 * The collections the version that runs reads, as «Mapa» draws them, those of the rows the page passes to it, and those
 * either names: a record is drawn by its title, and «Incluir relacionadas» reads what it says.
 */
function readBy(store: UserStore, id: string): string[] {
  const doc = publishedOf(store, id)?.automation;
  if (!doc) return [];
  const named = collectionNamed(store);
  const keys = [
    ...abilities(doc, { collectionNamed: named }).flatMap((a) =>
      a.action === "read" ? a.collection : [],
    ),
    ...(startableOf(store, id)?.inputs ?? []).flatMap((i) => i.collection ?? []),
  ];
  const types = Object.values(store.schema().types);
  const read = keys.flatMap((k) => types.find((t) => t.key === k && !t.archived) ?? []);
  const pointed = read.flatMap((t) => t.fields.flatMap((f) => f.relation?.target ?? []));
  return [...read.map((t) => t.id), ...pointed];
}

/** Why `id` gives a block nothing now; null when it does: published, on, and only reading. */
function whyNot(store: UserStore, id: string): string | null {
  const a = startableOf(store, id);
  if (!a) return notOne(store, id);
  if (!a.enabled) return "off";
  return a.feeds ? null : "not-reads";
}

/** Why a page cannot take data from it: it went, it was never published, or it is not open to pages. */
function notOne(store: UserStore, id: string): string {
  const row = store.journal.automation(id);
  if (!row || row.deleted) return "no-flow";
  return row.published === null ? "unpublished" : "not-for-pages";
}
