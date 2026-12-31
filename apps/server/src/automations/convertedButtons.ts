/**
 * The converted automations a page's button already started, opened to pages (docs/automatizaciones.md AU-111, AU-152).
 * A button of before ran its flow by hand. The automation the flow became keeps its id, but a «Disparado por el usuario»
 * is born closed to pages, and with the engine of before gone the button would only say so.
 *
 * At each opening of the store, after the conversion: one whose running version is still the conversion's (or Boni's
 * repair of it) and that a button of his names gets «Las páginas» in «La pueden iniciar», as a new version of
 * Boni's («De Boni»); the one before stays in «Versiones». His own version, published since, is his word and stays as it
 * is. One that a check would block today is left, and tried again at the next opening.
 */

import {
  type Automation,
  blocking,
  keptNames,
  lowerYes,
  pageTrigger,
  publishChecks,
  START_FROM,
  stopsRun,
} from "@boni/automations";
import type { UserStore } from "@boni/store";
import { BONI_AUTHOR, boniOwn } from "./boni.ts";
import { collectionNamed } from "./collections.ts";
import { pageButtons } from "./pages.ts";
import { aiProblems, contextOf, docHash } from "./publish.ts";
import { publishedOf } from "./published.ts";
import { scheduleColumn } from "./scheduleColumn.ts";

/** The same document with its first «Disparado por el usuario» open to pages; the same object when it has none or is. */
function opened(a: Automation): Automation {
  if (pageTrigger(a)) return a;
  const at = a.steps.findIndex((s) => s.type === "manual");
  if (at < 0) return a;
  return {
    ...a,
    steps: a.steps.map((s, i) => {
      if (i !== at) return s;
      const from = s.params[START_FROM];
      return {
        ...s,
        params: { ...s.params, [START_FROM]: [...(Array.isArray(from) ? from : []), "page"] },
      };
    }) as Automation["steps"],
  };
}

/** See the top of this file. Gives the ids of those it opened. */
export function openToButtons(store: UserStore, now: number): string[] {
  const j = store.journal;
  const converted = j.automations().filter((a) => {
    if (boniOwn(a.by) || a.published === null) return false;
    const running = j.automationVersions(a.id).find((v) => v.n === a.published);
    return (
      !!running &&
      (running.flow !== null || running.by === BONI_AUTHOR) &&
      j.flowConversion(a.id)?.state === "converted"
    );
  });
  // No page is read when nothing of his was converted.
  if (!converted.length) return [];
  const buttons = pageButtons(store);
  const done: string[] = [];
  for (const { id, since } of converted) {
    if (!buttons.get(id)?.some((b) => !b.event)) continue;
    const running = publishedOf(store, id);
    const next = running && opened(running.automation);
    if (!running || !next || next === running.automation) continue;
    const doc = lowerYes(next, running.automation);
    const blocks = [
      ...publishChecks(doc, contextOf(store, id, running.names)).blocks.filter(stopsRun),
      ...blocking(doc, aiProblems(store, doc)),
    ];
    if (blocks.length) continue;
    store.batch(() => {
      const draft = j.automationDraft(id);
      const saved = draft && (JSON.parse(draft.doc) as Automation);
      const asked = saved && lowerYes(opened(saved), saved);
      if (draft && asked && asked !== saved)
        j.saveAutomationDraft({
          id,
          name: draft.name,
          trigger: draft.trigger,
          doc: JSON.stringify(asked),
          device: null,
          updated: now,
        });
      const n = (j.automationVersions(id)[0]?.n ?? 0) + 1;
      j.publishAutomation(
        {
          id,
          doc: JSON.stringify({ ...doc, version: n }),
          hash: docHash(doc),
          at: now,
          device: null,
          by: BONI_AUTHOR,
          names: JSON.stringify(keptNames(doc, collectionNamed(store))),
        },
        n,
        scheduleColumn(doc),
        // Nothing he decided starts here: its hours count from where they did (AU-114).
        since ?? now,
      );
    });
    done.push(id);
  }
  return done;
}
