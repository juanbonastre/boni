import { expect, type Page, test } from "@playwright/test";
import { CARD_EVENT, MODELS, MODELS_LIST, RUNS } from "./agent-scenarios.ts";
import { ALL_DONE, arrow, step, testOf } from "./automation-data.ts";
import { BEFORE, list } from "./automations-kit.ts";
import {
  elsewhere,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * What is changed in a table, a chart, the settings, an automation, the Bandeja or a conversation is kept, or Boni says
 * why not (task 217; the numbers are the test campaign's problems). A page's text is kept-text.spec.ts's.
 */
const rows = (page: Page) => page.locator(".db-table tbody tr");
const head = (page: Page) => page.locator(".db-head");
const notice = (page: Page) => page.getByTestId("stale-notice");
async function books(page: Page, opts: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await openInTree(page, "Libros");
  await expect(rows(page)).toHaveCount(3);
}
const titles = async (page: Page) =>
  (
    (await elsewhere(page, "GET", "api/data/types/t_libro/rows")).body.rows as {
      values: Record<string, unknown>;
    }[]
  ).map((r) => r.values.f_titulo);
const book = async (page: Page, id = "r1") =>
  (await elsewhere(page, "GET", `api/data/rows/${id}`)).body.row.values as Record<string, unknown>;
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));

// ---------- tables ----------
test("problem 74 · what is typed after «Nuevo» is the new row's name, and one row is made", async ({
  page,
}) => {
  await books(page);
  await head(page).getByRole("button", { name: "Nuevo" }).click();
  await expect(
    page.locator(".db-table td.is-title textarea, .db-table td.is-title input"),
  ).toBeFocused();
  await page.keyboard.type("uno dos tres, cuatro", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).filter({ hasText: "uno dos tres, cuatro" })).toHaveCount(1);
  await expect.poll(() => titles(page)).toContain("uno dos tres, cuatro");
  expect(await requests(page, "POST api/data/types/t_libro/rows")).toHaveLength(1);
});

