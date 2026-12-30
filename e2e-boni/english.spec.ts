import { expect, type Page, test } from "@playwright/test";
import { KEYS, translator } from "../apps/boni-web/src/i18n.ts";
import {
  CHOICES_AGENT,
  CHOICES_READING,
  EXTENSIONS,
  MODELS,
  MODELS_LIST,
} from "./agent-scenarios.ts";
import { BEFORE } from "./automations-kit.ts";
import { fault, openApp, openInTree, TEMPLATE } from "./fixtures.ts";
import { F, MOV } from "./money-records.ts";

/**
 * The app in English (task 221, problems 101, 134, 138, 297, 298 and 299): Boni's own names, dates, money and numbers
 * follow the app's language, also when it changes with the app open. What the user named stays as he wrote it.
 */

const AI = {
  "GET api/agent/models": [MODELS],
  "GET api/agent/models/list": [MODELS_LIST],
  "GET api/agent/models/choices": [CHOICES_AGENT],
  "GET api/agent/models/choices?kind=reading": [CHOICES_READING],
};
const BLOCKS = [
  {
    id: "b_total",
    type: "number",
    title: "Total",
    collection: MOV,
    measure: "sum",
    field: F.amount,
    period: "all",
  },
  { id: "b_tabla", type: "database", source: MOV, view: { layout: "table" } },
];
const PAGE = { id: "p", title: "Cuentas", icon: "", spec: { version: 1 as const, blocks: BLOCKS } };

/** Asked of the server and answered: «METHOD path body». */
const asked = (page: Page, start: string) =>
  page.evaluate(
    (s) =>
      ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
        b.startsWith(s),
      ),
    start,
  );
async function setLanguage(page: Page, settings: string, language: string) {
  await page.locator(".sidebar").getByRole("button", { name: settings }).click();
  await page
    .locator(".modal")
    .getByRole("tab", { name: /^(Apariencia|Appearance)$/ })
    .click();
  await page.locator(".modal").getByRole("button", { name: language, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal")).toHaveCount(0);
}

/** Names of the user's that Boni's texts have too: his home's button and chart, and his movements' columns and an account. */
const HOME = ["Apuntar gasto", "Gasto del mes"];
const COLUMNS = ["Fecha", "Importe", "Categoría", "Cuenta", "Banco"];
/** Every text of `i18n.ts` that is Spanish alone: said nowhere in English. */
const EN = new Set(KEYS.map((k) => translator("en")(k)));
const SPANISH = KEYS.map((k) => translator("es")(k)).filter(
  (s) => !EN.has(s) && !s.includes("{") && s.length > 3,
);
/** The app's Spanish texts seen on the screen: what it shows, its labels and its tooltips, but the user's names. */
const spanishOn = (page: Page, ...users: string[]) =>
  page.evaluate(
    (words) => {
      const known = new Set(words);
      const seen = new Set<string>();
      const look = (s: string | null) => {
        const x = (s ?? "").trim();
        if (known.has(x)) seen.add(x);
      };
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) look(walk.currentNode.nodeValue);
      for (const e of document.querySelectorAll("[aria-label], [title], [placeholder]"))
        for (const a of ["aria-label", "title", "placeholder"]) look(e.getAttribute(a));
      return [...seen];
    },
    SPANISH.filter((s) => !users.includes(s)),
  );

test("problems 138 and 299 · Boni's pages, collections, columns, options and blocks are named in English, and no cell shows an option's id", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    language: "en",
    pages: [TEMPLATE("uso-ia"), TEMPLATE("actividad"), TEMPLATE("registro")],
    agent: AI,
  });
  await openInTree(page, "AI usage");
  await expect(page.locator(".blk-number").first()).toContainText("AI spending");
  await expect(page.locator(".blk-number .kpi-value").first()).toHaveText(/^€\d[\d,]*\.\d\d$/);
  await expect(page.locator(".blk-number").first()).toContainText(
    /^AI spending€[\d.,]+[A-Z][a-z]+ \d{4}$/,
  );
  expect(await spanishOn(page)).toEqual([]);

  await openInTree(page, "Activity");
  await expect(page.locator(".blk-number").first()).toContainText(/Reads|Changes/);
  expect(await spanishOn(page)).toEqual([]);

  await openInTree(page, "Log");
  const table = page.locator(".db-table").first();
  await expect(table.locator("thead")).toContainText("Status");
  await expect(table.locator("tbody")).toContainText("Done");
  await expect(table.locator("tbody")).not.toContainText(/\bo_[a-z]_/);
  expect(await spanishOn(page)).toEqual([]);
});

test("problem 298 · a table's and a figure's dates and numbers are the language's, and change with it with no reload; the server is told", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { money: true, pages: [PAGE] });
  await openInTree(page, "Cuentas");
  const total = page.locator('[data-block="b_total"]');
  const table = page.locator('[data-block="b_tabla"] .db-table');
  await expect(total.locator(".kpi-value")).toHaveText(/^-?\d+\.\d{3},\d\d\s€$/);
  await expect(total).toContainText("Desde siempre");
  await expect(table.locator("tbody tr").first()).toContainText(/\d+ [a-z]{3,4} \d{4}/);
  await setLanguage(page, "Ajustes", "English");
  await expect(total.locator(".kpi-value")).toHaveText(/^-€\d+,\d{3}\.\d\d$/);
  await expect(total).toContainText("All time");
  await expect(table.locator("tbody tr").first()).toContainText(/\d+ [A-Z][a-z]{2,3} \d{4}/);
  await expect(table.locator("tbody tr").first()).not.toContainText(/\d+ [a-z]{3,4} \d{4}/);
  // The user's own page keeps its name.
  await expect(page.locator(".sidebar")).toContainText("Cuentas");
  await expect
    .poll(async () => (await asked(page, "PUT api/data/language")).at(-1))
    .toContain('"en"');
});

