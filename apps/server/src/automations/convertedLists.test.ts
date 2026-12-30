// The automations converted before task 356 put right, once per store (convertedLists.ts; AU-224): a new version of
// Boni's over the wrong one, which stays; the draft too; and nothing else touched.

import { newId } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { convertFlows } from "./convert.ts";
import { LISTS_REPAIRED, repairConvertedLists } from "./convertedLists.ts";
import { publish, setEnabled, versionsOf } from "./publish.ts";
import { publishedOf } from "./published.ts";
import { folder, HAND } from "./run.test-util.ts";

const NOW = Date.UTC(2026, 11, 30, 12);
const f = folder("converted-lists");
afterAll(() => f.done());
let store: UserStore;
beforeEach(() => {
  store = f.store();
});
afterEach(() => {
  vi.restoreAllMocks();
  store.close();
});

/** A flow of the person's that finds pending rows and tells them, converted as before task 356. */
function converted(trigger: unknown, text = "$q.items"): string {
  const id = `resumen-${newId("f").slice(-6)}`;
  store.journal.saveFlow({
    id,
    name: "Resumen de ejemplo",
    trigger,
    inputs: [],
    plan: {
      version: 1,
      steps: [
        { id: "q", op: "call", tool: "entities.query", args: { type: { lit: "pedido" } } },
        { id: "n", op: "call", tool: "notify", args: { text: { ref: text } } },
      ],
    },
    layout: null,
    by: "user",
    enabled: true,
    created: NOW - 1e9,
  });
  const adopt = store.journal.adoptFlow;
  const wrong = (doc: string) => doc.replaceAll(".all() }}", ".all()?.items }}");
  vi.spyOn(store.journal, "adoptFlow").mockImplementation((a) =>
    adopt({
      ...a,
      versions: a.versions.map((v) => ({ ...v, doc: wrong(v.doc) })),
      draft: { ...a.draft, doc: wrong(a.draft.doc) },
    }),
  );
  convertFlows(store, NOW - 1e8);
  vi.restoreAllMocks();
  return id;
}
const textOf = (doc: { steps: readonly { type: string; params: object }[] } | undefined) =>
  (doc?.steps.find((s) => s.type === "notify")?.params as { text?: unknown } | undefined)?.text;
const running = (id: string) => textOf(publishedOf(store, id)?.automation);
const drafted = (id: string) =>
  textOf(JSON.parse(store.journal.automationDraft(id)?.doc ?? "{}") as never);

it("AU-224 · an automation converted with a list read as nothing gets a new version of Boni's that reads it, its hours and its switch as they were; the one before stays, and going back to it is not undone (task 356)", () => {
  const daily = converted({ schedule: { every: "day", at: "08:00" } });
  const off = converted({ manual: true });
  setEnabled(store, off, false, { ...HAND, trust: "personal" });
  const fine = converted({ manual: true }, "$q[0].nota");
  expect(running(daily)).toEqual({ expr: "{{ $('q').all()?.items }}" });
  // Its hours count from the same moment: one that fell while the server was off is still due.
  const hours = store.journal.scheduledAutomations().map((a) => [a.id, a.schedule, a.since]);

  expect(repairConvertedLists(store, NOW).sort()).toEqual([daily, off].sort());
  for (const id of [daily, off]) {
    expect(running(id)).toEqual({ expr: "{{ $('q').all() }}" });
    expect(drafted(id)).toEqual({ expr: "{{ $('q').all() }}" });
  }
  const v = versionsOf(store, daily);
  if ("error" in v) throw new Error(v.error);
  expect(v.versions.map((x) => [x.n, x.by, x.flow])).toEqual([
    [2, "preset", null],
    [1, "user", 1],
  ]);
  expect(store.journal.automation(off)?.enabled).toBe(false);
  expect(store.journal.automation(daily)?.enabled).toBe(true);
  expect(store.journal.scheduledAutomations().map((a) => [a.id, a.schedule, a.since])).toEqual(
    hours,
  );
  expect(store.journal.automation(fine)?.published).toBe(1);

  // «Volver a esta» on the first, and the store opened again: it runs as he left it.
  const back = publish(store, daily, { version: 1 }, { ...HAND, trust: "personal" });
  expect(back).toMatchObject({ version: 3 });
  expect(repairConvertedLists(store, NOW + 1)).toEqual([]);
  expect(running(daily)).toEqual({ expr: "{{ $('q').all()?.items }}" });
});

it("AU-224 · one that a check would block today waits as it runs, with its draft put right, and is published at a later opening; one he went back on meanwhile is not (task 356)", () => {
  const back = converted({ manual: true });
  const waits = converted({ manual: true });
  const doc = store.journal.automationVersion(waits, 1)?.doc ?? "";
  // As the checks see it while its collection is not there.
  const read = store.journal.automationVersion;
  vi.spyOn(store.journal, "automationVersion").mockImplementation((id, n) => {
    const v = read(id, n);
    return v && id === waits && n === 1
      ? { ...v, doc: doc.replaceAll('"pedido"', '"no-esta"') }
      : v;
  });
  expect(repairConvertedLists(store, NOW)).toEqual([back]);
  vi.restoreAllMocks();
  expect(drafted(waits)).toEqual({ expr: "{{ $('q').all() }}" });
  expect(store.setting(LISTS_REPAIRED)).toBeFalsy();
  publish(store, back, { version: 1 }, { ...HAND, trust: "personal" });

  expect(repairConvertedLists(store, NOW + 1)).toEqual([waits]);
  expect(running(waits)).toEqual({ expr: "{{ $('q').all() }}" });
  expect(running(back)).toEqual({ expr: "{{ $('q').all()?.items }}" });
  expect(Number(store.setting(LISTS_REPAIRED))).toBe(NOW + 1);
});

it("AU-224 · a draft he changed keeps what he changed, with its lists read right; one never converted is not touched (task 356)", () => {
  const id = converted({ manual: true });
  const draft = store.journal.automationDraft(id);
  if (!draft) throw new Error("no draft");
  const doc = { ...JSON.parse(draft.doc), name: "Otro nombre" };
  store.journal.saveAutomationDraft({ ...draft, name: doc.name, doc: JSON.stringify(doc) });
  const own = "propia-de-ejemplo";
  store.journal.createAutomation(
    { id: own, by: "user", created: NOW } as never,
    { ...draft, id: own } as never,
  );
  repairConvertedLists(store, NOW);
  expect(store.journal.automationDraft(id)?.name).toBe("Otro nombre");
  expect(drafted(id)).toEqual({ expr: "{{ $('q').all() }}" });
  expect(drafted(own)).toEqual({ expr: "{{ $('q').all()?.items }}" });
  expect(Number(store.setting(LISTS_REPAIRED))).toBe(NOW);
});

it("AU-224 · one in the trash is put right at the first opening after it is brought back (task 356)", () => {
  const id = converted({ manual: true });
  store.journal.setAutomationDeleted(id, true);
  expect(repairConvertedLists(store, NOW)).toEqual([]);
  expect(store.setting(LISTS_REPAIRED)).toBeFalsy();
  store.journal.setAutomationDeleted(id, false);
  expect(repairConvertedLists(store, NOW + 1)).toEqual([id]);
  expect(running(id)).toEqual({ expr: "{{ $('q').all() }}" });
  expect(Number(store.setting(LISTS_REPAIRED))).toBe(NOW + 1);
});