test("problem 74 · a new row that the view does not show opens on its page, on its name", async ({
  page,
}) => {
  await books(page);
  await head(page).getByRole("button", { name: "Buscar" }).click();
  await head(page).getByRole("textbox", { name: "Buscar" }).fill("ray");
  await expect(rows(page)).toHaveCount(1);
  await head(page).getByRole("button", { name: "Nuevo" }).click();
  await expect(page.locator(".row-doc .doc-title")).toBeFocused();
  await page.keyboard.type("El Aleph", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect.poll(() => titles(page)).toContain("El Aleph");
});

const VIEW = (id: string, name: string) => ({ id, name, layout: "table" });
test("problem 78 · what a «Control» was set to in another tab stays when this one writes in the page, and is seen here", async ({
  page,
}) => {
  const words = { id: "b_text", type: "text", text: "Resumen" };
  const month = { id: "b_mes", type: "control", name: "Mes", kind: "month", value: "2026-01" };
  const pages = [
    { id: "p_mes", title: "Resumen del mes", spec: { version: 1, blocks: [month, words] } },
  ] as FakePage[];
  const other = await page.context().newPage();
  for (const tab of [page, other]) {
    await tab.setViewportSize({ width: 1440, height: 900 });
    await openApp(tab, "/?still", { pages, sharedPages: true });
    await openInTree(tab, "Resumen del mes");
    await expect(tab.getByLabel("Mes", { exact: true })).toHaveValue("2026-01");
  }
  const kept = async () => JSON.stringify((await elsewhere(page, "GET", "api/pages/p_mes")).body);
  await other.bringToFront();
  await other.getByLabel("Mes", { exact: true }).fill("2026-02");
  await expect.poll(kept).toContain('"value":"2026-02"');
  await page.bringToFront();
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de Hugo", { delay: 10 });
  await expect.poll(kept).toContain("Resumen de Hugo");
  expect(await kept()).toContain('"value":"2026-02"');
  await expect(page.getByLabel("Mes", { exact: true })).toHaveValue("2026-02");
});

test("problem 89 · a view added in another tab stays when one is added here", async ({ page }) => {
  await books(page);
  await elsewhere(page, "PUT", "api/data/types/t_libro/row-ui", {
    views: [VIEW("v_tabla", "Tabla"), VIEW("v_otra", "De otra pestaña")],
  });
  await head(page).getByRole("button", { name: "Añadir vista" }).click();
  await page
    .getByRole("dialog", { name: "Añadir vista" })
    .getByRole("button", { name: "Tablero" })
    .click();
  await expect(head(page).getByRole("tab", { name: "Tablero" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Here too, without a reload.
  await expect(head(page).getByRole("tab", { name: "De otra pestaña" })).toBeVisible();
  const kept = await elsewhere(page, "PUT", "api/data/types/t_libro/row-ui", {});
  expect((kept.body.views as { name: string }[]).map((v) => v.name)).toEqual(
    expect.arrayContaining(["Tablero", "De otra pestaña"]),
  );
});

test("problem 89 · a view deleted while its save was on its way stays deleted", async ({
  page,
}) => {
  await books(page);
  // The server takes its time: the view is deleted before it answers.
  await page.evaluate(() => {
    const shell = (
      window as unknown as {
        boniDesktop: { request: (m: string, p: string, b?: unknown) => Promise<unknown> };
      }
    ).boniDesktop;
    const request = shell.request.bind(shell);
    shell.request = async (m, p, b) => {
      const answer = await request(m, p, b);
      if (m === "PUT" && p.endsWith("/row-ui")) await new Promise((done) => setTimeout(done, 900));
      return answer;
    };
  });
  await head(page).getByRole("button", { name: "Añadir vista" }).click();
  await page
    .getByRole("dialog", { name: "Añadir vista" })
    .getByRole("button", { name: "Tablero" })
    .click();
  await expect.poll(() => requests(page, "PUT api/data/types/t_libro/row-ui")).toHaveLength(1);
  await head(page).getByRole("tab", { name: "Tablero" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Eliminar vista" }).click();
  await expect.poll(() => requests(page, "PUT api/data/types/t_libro/row-ui")).toHaveLength(2);
  await expect(head(page).getByRole("tab", { name: "Tablero" })).toHaveCount(0);
  const kept = await elsewhere(page, "PUT", "api/data/types/t_libro/row-ui", {});
  expect((kept.body.views as { name: string }[]).map((v) => v.name)).toEqual(["Tabla"]);
});

test("problem 90 · a column deleted in another tab: what was typed in it is said and kept, and «Restaurar» brings the column back with it", async ({
  page,
}) => {
  await books(page);
  const cell = rows(page).first().locator("td").nth(3);
  await cell.locator(".db-cell").click();
  await page.locator("input.db-input").fill("712");
  await elsewhere(page, "DELETE", "api/data/types/t_libro/fields/f_paginas");
  await page.locator("input.db-input").press("Enter");
  await expect(notice(page)).toContainText("Columna borrada · Páginas: 712");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect.poll(async () => (await book(page)).f_paginas).toBe(712);
  await expect(page.locator(".db-table th", { hasText: "Páginas" })).toBeVisible();
});

test("problem 93 · an address that cannot be saved stays open on the row's page, saying why, never as if it were saved", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await elsewhere(page, "POST", "api/data/types/t_libro/fields", { name: "Web", type: "url" });
  await openInTree(page, "Libros");
  await rows(page).first().locator(".db-title-open").click();
  const toggle = page.locator(".row-doc .row-props-toggle").first();
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  const web = page
    .locator(".row-prop")
    .filter({ has: page.locator(".row-prop-name", { hasText: "Web" }) });
  await web.locator(".db-cell").click();
  await web.locator("input.db-input").fill("ejemplo sin enlace");
  await web.locator("input.db-input").press("Enter");
  await expect(web.locator("input.db-input")).toHaveValue("ejemplo sin enlace");
  await expect(web.locator("input.db-input")).toHaveAttribute("aria-invalid", "true");
  await expect(web.locator(".field-error, [role='alert']")).toBeVisible();
  expect(Object.values(await book(page))).not.toContain("ejemplo sin enlace");
});

test("problem 65 · a collection's name longer than its limit, pasted in «Mis datos», says so and is not cut", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  const name = page
    .locator(".my-data tbody")
    .getByRole("button", { name: "Nombre: Libros", exact: true });
  await name.dblclick();
  const naming = page.locator(".my-data tbody td.is-title input");
  await expect(naming).toBeFocused();
  await naming.press("Control+a");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const long = `${"n".repeat(79)}📚 y más`;
  await page.evaluate((t) => navigator.clipboard.writeText(t), long);
  await page.keyboard.press("Control+v");
  await naming.press("Enter");
  await expect(naming).toHaveValue(long);
  await expect(page.locator(".my-data tbody [role='alert']")).toContainText("80");
  expect(await requests(page, "PUT api/data/rows/sys_data_t_libro ")).toEqual([]);
});

test("problem 66 · a tag the model already has is said, not dropped in silence", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: { "GET api/agent/models": [MODELS], "GET api/agent/models/list": [MODELS_LIST] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await page.locator(".models-items .models-item").first().click();
  const tags = page.getByRole("region", { name: "Etiquetas" });
  await tags.getByRole("combobox", { name: "Etiqueta" }).fill("barato");
  await tags.getByRole("button", { name: "Añadir etiqueta" }).click();
  await expect(page.locator(".modal")).toContainText("Ya tiene la etiqueta «Barato»");
});

// ---------- charts ----------
test("problem 77 · a chart looked at as «Cifra» and put back in bars has its months, its detail and its line again", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  const card = page.locator(".doc-charts .chart-card", { hasText: "Gasto por mes" }).first();
  await card.hover();
  await card.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: /^Editar…/ }).click();
  const kind = (name: string) =>
    page.locator(".kind-icons").getByRole("radio", { name, exact: true });
  await kind("Barras").waitFor();
  const form = page.locator(".editor-form");
  const now = () =>
    form.evaluate((el) =>
      JSON.stringify(
        [...el.querySelectorAll<HTMLInputElement>("select, input")].map((x) =>
          x.type === "checkbox" ? x.checked : x.value,
        ),
      ),
    );
  const before = await now();
  await kind("Cifra").click();
  await kind("Barras horizontales").click();
  await kind("Barras").click();
  await expect.poll(now).toBe(before);
});

// ---------- settings ----------
test("problem 83 · a budget that cannot be read or is out of its limits says why, and what was typed stays", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/models": [MODELS],
      "GET api/agent/models/list": [MODELS_LIST],
      "PUT api/agent/models/budget": [{ ...MODELS, budget: { monthlyEur: 1250.5, warnAt: 0.8 } }],
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await page.locator(".modal").getByRole("tab", { name: "Modelos" }).click();
  await page.getByRole("button", { name: "Cambiar el presupuesto" }).click();
  const month = page.getByRole("textbox", { name: "Al mes (€)" });
  const save = page.getByRole("button", { name: "Guardar", exact: true });
  await month.fill("quince");
  await save.click();
  await expect(month).toHaveAttribute("aria-invalid", "true");
  await expect(month).toHaveValue("quince");
  await month.fill("-5");
  await save.click();
  await expect(month).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("textbox", { name: "Avisar al (%)" }).fill("180");
  await month.fill("1.250,50");
  await save.click();
  await expect(month).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".models-form .field-error")).toHaveCount(1);
  expect(await requests(page, "PUT api/agent/models/budget")).toEqual([]);
  await page.getByRole("textbox", { name: "Avisar al (%)" }).fill("80");
  await save.click();
  await expect
    .poll(() => requests(page, "PUT api/agent/models/budget"))
    .toEqual(['PUT api/agent/models/budget {"monthlyEur":1250.5,"warnAt":0.8,"usdToEur":0.9}']);
});

