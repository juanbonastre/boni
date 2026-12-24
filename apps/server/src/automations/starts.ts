/**
 * What may start each automation, and what it acts on, as one list (docs/automatizaciones.md §5.11, AU-139, phase F18):
 * the kinds its published version has (`startersOf`, packages/automations), with what of his things uses each one: the
 * buttons, controls, tables and blocks of his pages (pages.ts), the automations that call it and the ones whose failure it
 * hears, and the collections it hears (calls.ts). Read from what is saved and never written down. «Se inicia», the map, the assistant
 * (assistantRuns.ts) and the MCP (mcpTools.ts) read it, so what a new trigger brings reaches the four at once.
 *
 * It answers keys and ids only, never a title or a name: whoever reads it says them from his own list.
 */
import type { PageAct, Starter } from "@boni/automations";
import type { UserStore } from "@boni/store";
import { callersByAutomation, published } from "./calls.ts";
import { fedBlocks, pageButtons } from "./pages.ts";

/** One thing that starts it, or may: of a page or another automation, which; with none, nothing uses it yet. */
export interface StartedBy {
  by: Starter;
  page?: string;
  /** The button, control, table or block, by its id in the page; none for a page that opens. */
  block?: string;
  /** How, when no button: the control changes, the page opens, or a block takes its data. */
  on?: "change" | "open" | "feed";
  /** The one that calls it, or whose failure it hears (with none, any). */
  automation?: string;
  /** The collection it hears (AU-113, AU-117), by its key. */
  collection?: string;
}
/** What the version that runs of one automation is started by, and what of his pages it acts on. */
export interface Links {
  starts: StartedBy[];
  acts: PageAct[];
}

/** Those back on their flow of before (AU-228), in one read. */
const revertedOf = (store: UserStore): ReadonlySet<string> =>
  new Set(store.journal.flowConversions().flatMap((c) => (c.state === "reverted" ? [c.id] : [])));

/** Those the assistant may run (AU-142), for «Se inicia»: the list is asked often, so nothing else is read (A-15). */
export function openToAssistant(store: UserStore): ReadonlySet<string> {
  const back = revertedOf(store);
  return new Set(
    [...published(store)].flatMap(([id, v]) =>
      !back.has(id) && v.starters.some((s) => s.by === "assistant") ? [id] : [],
    ),
  );
}

/** By automation, those with a published version; one back on its flow of before is none (AU-228). */
export function linksOf(store: UserStore): ReadonlyMap<string, Links> {
  const buttons = pageButtons(store);
  const feeds = fedBlocks(store);
  const callers = callersByAutomation(store);
  const back = revertedOf(store);
  const out = new Map<string, Links>();
  for (const [id, v] of published(store)) {
    if (back.has(id)) continue;
    const used = (by: Starter, step: string): StartedBy[] => {
      if (by === "page")
        return [
          ...(buttons.get(id) ?? []).map((b) => ({
            by,
            page: b.page,
            ...(b.block ? { block: b.block } : {}),
            ...(b.event ? { on: b.event } : {}),
          })),
          ...(feeds.get(id) ?? []).map((f) => ({
            by,
            page: f.page,
            block: f.block,
            on: "feed" as const,
          })),
        ];
      if (by === "automation")
        return (callers.get(id) ?? []).map((automation) => ({ by, automation }));
      if (by === "failure")
        return [...(v.hears.find((h) => h.step === step)?.of ?? [])].map((automation) => ({
          by,
          automation,
        }));
      if (by === "change" || by === "upload")
        return v.watches.flatMap((w) =>
          w.step === step ? [{ by, collection: w.collection }] : [],
        );
      return [];
    };
    out.set(id, {
      starts: v.starters.flatMap(({ by, step }): StartedBy[] => {
        const each = used(by, step);
        return each.length ? each : [{ by }];
      }),
      acts: v.acts,
    });
  }
  return out;
}

/** The kinds alone, each once: what the assistant is told of an automation (AU-142). */
export const startKinds = (l: Links): Starter[] => [...new Set(l.starts.map((s) => s.by))];
