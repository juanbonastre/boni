/**
 * The automations converted before task 356 put right (docs/automatizaciones.md AU-224). A flow's reference into what a
 * query found (`$t1.items`) was converted to a key of JavaScript's list (`$('t1').all()?.items`), which has none: the
 * step read nothing, and a «Resumir» made of it an empty text. The translator is right since then; what it had made
 * was not, and a conversion is never made again.
 *
 * Once per automation, when the store is opened: each of the person's with a converted version gets its expressions
 * as the translator writes them today. The one that runs, as a new version of Boni's («De Boni»), so the one before stays
 * in «Versiones» and «Volver a esta» brings it back; its «Sí» as `lowerYes` leaves them (AU-188). A draft, over
 * itself, with whatever he changed in it, its «Sí» lowered the same way. One that a check would block today is left as it runs, with its draft put
 * right, and tried again at the next opening; so is one in the trash, which may be brought back.
 */

import { listReference } from "@boni/agent";
import {
  type Automation,
  blocking,
  keptNames,
  lowerYes,
  publishChecks,
  stopsRun,
} from "@boni/automations";
import type { UserStore } from "@boni/store";
import { BONI_AUTHOR, boniOwn } from "./boni.ts";
import { collectionNamed } from "./collections.ts";
import { aiProblems, contextOf, docHash } from "./publish.ts";
import { publishedOf } from "./published.ts";
import { scheduleColumn } from "./scheduleColumn.ts";

/** The setting that says there is nothing left to put right: no document is read again. */
export const LISTS_REPAIRED = "automations.converted.lists";

/** Every `expr` of a document's parameters as the translator writes it today; the same object when none changes. */
function put(v: unknown): unknown {
  if (Array.isArray(v)) {
    const next = v.map(put);
    return next.some((x, i) => x !== v[i]) ? next : v;
  }
  if (!v || typeof v !== "object") return v;
  const next = Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      k,
      k === "expr" && typeof x === "string" ? listReference(x) : put(x),
    ]),
  );
  return Object.entries(next).some(([k, x]) => x !== (v as Record<string, unknown>)[k]) ? next : v;
}
const right = (a: Automation): Automation => {
  const steps = put(a.steps) as Automation["steps"];
  return steps === a.steps ? a : { ...a, steps };
};

/** See the top of this file. Gives the ids of those it published a version of. */
export function repairConvertedLists(store: UserStore, now: number): string[] {
  const j = store.journal;
  if (store.setting(LISTS_REPAIRED)) return [];
  const published: string[] = [];
  let left = false;
  store.batch(() => {
    for (const { id, by, since } of j.automations()) {
      const versions = j.automationVersions(id);
      if (boniOwn(by) || !versions.some((v) => v.flow !== null)) continue;
      // A version of Boni's of one that is the person's is this one's: done, and if he went back, as he left it.
      if (versions.some((v) => v.by === BONI_AUTHOR)) continue;
      const draft = j.automationDraft(id);
      const saved = draft && (JSON.parse(draft.doc) as Automation);
      const asked = saved && lowerYes(right(saved), saved);
      if (draft && asked && asked !== saved)
        j.saveAutomationDraft({
          id,
          name: draft.name,
          trigger: draft.trigger,
          doc: JSON.stringify(asked),
          device: null,
          updated: now,
        });
      const running = publishedOf(store, id);
      const fixed = running && right(running.automation);
      if (!running || !fixed || fixed === running.automation) continue;
      const next = lowerYes(fixed, running.automation);
      const blocks = [
        ...publishChecks(next, contextOf(store, id, running.names)).blocks.filter(stopsRun),
        ...blocking(next, aiProblems(store, next)),
      ];
      if (blocks.length) {
        left = true;
        continue;
      }
      const n = (versions[0]?.n ?? 0) + 1;
      j.publishAutomation(
        {
          id,
          doc: JSON.stringify({ ...next, version: n }),
          hash: docHash(next),
          at: now,
          device: null,
          by: BONI_AUTHOR,
          names: JSON.stringify(keptNames(next, collectionNamed(store))),
        },
        n,
        scheduleColumn(next),
        // An hour that fell while the server was being updated is still due: nothing he decided starts here (AU-114).
        since ?? now,
      );
      published.push(id);
    }
    const wrong = (doc: string | undefined) => {
      const a = doc && (JSON.parse(doc) as Automation);
      return a && right(a) !== a;
    };
    left ||= j.deletedAutomations().some(({ id, by, published: n }) => {
      const versions = j.automationVersions(id);
      return (
        !boniOwn(by) &&
        versions.some((v) => v.flow !== null) &&
        !versions.some((v) => v.by === BONI_AUTHOR) &&
        (wrong(j.automationDraft(id)?.doc) || (n && wrong(j.automationVersion(id, n)?.doc)))
      );
    });
    if (!left) store.setSetting(LISTS_REPAIRED, String(now));
  });
  return published;
}