// ---------- the conversation ----------
const chat = (title: string) => ({ id: "k_1", title, model: "", last: 1761900000000 });
for (const [how, leave] of [
  ["a click elsewhere", (page: Page) => page.locator(".chat-composer textarea").click()],
  ["Tab", (page: Page) => page.keyboard.press("Tab")],
] as const)
  test(`problem 84 · a conversation's new name is saved by leaving it with ${how}, and Esc leaves the one it had`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", {
      agent: { "GET api/agent/conversations": [{ conversations: [chat("Hoy")] }] },
    });
    await page.getByRole("button", { name: /^Conversación/ }).click();
    const chats = page.locator(".chat-list");
    const rename = chats.getByRole("textbox", { name: "Cambiar el nombre" });
    await chats.locator(".chat-item").hover();
    await chats.getByRole("button", { name: "Cambiar el nombre" }).click();
    await rename.fill("Nada de esto");
    await rename.press("Escape");
    await expect(chats.locator(".chat-item")).toContainText("Hoy");
    await chats.locator(".chat-item").hover();
    await chats.getByRole("button", { name: "Cambiar el nombre" }).click();
    await rename.fill("Lista de lecturas");
    await leave(page);
    await expect(rename).toHaveCount(0);
    const sent = (await recorded(page)).requests.filter((r) => /conversations\/k_1/.test(r));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('"title":"Lista de lecturas"');
  });