test("problem 298 · with the server refusing to be told the language, the app changes all the same", async ({
  page,
}) => {
  await openApp(page, "/?still", { money: true, pages: [PAGE] });
  await openInTree(page, "Cuentas");
  await fault(page, { on: "PUT api/data/language", status: 500, error: "disk" });
  await setLanguage(page, "Ajustes", "English");
  await expect(page.locator('[data-block="b_total"]')).toContainText("All time");
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("problem 101 · the month's budget is read as English writes it, and what cannot be read is said", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      ...AI,
      "PUT api/agent/models/budget": [{ ...MODELS, budget: { monthlyEur: 1250.5, warnAt: 0.8 } }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Settings" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Models" }).click();
  await page.getByRole("button", { name: "Change the budget" }).click();
  const month = page.locator(".modal").getByRole("textbox", { name: /€/ }).first();
  await month.fill("mucho");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".modal").getByText("Invalid number")).toBeVisible();
  expect(await asked(page, "PUT api/agent/models/budget")).toEqual([]);
  await month.fill("1,250.50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".modal .kpi").first()).toContainText("€1,250.50");
  // One way of writing money in the whole tab: the sign before, the point for the cents.
  await expect(page.locator(".modal .kpi-value").first()).toHaveText(/^€\d[\d,]*\.\d\d$/);
  await expect(page.locator(".modal .models-settings")).not.toContainText(/\d\s€/);
  expect((await asked(page, "PUT api/agent/models/budget")).at(-1)).toContain(
    '"monthlyEur":1250.5',
  );
  expect(await spanishOn(page, ...HOME)).toEqual([]);
});

test("problem 101 · the mail extension says its name and what it does in English", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    agent: { ...AI, "GET api/agent/extensions": [EXTENSIONS] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Automations" }).click();
  await page.locator(".flows-more").click();
  await page.getByRole("menuitem", { name: "Packages" }).click();
  await expect(page.locator(".modal").getByRole("checkbox", { name: "Mail" })).toBeChecked();
  await expect(page.locator(".modal")).toContainText("Brings in the mail of your mailbox");
  // One the user changed or made keeps its own words.
  await expect(page.locator(".modal")).toContainText("Plazos de los documentos");
  expect(await spanishOn(page, ...HOME)).toEqual([]);
});

test("problem 138 · «My data» has its columns and what they say in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en", pages: [PAGE] });
  await page.locator(".sidebar").getByRole("button", { name: "My data" }).click();
  await expect(page.locator(".db-table").first()).toBeVisible();
  await expect(page.locator(".db-table thead").first()).toContainText("Name");
  expect(await spanishOn(page, ...HOME)).toEqual([]);
});

test("problem 134 · «Aviso del presupuesto» reads as a person would say it: its name, its steps' names and its text, never code", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    language: "en",
    agent: BEFORE(),
    automations: [
      {
        id: "aviso-presupuesto",
        name: "Aviso del presupuesto",
        boni: true,
        steps: [
          {
            id: "trigger",
            name: "El gasto llega al aviso",
            type: "boni.spending",
            params: {},
            settings: {},
          },
          {
            id: "notify",
            name: "notify",
            type: "notify",
            params: { text: { expr: "{{ $('El gasto llega al aviso').first().notice }}" } },
            settings: {},
          },
        ],
        arrows: [{ from: { step: "trigger", output: "out" }, to: { step: "notify", input: "in" } }],
      },
    ],
  });
  await page.locator(".sidebar").getByRole("button", { name: "Automations", exact: true }).click();
  await page.locator(".db-table").getByText("Budget notice", { exact: true }).click();
  await expect(page.locator(".auto-card-name")).toHaveText([
    "Spending reaches the notice",
    "Notify",
  ]);
  const card = page.locator('.auto-card[data-step="notify"]');
  await expect(card).toContainText("Notice");
  await expect(card).not.toContainText("$");
  await expect(card).not.toContainText("{{");
  await card.click();
  await page.keyboard.press("Enter");
  await expect(page.locator(".auto-view-title input")).toHaveValue("Notify");
  expect(await spanishOn(page)).toEqual([]);
});

test("problem 297 · a block's widths and heights are said in English", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en", money: true, pages: [PAGE] });
  await openInTree(page, "Cuentas");
  const block = page.locator('[data-block="b_total"]');
  await block.click({ button: "right" });
  await page.getByRole("menuitem", { name: /^(Edit|Change|Modify)/ }).click();
  const panel = page.locator(".side-panel");
  await expect(panel).toBeVisible();
  expect(await spanishOn(page, ...COLUMNS)).toEqual([]);
});
