import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  AUDIT_ACTIONS,
  AUDIT_DETAIL,
  AUDIT_SUMMARY,
  RUN_2,
  RUNS,
  RUNS_EXPLAINED,
} from "./agent-scenarios.ts";
import { fault, openApp, openInTree, openLog, recorded, TEMPLATE } from "./fixtures.ts";

/** The run pages and the read-only audit, whose rows open what reached each actor and what it wrote. */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const requests = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));

const AUDIT = {
  "GET api/data/audit/summary": [AUDIT_SUMMARY],
  "GET api/data/audit/actions": [AUDIT_ACTIONS],
  "GET api/data/audit/actions/:seq": [AUDIT_DETAIL],
  "GET api/data/audit/verify": [{ ok: true, ops: 10, actions: 9, broken: null }],
  "GET api/agent/runs": [RUNS_EXPLAINED],
  "GET api/agent/runs/:id": [RUN_2],
};

test("Registro is a real page; the conversation keeps the runs with Undo and the audit", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: AUDIT,
    pages: [TEMPLATE("actividad"), TEMPLATE("registro")],
  });
  await openInTree(page, "Actividad");
  await page.getByRole("button", { name: "Cada ejecución de Boni" }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Registro");
  await expect(page.locator(".blk-number")).toHaveCount(3);
  await expect(page.locator(".blk-number .kpi-value").first()).not.toHaveText("—");
  await page.locator(".data-blk-chart .chart svg").first().waitFor();
  await expect(page.locator(".db-table tbody tr").first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/registro-page.png`, fullPage: true });

  await openLog(page);
  await expect(page.locator(".topbar h1")).toHaveText("Registro");
  await page.locator(".log-head").first().click();
  await expect(page.locator(".log-steps").first()).toBeVisible();
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
  await expect(page.locator(".topbar")).toContainText("Registro/Auditoría");
  await expect(page.getByRole("combobox", { name: "Colección" })).toBeVisible();
});

test("Auditoría: who did what on what; a row opens what reached it and what it wrote", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AUDIT });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(1)).toContainText("MCP · claude-ejemplo");
  await expect(rows.nth(1)).toContainText("Buscó «dentista»");
  await expect(rows.nth(1)).toContainText("Salud · 2 registros");
  await expect(rows.nth(3)).toContainText("Nada de tus datos");
  await expect(rows.nth(4)).toContainText("https://example.com/agenda");
  await expect(rows.nth(6)).toHaveClass(/denied/);
  await expect(rows.nth(6)).toContainText("Intentó: Editó");
  await page.getByRole("button", { name: "Comprobar registro" }).click();
  await expect(page.locator(".audit-chain.ok")).toHaveText("Registro intacto");

  await rows.first().click();
  const panel = page.locator(".audit-panel");
  await expect(panel.locator("h2")).toHaveText("Lector · deepseek-v4.1-flash");
  const seen = panel.locator(".audit-seen").first().locator("li");
  await expect(seen).toHaveCount(3);
  await expect(seen.first()).toContainText("Entrega de actas");
  await expect(seen.first()).toContainText("Correos · Asunto, De");
  await expect(seen.first()).toContainText("con la nota");
  await expect(seen.nth(1)).toContainText("sin la nota");
  // What the model answered, as text.
  await expect(panel.locator(".audit-answer")).toContainText('"title": "Enviar las actas"');
  await page.screenshot({ path: `${SHOTS}/audit.png` });
  await panel.getByRole("button", { name: "Ver toda la ejecución" }).click();
  await expect(page.getByRole("button", { name: "Una ejecución" })).toBeVisible();
  expect((await requests(page, "GET api/data/audit/actions")).at(-1)).toContain("run=r1");
  // Kinds of actor.
  await page.getByRole("radio", { name: "Modelos" }).click();
  expect((await requests(page, "GET api/data/audit/actions")).at(-1)).toContain("who=model%3A");
});

test("«Comprobar registro» that fails says so, and can be pressed again", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AUDIT });
  await toAudit(page);
  await fault(page, { on: "GET api/data/audit/verify", status: 500, error: "disk" });
  const check = page.getByRole("button", { name: "Comprobar registro" });
  await check.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator(".audit-chain")).toHaveCount(0);
  await expect(check).toBeEnabled();
  await fault(page, null);
  await check.click();
  await expect(page.locator(".audit-chain.ok")).toHaveText("Registro intacto");
});

test("Registro does not require audit access: the runs, as before", async ({ page }) => {
  await openApp(page, "/?still", { agent: { "GET api/agent/runs": [RUNS_EXPLAINED] } });
  await openLog(page);
  await expect(page.locator(".log-list li").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Deshacer lo que hizo" })).toBeVisible();
});

const toAudit = async (page: Page) => {
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
};
const action = (over: Record<string, unknown>) => ({
  seq: 9,
  at: Date.UTC(2026, 9, 24, 10, 41),
  by: "boni",
  run: "r1",
  tool: "entities.create",
  target: null,
  decision: "allow",
  rule: null,
  call: null,
  result: null,
  seen: [],
  wrote: [],
  ...over,
});
/** A change made by hand, as `handChanges` (apps/server/src/audit.ts) says it. */
const hand = (over: Record<string, unknown>) => ({
  seqs: [21, 22],
  at: Date.UTC(2026, 9, 24, 11, 0),
  by: "user:portatil",
  kind: "update",
  target: "r1",
  type: "t_libro",
  fields: ["f_titulo"],
  body: false,
  undoing: false,
  undone: false,
  undoable: true,
  ...over,
});
const NAMES = {
  types: { t_libro: "Libros" },
  fields: { f_titulo: "Título" },
  titles: { r1: "Rayuela", r2: "Ficciones" },
};

test("problems 242 and 243 · «Auditoría» says who accepted, what failed in words, and never a code for a title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const actions = [
    action({ seq: 9, wrote: [{ kind: "create", target: "r1" }], accepted: "person" }),
    action({ seq: 8, wrote: [{ kind: "create", target: "r2" }], accepted: "alone" }),
    action({
      seq: 7,
      by: "model:planner:anthropic/claude-opus-5-5",
      tool: "model.planner",
      result: { error: "model-network" },
    }),
    action({ seq: 6, wrote: [{ kind: "create", target: "e_01jborrado" }] }),
    // His answer to an automation's cell (AU-209): said in words, with the cell's.
    action({
      seq: 5,
      by: "user:d1",
      tool: "automations.learn.undecline",
      target: { automation: "a_01jorden", step: "s_01jpaso" },
      on: "Ordenar tareas · Analista · Tareas",
    }),
  ];
  await openApp(page, "/?still", {
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [{ actions, changes: [], more: false, names: NAMES }],
    },
  });
  await toAudit(page);
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(4)).toContainText("Deshizo el «No» a una sugerencia");
  await expect(rows.nth(4)).toContainText("Ordenar tareas · Analista · Tareas");
  await expect(rows.nth(0)).toContainText("aceptado por ti");
  await expect(rows.nth(1)).toContainText("aceptado por Boni solo");
  await expect(rows.nth(2)).toContainText(/falló, .+/);
  await expect(rows.nth(2)).toHaveClass(/denied/);
  await expect(page.locator("body")).not.toContainText("model-network");
  await expect(rows.nth(3)).not.toContainText("e_01j");
  await expect(rows.nth(3)).toContainText("Un registro");
});

test("problems 243 and 310 · what he changed by hand is read in «Auditoría», the newest first, with «Deshacer» where it can be; refused, it says why and stays", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const page1 = {
    actions: [action({ seq: 9 })],
    changes: [
      hand({}),
      hand({ seqs: [20], kind: "delete", target: "r2", at: Date.UTC(2026, 9, 24, 10, 0) }),
      hand({ seqs: [19], undone: true, undoable: false, at: Date.UTC(2026, 9, 24, 9, 0) }),
    ],
    more: false,
    names: NAMES,
  };
  await openApp(page, "/?still", {
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [page1],
      "POST api/data/audit/undo": [{ __status: 409, error: "changed" }, { ok: true }],
    },
  });
  // From the «Registro», which is Boni's: his own changes are a press away, only his.
  await openLog(page);
  await page.getByRole("button", { name: "Tus cambios" }).click();
  expect((await requests(page, "GET api/data/audit/actions")).at(-1)).toContain("who=user%3A");
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows).toHaveCount(4);
  await expect(rows.nth(0)).toContainText("Cambió · Título");
  await expect(rows.nth(0)).toContainText("Libros · Rayuela");
  await expect(rows.nth(2)).toContainText("Borró");
  await expect(rows.nth(3)).toContainText("(deshecho)");
  await expect(rows.nth(3).getByRole("button", { name: /^Deshacer/ })).toHaveCount(0);
  const undo = rows.nth(0).getByRole("button", { name: "Deshacer: Cambió Rayuela" });
  await undo.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(page.locator(".toast")).not.toContainText("Deshecho");
  await undo.click();
  await expect(page.locator(".toast")).toContainText("Deshecho");
  expect(await requests(page, "POST api/data/audit/undo")).toEqual([
    'POST api/data/audit/undo {"seqs":[21,22]}',
    'POST api/data/audit/undo {"seqs":[21,22]}',
  ]);
});

test("problem 243 · his pages and collections are among his changes: each opens its own place, with no «Deshacer» of its own", async ({
  page,
}) => {
  const none = { fields: [], undoable: false };
  await openApp(page, "/?still", {
    pages: [TEMPLATE("actividad")],
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [
        {
          actions: [],
          changes: [
            hand({ ...none, seqs: [30], type: "page", target: "p_actividad" }),
            hand({ ...none, seqs: [29], kind: "schema", type: "t_libro", target: "t_libro" }),
          ],
          more: false,
          names: { types: { page: "Páginas", t_libro: "Libros" }, fields: {}, titles: {} },
        },
      ],
    },
  });
  await openLog(page);
  await page.getByRole("button", { name: "Tus cambios" }).click();
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows.nth(0)).toContainText("Páginas · Sin título");
  await expect(rows.nth(1)).toContainText("Cambió la colección");
  await expect(rows.getByRole("button", { name: /^Deshacer/ })).toHaveCount(0);
  await rows.nth(1).getByRole("button", { name: "Libros" }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Libros");
});

test("problem 241 · the «Registro» has what he refused in the Bandeja, between the runs, where it was", async ({
  page,
}) => {
  const at = Date.UTC(2026, 9, 20, 9, 2);
  await openApp(page, "/?still", {
    agent: {
      ...AUDIT,
      "GET api/agent/runs": [
        {
          runs: [...RUNS.runs].reverse(),
          rejected: [{ id: "c7", at, title: "Reunión de ejemplo", collection: "Agenda" }],
        },
      ],
    },
  });
  await openLog(page);
  const lines = page.locator(".log-list li.log-run");
  await expect(lines).toHaveCount(3);
  await expect(lines.nth(1)).toContainText("Propuesta rechazada · «Reunión de ejemplo»");
  await expect(lines.nth(1).locator(".log-result")).toContainText("· Agenda");
});

test("task 222 · in a narrow window, in English: his own changes, one undone said whole and «Undo» in the window", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [
        {
          actions: [],
          changes: [hand({}), hand({ seqs: [19], undone: true, undoable: false })],
          more: false,
          names: NAMES,
        },
      ],
    },
  });
  await openLog(page, { chat: "Conversation", log: "Log" });
  await page.getByRole("button", { name: "Your changes" }).click();
  await page.setViewportSize({ width: 700, height: 860 });
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows.nth(0)).toContainText("Changed");
  await expect(rows.nth(0).getByRole("button", { name: /^Undo/ })).toBeInViewport({ ratio: 1 });
  await expect(rows.nth(1).getByText("(undone)")).toBeInViewport({ ratio: 1 });
});

test("DT-26: what Boni took away because its months were over says how many are kept, in words", async ({
  page,
}) => {
  const action = {
    ...AUDIT_DETAIL.action,
    by: "system",
    tool: "observations.expire",
    rule: "keep 3 months",
  };
  await openApp(page, "/?still", {
    agent: { ...AUDIT, "GET api/data/audit/actions/:seq": [{ ...AUDIT_DETAIL, action }] },
  });
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  await page.locator(".chat-tools").getByRole("button", { name: "Auditoría" }).click();
  await page.locator(".audit-tr:not(.audit-th)").first().click();
  const panel = page.locator(".audit-panel");
  await expect(panel.locator(".audit-title")).toHaveText("Quitó apuntes antiguos");
  await expect(panel).toContainText("Permitido · por guardar 3 meses");
});

test("task 312 · what an automation did is under its name, also one that is gone, with a filter of its own", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const by = "automation:a_01jcierre";
  const its = { by, kind: "create", fields: [], undoable: false };
  await openApp(page, "/?still", {
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [
        {
          actions: [],
          changes: [
            hand({ ...its, seqs: [24], name: "Cierre del mes" }),
            hand({ ...its, seqs: [23], by: "automation:a_01jpurgada" }),
            hand({}),
          ],
          more: false,
          names: NAMES,
        },
      ],
    },
  });
  await toAudit(page);
  const who = page.locator(".audit-tr:not(.audit-th) .audit-who");
  await expect(who).toHaveText([
    "Automatización · Cierre del mes",
    "Una automatización",
    "Tú · portatil",
  ]);
  await expect(page.getByRole("button", { name: /^Deshacer: / })).toHaveCount(1);
  await page.getByRole("radio", { name: "Automatizaciones" }).click();
  await expect(page.getByRole("radio", { name: "Automatizaciones" })).toBeChecked();
  expect((await requests(page, "GET api/data/audit/actions")).at(-1)).toContain(
    "who=automation%3A",
  );
  await page.screenshot({ path: `${SHOTS}/audit-automations.png` });
});

test("task 312 · refused, without network or with no answer, the automations' filter says it and shows them once asked again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AUDIT });
  await toAudit(page);
  const kind = (name: string) => page.getByRole("radio", { name, exact: true });
  const said = page.locator(".dash [role=alert]");
  const on = "GET api/data/audit/actions";
  for (const broken of [{ status: 500, error: "disk" }, {}, { cutAfter: 300 }]) {
    await fault(page, { on, ...broken });
    await kind("Automatizaciones").click();
    await expect(said).toBeVisible();
    await expect(kind("Automatizaciones")).toBeChecked();
    await fault(page, null);
    await kind("Todos").click();
    await expect(said).toHaveCount(0);
  }
});

test("task 312 · on a phone, in English: an automation's change is said by its name, whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = "Monthly closing of the invented accounts";
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      ...AUDIT,
      "GET api/data/audit/actions": [
        {
          actions: [],
          changes: [
            hand({ by: "automation:a_01jcierre", name, undoable: false }),
            hand({ seqs: [20], by: "automation:a_01jpurgada", undoable: false }),
          ],
          more: false,
          names: NAMES,
        },
      ],
    },
  });
  await page.locator(".m-tabs").getByRole("button", { name: "Boni" }).click();
  await page.locator(".m-top").getByRole("button", { name: "Conversations" }).click();
  await page.locator(".chat-drawer-foot").getByRole("button", { name: "Audit" }).click();
  await expect(page.getByRole("radio", { name: "Automations" })).toBeVisible();
  const who = page.locator(".audit-tr:not(.audit-th) .audit-who .audit-ellipsis");
  await expect(who).toHaveText([`Automation · ${name}`, "An automation"]);
  expect(await who.first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.screenshot({ path: `${SHOTS}/audit-automations-phone.png` });
});
