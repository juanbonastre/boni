import { expect, type Locator, type Page, test } from "@playwright/test";
import { openApp, openInTree } from "./fixtures.ts";

/**
 * The same order, search and numbers in a table on the computer, in the phone's list and in Boni's answers (task 309).
 * The cases of each are in `core/sameEverywhere.test.ts`; here, that each place on the screen uses them.
 */
const PLANS = {
  inTree: true,
  type: {
    id: "t_01m9plan",
    key: "plan",
    name: "Planes",
    titleField: "f_t",
    fields: [
      { id: "f_t", key: "titulo", name: "Título", type: "text" },
      { id: "f_c", key: "con", name: "Con", type: "text" },
      { id: "f_m", key: "materia", name: "Materia", type: "text" },
    ],
    rowUi: {
      open: false,
      hidden: [],
      views: [{ id: "v_uno", name: "Todo", layout: "table", group: "f_m" }],
    },
  },
  rows: [
    { id: "p1", values: { f_t: "Tema 10", f_c: "Luis", f_m: "Zoología" } },
    { id: "p2", values: { f_t: "Tema 2", f_c: "Luis", f_m: "Álgebra" } },
    { id: "p3", values: { f_t: "Cena de Navidad", f_c: "Ana", f_m: "biología" } },
  ],
};
const collections = [PLANS];
const v = (value: unknown) => ({ t: "v", value, integrity: "own", sensitivity: "public" });
const rec = (fields: Record<string, unknown>) => ({
  t: "rec",
  integrity: "own",
  fields: Object.fromEntries(Object.entries(fields).map(([k, x]) => [k, v(x)])),
});
const items = [
  rec({ que: "Pasos", cuanto: 2805 }),
  rec({ que: "Media", cuanto: 1234.5 }),
  rec({ que: "Viaje", cuanto: { amount: 1234.5, currency: "EUR" } }),
];
/** Grouped by a year: a name, which has no thousands. */
const years = [rec({ que: "Pasos", curso: 2026 })];
const FIGURES = {
  run: "r-figures",
  status: "done",
  replies: [
    { component: "text", data: { template: v("Has dado {a} pasos."), a: v(2805) } },
    { component: "number", data: { value: v(1234.5) } },
    { component: "table", data: { rows: { t: "list", integrity: "own", items } } },
    { component: "list", data: { items: { t: "list", integrity: "own", items } } },
    {
      component: "list",
      data: { items: { t: "list", integrity: "own", items: years }, group: v("curso") },
    },
  ],
  pending: null,
  proposals: [],
  notices: [],
  error: null,
};
async function answered(page: Page, box: string) {
  await page.getByRole("textbox", { name: box }).fill("¿cuánto llevo?");
  await page.getByRole("textbox", { name: box }).press("Enter");
  const answer = page.locator(".turn-answer").first();
  await expect(answer.locator(".reply-table")).toBeVisible();
  return answer;
}

test("task 309 · a table's groups go in the order of its rows, and its search takes the words in any order, in any cell", async ({
  page,
}) => {
  await openApp(page, "/?still", { collections });
  await openInTree(page, "Planes");
  const groups = page.locator(".db-group-head");
  await expect(groups).toHaveText([/^Álgebra/, /^biología/, /^Zoología/]);
  const head = page.locator(".db-head");
  await head.getByRole("button", { name: "Buscar" }).click();
  await head.getByRole("textbox", { name: "Buscar" }).fill("ana cena");
  await expect(groups).toHaveText([/^biología/]);
  await expect(page.locator(".db-table-wrap")).toContainText("Cena de Navidad");
  await expect(page.locator(".db-table-wrap")).not.toContainText("Tema 2");
});