test("problem 85 · «Deshacer lo que hizo» in the Registro looks at the Bandeja again: the proposal is back there; refused, it says so", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/runs": [RUNS],
      "POST api/agent/runs/:id/undo": [{ undone: 2 }],
      "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }],
    },
  });
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await page.getByRole("button", { name: "Registro", exact: true }).last().click();
  const undo = page
    .locator(".log-list li")
    .first()
    .getByRole("button", { name: "Deshacer lo que hizo" });
  await fault(page, { on: "POST api/agent/runs/", status: 500, error: "disk" });
  await undo.click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(undo).toBeVisible();
  await fault(page, null);
  const asked = (await requests(page, "GET api/agent/proposals")).length;
  await undo.click();
  await expect(page.locator(".toast")).toContainText("Deshecho (2 cambios)");
  await expect
    .poll(async () => (await requests(page, "GET api/agent/proposals")).length)
    .toBeGreaterThan(asked);
});

// ---------- automations ----------
const CITING = {
  id: "a_01jx8z3w5x7y9z1a3b5c7d9e1f",
  name: "Avisar de libros",
  updated: 1761950000000,
  steps: [
    step("s_inicio", "Disparado por el usuario", "manual"),
    step("s_01jbuscar", "Buscar filas en Libros", "collection", {
      action: "find",
      collection: "libros",
      limit: 10,
    }),
    step("s_01jcrear", "Crear filas en Libros", "collection", {
      action: "create",
      collection: "libros",
      fields: [{ field: "titulo", value: { expr: "Leer {{ $json.titulo }} pronto" } }],
    }),
  ],
  arrows: [arrow("s_inicio", "s_01jbuscar"), arrow("s_01jbuscar", "s_01jcrear")],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jcrear", x: 600, y: 0 },
  ],
};
/** An expression as its editor holds it: its text, and each chip as the citation it stands for. */
const exprOf = (page: Page) =>
  page
    .locator(".auto-view")
    .getByRole("textbox", { name: "Título" })
    .evaluate((el) => {
      const walk = (n: Node): string =>
        n.nodeType === Node.TEXT_NODE
          ? (n as Text).data.replace(/\u00a0/g, " ").replace(/\u200b/g, "")
          : ((n as HTMLElement).dataset?.src ?? [...n.childNodes].map(walk).join(""));
      return [...el.childNodes].map(walk).join("");
    });
async function openExpression(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { automations: [testOf(ALL_DONE, {}, CITING)], agent: BEFORE() });
  await (await list(page)).getByText(CITING.name, { exact: true }).click();
  await page.locator('.auto-card[data-step="s_01jcrear"]').dblclick();
  const editor = page.locator(".auto-view").getByRole("textbox", { name: "Título" });
  await expect(editor.locator(".auto-chip")).toHaveCount(1);
  return editor;
}

test("problem 86 · an expression cut and pasted keeps its citation", async ({ page }) => {
  const editor = await openExpression(page);
  await editor.click();
  await editor.press("Control+A");
  await editor.press("Control+X");
  await expect.poll(() => exprOf(page)).toBe("");
  await editor.press("Control+V");
  await expect.poll(() => exprOf(page)).toBe("Leer {{ $json.titulo }} pronto");
  await expect(editor.locator(".auto-chip")).toHaveCount(1);
  // Undo gives back what was before the paste, and before the cut.
  await editor.press("Control+Z");
  await expect.poll(() => exprOf(page)).toBe("");
  await editor.press("Control+Z");
  await expect.poll(() => exprOf(page)).toBe("Leer {{ $json.titulo }} pronto");
});

