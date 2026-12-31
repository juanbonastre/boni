// A page's button that ran a flow of before goes on starting the automation it became (convertedButtons.ts; AU-111,
// AU-152): opened to pages at the store's opening, once, and only while the version that runs is not his.

import { ensureSystemTypes } from "@boni/agent";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, expect, it } from "vitest";
import { createPage, getPage } from "../pages.ts";
import { convertFlows } from "./convert.ts";
import { openToButtons } from "./convertedButtons.ts";
import { startAutomation } from "./pageStart.ts";
import { startableOf } from "./pages.ts";
import { publish, setEnabled, versionsOf } from "./publish.ts";
import { folder, HAND, NOW, OWNER } from "./run.test-util.ts";

const f = folder("converted-buttons");
afterAll(() => f.done());
let store: UserStore;
beforeEach(() => {
  store = f.store();
  ensureSystemTypes(store);
});
afterEach(() => store.close());

/** A flow of the person's by hand, with one field, that creates a row with it. */
function flow(id: string, trigger: unknown = { manual: true, inputs: [{ name: "nota" }] }) {
  const given = JSON.stringify(trigger).includes("nota") ? { ref: "$nota" } : { lit: "una" };
  store.journal.saveFlow({
    id,
    name: "Apuntar de ejemplo",
    trigger,
    inputs: [],
    plan: {
      version: 1,
      steps: [
        {
          id: "c",
          op: "call",
          tool: "entities.create",
          args: {
            type: { lit: "pedido" },
            values: { fn: "obj", args: [{ lit: "nota" }, given] },
          },
        },
      ],
    },
    layout: null,
    by: "user",
    enabled: true,
    created: NOW - 1e9,
  });
  return id;
}
/** A page with a button for each, as the app of before saved it. */
const pageWith = (...flows: string[]) =>
  createPage(
    store,
    {
      title: "Gastos",
      spec: {
        version: 1,
        blocks: flows.map((flow, i) => ({
          id: `b_${i}`,
          type: "action",
          label: "Apuntar",
          does: "flow",
          flow,
          inputs: { nota: "de la página" },
        })),
      },
    },
    "movil-ejemplo",
  ).id;
const press = (page: string, flow: string) => {
  const p = getPage(store, page);
  if (!p) throw new Error("no page");
  const what = { flow, inputs: { nota: "de la página" } };
  return startAutomation(store, p, what, { block: "b_0", button: "Apuntar" }, OWNER);
};
const running = (id: string) => store.journal.automation(id)?.published;

it("AU-152 · AU-111 · a page's button of before starts its converted automation: it is opened to pages as a version «De Boni», once; one no button names, or by the clock, stays closed", async () => {
  const [named, alone, daily] = [
    flow("apuntar-x1"),
    flow("apuntar-x2"),
    flow("apuntar-x3", { schedule: { every: "day", at: "08:00" } }),
  ] as [string, string, string];
  const page = pageWith(named, daily);
  convertFlows(store, NOW - 1000);
  setEnabled(store, named, true, OWNER);
  expect((await press(page, named)).body).toEqual({ error: "not-for-pages" });

  expect(openToButtons(store, NOW)).toEqual([named]);
  const v = versionsOf(store, named);
  if ("error" in v) throw new Error(v.error);
  expect(v.versions.map((x) => [x.n, x.by, x.flow])).toEqual([
    [2, "preset", null],
    [1, "user", 1],
  ]);
  expect(await press(page, named)).toMatchObject({
    status: 200,
    body: { automation: { id: named } },
  });
  expect(startableOf(store, alone)).toBeNull();
  expect([running(alone), running(daily)]).toEqual([1, 1]);
  // The next opening, nothing more; and its draft is the same, so publishing it does not close it again.
  expect(openToButtons(store, NOW + 1)).toEqual([]);
  expect(store.journal.automationDraft(named)?.doc).toContain('"startFrom":["page"]');
});

it("AU-152 · AU-111 · one he published since, closed to pages, is left as he said, and one that was off stays off", () => {
  const [his, off] = [flow("apuntar-x1"), flow("apuntar-x2")] as [string, string];
  pageWith(his, off);
  convertFlows(store, NOW - 1000);
  setEnabled(store, off, false, OWNER);
  const draft = store.journal.automationDraft(his);
  if (!draft) throw new Error("no draft");
  const doc = JSON.stringify({ ...JSON.parse(draft.doc), name: "Otro nombre" });
  store.journal.saveAutomationDraft({ ...draft, name: "Otro nombre", doc });
  const rev = store.journal.automationDraft(his)?.rev;
  expect(publish(store, his, { rev }, { ...HAND, trust: "personal" })).toMatchObject({
    version: 2,
  });
  expect(openToButtons(store, NOW)).toEqual([off]);
  expect(running(his)).toBe(2);
  expect(store.journal.automation(off)?.enabled).toBe(false);
});