test("task 309 · the conversations' search takes the words in any order", async ({ page }) => {
  const chat = (id: string, title: string) => ({ id, title, model: "", last: 1762900000000 });
  const conversations = [chat("k_1", "Cena de Navidad con Ana"), chat("k_2", "Ana y el huerto")];
  await openApp(page, "/?still", {
    agent: { "GET api/agent/conversations": [{ conversations }] },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const list = page.getByRole("navigation", { name: "Conversaciones" });
  await expect(list.locator(".chat-item")).toHaveCount(2);
  await list.getByRole("searchbox").fill("ana cena");
  await expect(list.locator(".chat-item")).toHaveText([/Cena de Navidad con Ana/]);
});

test("task 309 · Boni's answer writes its numbers and its amounts as the tables do", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [FIGURES] } });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const answer = await answered(page, "Escribe a Boni…");
  await expect(answer.locator(".reply-text")).toHaveText("Has dado 2.805 pasos.");
  await expect(answer.locator(".reply-figure")).toHaveText("1.234,5");
  await expect(answer.locator(".reply-table td:last-child")).toHaveText([
    "2.805",
    "1.234,5",
    "1.234,50 €",
  ]);
  await expect(answer.locator(".reply-group")).toHaveText("2026 · 1");
  await expect(answer.locator(".reply-list").first().locator("li")).toHaveText([
    "Pasos · 2.805",
    "Media · 1.234,5",
    "Viaje · 1.234,50 €",
  ]);
});

const books = [rec({ libro: "Rayuela", leido: 2026 }), rec({ libro: "Zama", leido: 1956 })];
const list = { t: "list", integrity: "own", items: books };
const YEARS = {
  ...FIGURES,
  replies: [
    { component: "text", data: { template: v("En {a} gastaste {b} €."), a: v(2026), b: v(2000) } },
    { component: "number", data: { value: v(1492), caption: v("Año de publicación") } },
    { component: "number", data: { value: v(2000), unit: v("€") } },
    { component: "table", data: { rows: list } },
    { component: "list", data: { items: list } },
  ],
};
const yearsAsYears = async (answer: Locator, text: string, amount: string) => {
  await expect(answer.locator(".reply-text")).toHaveText(text);
  await expect(answer.locator(".reply-figure")).toHaveText(["1492", amount]);
  await expect(answer.locator(".reply-table td:last-child")).toHaveText(["2026", "1956"]);
  await expect(answer.locator(".reply-list li")).toHaveText(["Rayuela · 2026", "Zama · 1956"]);
};
test("task 309 · a year in Boni's answer is written as a year, and an amount beside it as an amount", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { "POST api/agent/turn": [YEARS] } });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  const answer = await answered(page, "Escribe a Boni…");
  await yearsAsYears(answer, "En 2026 gastaste 2.000 €.", "2.000 €");
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("task 309 · the list has the same order and the same search", async ({ page }) => {
    await openApp(page, "/?still", { collections });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Planes" }).tap();
    const titles = page.locator(".m-swipe-row .m-item-title");
    await expect(titles).toHaveText(["Cena de Navidad", "Tema 2", "Tema 10"]);
    await page.getByRole("searchbox").fill("ana cena");
    await expect(titles).toHaveText(["Cena de Navidad"]);
  });

  test("task 309 · Boni's answer, in English: its numbers as English writes them", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: { "POST api/agent/turn": [FIGURES] },
      language: "en",
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const answer = await answered(page, "Write to Boni…");
    await expect(answer.locator(".reply-figure")).toHaveText("1,234.5");
    await expect(answer.locator(".reply-table td:last-child")).toHaveText([
      "2,805",
      "1,234.5",
      "€1,234.50",
    ]);
  });

  test("task 309 · a year, in English, is not «2,026» either", async ({ page }) => {
    await openApp(page, "/?still", {
      agent: { "POST api/agent/turn": [YEARS] },
      language: "en",
    });
    await page.locator(".m-tabs").getByRole("button", { name: /^Boni/ }).tap();
    const answer = await answered(page, "Write to Boni…");
    await yearsAsYears(answer, "En 2026 gastaste 2,000 €.", "2,000 €");
  });
});