test("problem 87 · a click on a citation puts the caret beside it: what is typed then does not replace it", async ({
  page,
}) => {
  const editor = await openExpression(page);
  await editor.locator(".auto-chip").click();
  await page.keyboard.type("X");
  await expect
    .poll(() => exprOf(page))
    .toMatch(/^Leer (X\{\{ \$json\.titulo \}\}|\{\{ \$json\.titulo \}\}X) pronto$/);
});

// ---------- the Bandeja ----------
test("problem 88 · Back while correcting a proposal on the phone: what was written is there on coming back, until it is cancelled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 860 });
  await openApp(page, "/?still", {
    agenda: true,
    agent: { "GET api/agent/proposals": [{ proposals: [CARD_EVENT] }] },
  });
  const inbox = page.locator(".m-tabs").getByRole("button", { name: /^Bandeja/ });
  await inbox.click();
  const card = page.locator(".inbox-card").first();
  await card.getByRole("button", { name: "Corregir" }).click();
  const title = card.getByRole("textbox", { name: "Título" });
  const was = await title.inputValue();
  await title.fill("Un título distinto");
  await page.keyboard.press("Escape");
  await expect(page.locator(".m-large h1")).toHaveText("Inicio");
  await inbox.click();
  await expect(title).toHaveValue("Un título distinto");
  await card.getByRole("button", { name: "Deshacer cambios" }).click();
  await card.getByRole("button", { name: "Corregir" }).click();
  await expect(title).toHaveValue(was);
});

// ---------- the window's width ----------
const NOTES: FakePage[] = [
  {
    id: "p_notas",
    title: "Notas",
    spec: { version: 1, blocks: [{ id: "b1", type: "text", text: "Acta" }] },
  },
];
const text = (page: Page) => page.locator(".doc-blocks .blk-input").first();
test("problem 68 · narrowing the window while writing in a page keeps the page, the text and the caret, and so does widening it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openApp(page, "/?still", { pages: NOTES });
  await openInTree(page, "Notas");
  await text(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de hoy");
  await page.setViewportSize({ width: 600, height: 700 });
  await expect(page.locator(".m-app")).toBeVisible();
  await page.keyboard.type(" y de ayer");
  await expect(text(page)).toHaveText("Acta de hoy y de ayer");
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.locator(".app")).toBeVisible();
  await page.keyboard.type(", firmada");
  await expect(text(page)).toHaveText("Acta de hoy y de ayer, firmada");
  await expect
    .poll(async () => JSON.stringify((await elsewhere(page, "GET", "api/pages/p_notas")).body))
    .toContain("Acta de hoy y de ayer, firmada");
});

test("problem 68 · narrowing the window while writing to Boni keeps the conversation, on its screen and in its window", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await openApp(page, "/?still", { pages: NOTES });
  const box = page.locator(".chat-composer textarea");
  await page.getByRole("button", { name: /^Conversación/ }).click();
  await box.click();
  await page.keyboard.type("apunta el libro");
  for (const _ of ["ArrowLeft", "ArrowLeft"]) await page.keyboard.press("ArrowLeft");
  for (const [width, more] of [
    [600, "1"],
    [900, "2"],
  ] as const) {
    await page.setViewportSize({ width, height: 700 });
    await expect(page.locator(width < 640 ? ".m-app" : ".app")).toBeVisible();
    await page.keyboard.type(more);
  }
  await expect(box).toHaveValue("apunta el lib12ro");
  await box.fill("");
  // In Boni's window over a page: its conversation goes on, and the page is there again afterwards.
  await openInTree(page, "Notas");
  await page.keyboard.press("Control+e");
  await expect(page.locator(".boni-window")).toBeVisible();
  await box.click();
  await page.keyboard.type("y otro");
  await page.setViewportSize({ width: 600, height: 700 });
  await expect(page.locator(".m-app")).toBeVisible();
  await page.keyboard.type(" más");
  await expect(box).toHaveValue("y otro más");
  await page.setViewportSize({ width: 900, height: 700 });
  await expect(page.locator(".boni-window")).toBeVisible();
  await page.keyboard.type(" hoy");
  await expect(box).toHaveValue("y otro más hoy");
  await expect(text(page)).toHaveText("Acta");
});
