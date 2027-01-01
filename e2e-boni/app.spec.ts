import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { CARD_DETAILED } from "./agent-scenarios.ts";
import {
  addFilter,
  EXAMPLES,
  emit,
  fault,
  inFull,
  openApp,
  recorded,
  removeFilter,
  setLayout,
} from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const body = (request: string) => JSON.parse(request.split(" ").slice(2).join(" "));
const puts = async (page: Page, id: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(`PUT api/v1/charts/${id} `));
const card = (page: Page, title: string) => page.locator(".chart-card", { hasText: title }).first();

test("the window is laid out as Boni Calendar: sidebar, the start page's charts filling the window", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
  // The sidebar holds only what the user made: the conversation and the pages.
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await expect(page.locator(".sidebar .page-row.active")).toContainText("Gastos");
  await expect(page.locator(".sidebar")).not.toContainText("Tus gráficas");
  // As a Notion page: its name as its first line, the path in the top bar.
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await expect(page.locator(".topbar .crumbs")).toHaveText("Gastos");
  await page.screenshot({ path: `${SHOTS}/home.png` });

  // [ hides the sidebar, and the charts take its room
  await page.keyboard.press("[");
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await page.keyboard.press("[");
  await expect(page.locator(".sidebar")).toBeVisible();
});

test("a chart: values on hover, a detail on click, and on its own from its title", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const monthly = card(page, "Gasto por mes").locator(".chart");
  const box = (await monthly.boundingBox())!;
  await page.mouse.move(box.x + box.width - 30, box.y + box.height / 2);
  await expect(page.locator(".chart-tip")).toBeVisible();
  await expect(page.locator(".chart-tip-value")).toContainText("€");

  const ranking = card(page, "Gasto del mes");
  const r = (await ranking.locator(".chart").boundingBox())!;
  await page.mouse.click(r.x + r.width / 2, r.y + 20);
  await expect(ranking.getByRole("button", { name: "Volver" })).toBeVisible();
  expect(
    (await recorded(page)).requests.some((q) => q.includes("spending-by-category/data?drill=")),
  ).toBe(true);
  await ranking.getByRole("button", { name: "Volver" }).click();

  await page
    .getByRole("region", { name: "Comida fuera" })
    .getByRole("button", { name: "Comida fuera" })
    .click();
  await expect(page.locator(".chart-card.focus")).toBeVisible();
  await expect(page.locator(".title-name")).toHaveText("Comida fuera");
  await page.screenshot({ path: `${SHOTS}/chart.png` });
  await page.keyboard.press("Escape");
  await expect(page.locator(".doc-charts")).toBeVisible();
});

test("a chart's own controls on hover (like Notion): period, order, colour; saved, with Undo", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const monthly = card(page, "Gasto por mes");
  await expect(monthly.locator(".card-controls")).toBeHidden();
  await monthly.hover();
  await expect(monthly.locator(".card-controls")).toBeVisible();
  await monthly.getByRole("button", { name: "Periodo" }).click();
  await page.screenshot({ path: `${SHOTS}/controls-period.png` });
  await page.getByRole("menuitemradio", { name: "Últimos 6 meses" }).click();
  await monthly.hover();
  await expect(monthly.getByRole("button", { name: "Periodo" })).toContainText("Últimos 6 meses");
  expect(body((await puts(page, "monthly-spending"))[0]!).period).toEqual({
    kind: "last_months",
    months: 6,
  });
  await expect(page.locator(".toast")).toContainText("Gráfica cambiada");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(async () => (await puts(page, "monthly-spending")).length).toBe(2);
  expect(body((await puts(page, "monthly-spending"))[1]!).period).toEqual({
    kind: "last_months",
    months: 12,
  });

  // A narrow card (half the page) shows only the period and "…": its title stays in view.
  await monthly.hover();
  await expect(monthly.getByRole("button", { name: "Color" })).toBeHidden();
  await expect(monthly.getByRole("button", { name: "Más" })).toBeVisible();
  const wide = card(page, "Gasto del mes");
  await wide.hover();
  await wide.getByRole("button", { name: "Color" }).click();
  await page.getByRole("radio", { name: "Verde" }).click();
  await expect.poll(async () => (await puts(page, "spending-by-category")).length).toBe(1);
  expect(body((await puts(page, "spending-by-category"))[0]!).color).toBe("#4ade80");
});

test("filters from a chart's controls: edited in their box, saved once when it closes; one left with no value is not sent, as the server refuses it (task 237)", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const ranking = card(page, "Gasto del mes");
  await ranking.hover();
  await ranking.getByRole("button", { name: "Filtros" }).click();
  const filters = page.locator(".pop-box .filter");
  const add = async (name: string) => {
    await page.locator(".pop-box").getByRole("button", { name: "Añadir filtro" }).click();
    await page.getByRole("menuitem", { name }).click();
  };
  await add("Importe");
  await filters.first().locator("input").fill("20");
  await add("Cuenta");
  await expect(filters).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/controls-filters.png` });
  expect(await puts(page, "spending-by-category")).toHaveLength(0); // not yet
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await puts(page, "spending-by-category")).length).toBe(1);
  expect(body((await puts(page, "spending-by-category"))[0]!).filters).toMatchObject([
    { field: "amount", values: [20] },
  ]);
  await expect(ranking.locator(".ctl-badge")).toHaveText("1");
});

test("capture in the side panel, from the page's button: the charts stay in view; sent once, numbers as numbers", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await expect(panel).toBeVisible();
  await expect(page.locator(".doc-charts")).toBeVisible();
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(panel.locator(".field-error").first()).toHaveText("Obligatorio");
  await panel.getByLabel("Importe").fill("12,50");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill(JSON.parse(EXAMPLES["options-people.json"]!).options[0].label.slice(0, 3));
  await category.press("ArrowDown");
  await category.press("ArrowUp");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Ayer", exact: true }).click();
  await page.screenshot({ path: `${SHOTS}/capture.png` });
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast")).toBeVisible();
  await expect(panel).toHaveCount(0);
  const sent = (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions"));
  expect(sent).toHaveLength(1);
  const b = body(sent[0]!);
  expect(b.client_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(b.values.amount).toBe(12.5);
  expect(b.values).not.toHaveProperty("invited");
});

test("offline: the capture stays on the device and goes with the next tick", async ({ page }) => {
  await openApp(page, "/?still", { action: "offline" });
  await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
  const panel = page.locator(".side-panel");
  await panel.getByLabel("Importe").fill("3");
  const category = panel.locator(".field", { hasText: "Categor" }).locator("input");
  await category.fill("a");
  await category.press("Enter");
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(page.locator(".topbar .status").first()).toHaveText("1 sin enviar");
  await emit(page, { type: "tick", minute: 1 });
  await expect
    .poll(
      async () =>
        (await recorded(page)).requests.filter((r) => r.startsWith("POST api/v1/actions")).length,
    )
    .toBe(2);
});

test("the editor in the side panel: the card shows the preview; a new chart gets its own card", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const monthly = card(page, "Gasto por mes");
  await monthly.hover();
  await monthly.getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  const panel = page.locator(".side-panel");
  await expect(panel.getByRole("heading", { name: "Editar gráfica" })).toBeVisible();
  await expect(card(page, "Gasto por mes")).toHaveClass(/editing/);
  await panel.getByRole("radio", { name: /^L[ií]nea$/ }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some((r) => r.startsWith("POST api/v1/charts/preview")),
    )
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/editor.png` });
  // Notion's style options: a larger chart without data labels, the running total.
  await panel.getByRole("button", { name: "Más opciones de estilo" }).click();
  await panel.getByRole("button", { name: "Altura: Mediana" }).click();
  await panel.getByRole("menuitem", { name: "Grande", exact: true }).click();
  await panel.locator(".opt-row", { hasText: "Etiquetas de datos" }).locator("input").uncheck();
  await panel.locator(".opt-row", { hasText: "Acumulado" }).locator("input").check();
  await page.screenshot({ path: `${SHOTS}/editor-style.png` });
  await panel.getByRole("button", { name: "Guardar" }).click();
  await expect(page.locator(".toast")).toHaveText("Gráfica guardada");
  const saved = body((await puts(page, "monthly-spending"))[0]!);
  expect(saved.kind).toBe("line");
  expect(saved.style).toEqual({ height: "l", labels: false, cumulative: true });

  // A new chart from "/" on the page: saved, it takes that line's place.
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/gráfica para", { delay: 20 });
  await expect(page.locator(".slash-menu")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator(".chart-card.new")).toBeVisible();
  await panel.getByLabel("Colección").selectOption({ label: "Libros" });
  await panel.locator(".title-input").fill("Gasto en ocio (prueba)");
  await expect(page.locator(".chart-card.new .card-title")).toHaveText("Gasto en ocio (prueba)");
  await panel.getByRole("button", { name: "Crear gráfica" }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some((r) => r.startsWith("POST api/v1/charts {")),
    )
    .toBe(true);
  await expect(page.locator(".chart-card.new")).toHaveCount(0);
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/pages/gastos ") && r.includes('"chart":"nueva"'),
      ),
    )
    .toBe(true);
});

test("problems 111 and 190 · a chart deleted goes at once with its place in the page, and «Deshacer» or Ctrl+Z brings both back", async ({
  page,
}) => {
  await openApp(page, "/?still");
  const cards = page.locator(".doc-charts .chart-card");
  const sent = async (start: string) =>
    (await recorded(page)).requests.filter((r) => r.startsWith(start)).length;
  const remove = async () => {
    await card(page, "Comida fuera").hover();
    await card(page, "Comida fuera").getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Borrar" }).click();
    await expect(cards).toHaveCount(2);
    await expect(page.getByText("Esta gráfica ya no existe.")).toHaveCount(0);
  };
  await remove();
  // The server knows by now: a reload does not bring it back.
  await expect.poll(() => sent("DELETE api/v1/charts/")).toBe(1);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(cards).toHaveCount(3);
  await expect.poll(() => sent("POST api/v1/charts/restore")).toBe(1);
  await remove();
  await page.keyboard.press("Control+z");
  await expect(cards).toHaveCount(3);
  await expect.poll(() => sent("POST api/v1/charts/restore")).toBe(2);
});

test("a page made while the pages are still coming keeps the window and what is typed (task 36)", async ({
  page,
}) => {
  // The pages come slowly (a login, a reconnection to a busy server): the start page must not take the window.
  await openApp(page, "/?still", { slow: { path: "api/pages", ms: 1500 } });
  await page.locator(".sidebar").getByRole("button", { name: "Nueva página" }).click();
  await expect(page.locator(".doc-title")).toBeFocused();
  await page.keyboard.type("Mi agenda", { delay: 50 });
  // Past the moment the list arrives: still the new page, with its whole name.
  await page.waitForTimeout(1800);
  await page.keyboard.type(" nueva", { delay: 20 });
  await expect(page.locator(".doc-title")).toHaveValue("Mi agenda nueva");
  await expect(page.locator(".doc-title")).toBeFocused();
  await expect(page.locator(".sidebar .page-row.active")).toContainText("Mi agenda nueva");
});

test('pages as Notion\'s: made from the sidebar, written in place, blocks by "/", moved and deleted', async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
  // A new page opens at once, untitled, with the caret in its name.
  await page.getByRole("button", { name: "Nueva página" }).click();
  await expect(page.locator(".sidebar .page-row")).toHaveCount(2);
  await expect(page.locator(".doc-title")).toBeFocused();
  await page.keyboard.type("Docencia", { delay: 20 });
  await expect(page.locator(".sidebar .page-row.active")).toContainText("Docencia");
  // An icon, from "Add icon" over the name: it shows there and in the sidebar.
  await page.locator(".doc-title").hover();
  await page.getByRole("button", { name: "Añadir icono" }).click();
  await page.getByRole("button", { name: "📚" }).click();
  await expect(page.locator(".doc-icon")).toHaveText("📚");
  await expect(page.locator(".sidebar .page-row.active .page-icon")).toHaveText("📚");
  await page.locator(".doc-title").click();
  await page.keyboard.press("End");
  // Enter goes to the first line; "# " makes it a heading, Enter the next line, "/" the block menu.
  await page.keyboard.press("Enter");
  await page.keyboard.type("# Este curso", { delay: 20 });
  await expect(page.locator(".blk-h1 .blk-input")).toHaveText("Este curso");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Exámenes", { delay: 20 });
  await expect(page.locator(".blk-bullet .blk-mark")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // an empty list item ends the list
  await page.keyboard.type("/comida", { delay: 20 });
  await expect(page.locator(".slash-menu")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/page-slash.png` });
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/page-doc.png` });
  // The chart's handle: moved to the top. The heading's: deleted (Undo in the toast).
  const chart = page.locator(".blk-chart").first();
  await chart.hover();
  await chart.getByRole("button", { name: "Mover o modificar: Gráfica" }).click();
  await page.screenshot({ path: `${SHOTS}/page-handle.png` });
  await page.getByRole("menuitem", { name: "Subir" }).click();
  await chart.hover();
  await chart.getByRole("button", { name: "Mover o modificar: Gráfica" }).click();
  await page.getByRole("menuitem", { name: "Subir" }).click();
  const heading = page.locator(".blk-h1");
  await heading.hover();
  await heading.getByRole("button", { name: "Mover o modificar: Título 1" }).click();
  await page.getByRole("menuitem", { name: "Borrar" }).click();
  await expect(page.locator(".blk-h1")).toHaveCount(0);
  await expect(page.locator(".toast")).toContainText("Bloque borrado");
  // Sent together a moment later.
  await expect
    .poll(async () => {
      const saved = (await recorded(page)).requests.filter((r) =>
        r.startsWith("PUT api/pages/p1 "),
      );
      const last = saved[saved.length - 1];
      return last ? body(last).spec?.blocks?.map((b: { type: string }) => b.type) : null;
    })
    .toEqual(["chart", "bullet", "text"]);
  // Deleted from its menu in the sidebar: to the start page, and Undo brings it back.
  const row = page.locator(".sidebar .page-row", { hasText: "Docencia" });
  await row.hover();
  await row.getByRole("button", { name: /^Más opciones/ }).click();
  await page.getByRole("menuitem", { name: "Borrar página" }).click();
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".sidebar .page-row")).toHaveCount(2);
  await expect(page.locator(".doc-title")).toHaveValue("Docencia");
});

test("Notion's blocks: lists, toggles, code; Tab nests, a closed toggle folds, Ctrl+Z undoes", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: [] });
  await page.locator(".welcome").getByRole("button", { name: "Nueva página" }).click();
  await page.keyboard.type("Apuntes", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. Uno", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dos", { delay: 15 });
  await expect(page.locator(".blk-mark.num")).toHaveText(["1.", "2."]);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter"); // an empty item ends the list
  await page.keyboard.type("> Más", { delay: 15 });
  await expect(page.locator(".blk-fold")).toHaveCount(1);
  await page.keyboard.press("Enter"); // the next line goes inside the toggle
  await page.keyboard.type("Dentro", { delay: 15 });
  await expect(page.locator('.blk[style*="margin-inline-start"] .blk-input')).toHaveText("Dentro");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("```", { delay: 15 });
  await page.keyboard.type("a = 1", { delay: 15 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("b = 2", { delay: 15 });
  await expect.poll(() => page.locator(".blk-code .blk-input").textContent()).toBe("a = 1\nb = 2");
  // Ctrl+Z takes back the last change (the code typed in one go), Ctrl+Shift+Z brings it again.
  await page.keyboard.press("Control+z");
  await expect.poll(() => page.locator(".blk-code .blk-input").textContent()).toBe("");
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => page.locator(".blk-code .blk-input").textContent()).toBe("a = 1\nb = 2");
  await page.screenshot({ path: `${SHOTS}/page-blocks.png` });
  // A closed toggle hides what is inside it.
  const lines = page.locator(".doc-blocks .blk-input");
  const before = await lines.count();
  await page.locator(".blk-fold").click();
  await expect(lines).toHaveCount(before - 1);
  await page.locator(".blk-fold").click();
  await expect(lines).toHaveCount(before);
});

test("Ctrl+K offers actions first, each run as its control runs it (F10)", async ({ page }) => {
  await openApp(page, "/?still", {
    pages: [{ id: "gastos", title: "Gastos", spec: { version: 1, blocks: [] } }],
  });
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("bandeja", { delay: 15 });
  await expect(page.locator(".find-row").first()).toHaveAttribute(
    "data-boni-action",
    "inbox.pending",
  );
  await page.keyboard.press("Enter");
  await expect(page.locator(".inbox-panel")).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("nueva pág", { delay: 15 });
  await expect(page.locator(".find-row").first()).toHaveAttribute(
    "data-boni-action",
    "pages.create",
  );
  await page.keyboard.press("Enter");
  await expect(page.locator(".find-box")).toHaveCount(0);
  await expect(page.locator(".sidebar .page-row")).toHaveCount(2);
});

test('Ctrl+K finds a page; duplicate, subpage from "/", the trash restores', async ({ page }) => {
  await openApp(page, "/?still", {
    pages: [
      { id: "gastos", title: "Gastos", spec: { version: 1, blocks: [] } },
      { id: "docencia", title: "Docencia", spec: { version: 1, blocks: [] } },
    ],
  });
  await expect(page.locator(".sidebar .page-row")).toHaveCount(2);
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
  await page.keyboard.type("doc", { delay: 15 });
  // The page, then the collection whose name starts the same (task 221, 278).
  await expect(page.locator(".find-row .find-name")).toHaveText(["Docencia", "Documentos"]);
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-title")).toHaveValue("Docencia");
  // "/página" makes a subpage, linked from here, and opens it with the caret in its name.
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/pági", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".doc-title")).toBeFocused();
  await page.keyboard.type("Exámenes", { delay: 15 });
  await expect(page.locator(".topbar .crumbs")).toContainText("Docencia");
  await page.locator(".topbar .crumb", { hasText: "Docencia" }).click();
  await expect(page.locator(".doc-page-link")).toContainText("Exámenes");
  // Duplicate from the top bar's menu.
  await page.locator(".topbar").getByRole("button", { name: "Más opciones" }).click();
  await page.getByRole("menuitem", { name: "Duplicar" }).click();
  await expect(page.locator(".doc-title")).toHaveValue("Docencia (1)");
  // Delete it, then bring it back from the trash.
  await page.locator(".topbar").getByRole("button", { name: "Más opciones" }).click();
  await page.getByRole("menuitem", { name: "Borrar página" }).click();
  await page.getByRole("button", { name: "Papelera" }).click();
  await expect(page.locator(".find-box")).toContainText("Docencia (1)");
  await page.getByRole("button", { name: "Restaurar" }).click();
  await expect(page.locator(".toast")).toContainText("Página restaurada");
  await expect(page.locator(".sidebar .page-row", { hasText: "Docencia (1)" })).toHaveCount(1);
});

test("Ctrl+K finds records of every collection by words anywhere in the title, the wait shown where they come (task 169)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: [{ id: "docencia", title: "Docencia", spec: { version: 1, blocks: [] } }],
    titled: [
      {
        id: "e_01m8ejemploreunion0000000000",
        type: "t_evento",
        collection: "Eventos",
        title: "Reunión TFG (Ana María Ejemplo Pérez)",
        updated: Date.UTC(2026, 10, 20, 9),
      },
      {
        id: "e_01m8ejemplocorreo00000000000",
        type: "t_correo",
        collection: "Correos",
        // A subject written by someone else: painted as text, never as HTML.
        title: '<img src=x onerror="window.__xss=1">Actas de ana ejemplo',
        updated: Date.UTC(2026, 10, 21, 9),
      },
    ],
    searchMs: 700,
  });
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
  // A person's pace: about 120 ms a key; the records are asked for once the typing pauses.
  await page.keyboard.type("ejemplo ana", { delay: 120 });
  await expect(page.locator(".find-loading")).toBeVisible();
  await expect(page.locator(".find-none")).toHaveCount(0);
  const row = page.locator(".find-row", { hasText: "Reunión TFG (Ana María Ejemplo Pérez)" });
  await expect(row).toBeVisible();
  await expect(row).toContainText("Eventos");
  const mail = page.locator(".find-row", { hasText: "Actas de ana ejemplo" });
  await expect(mail).toContainText('<img src=x onerror="window.__xss=1">');
  await expect(mail.locator("img")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  await expect(page.locator(".find-loading")).toHaveCount(0);
  // Accents and case aside; with the words in the title first, then a book with them only in its text.
  await page.locator(".find-input input").fill("");
  await page.keyboard.type("RAYUELA nucleo", { delay: 120 });
  await expect(page.locator(".find-none")).toBeVisible();
  await page.locator(".find-input input").fill("");
  await page.keyboard.type("nucleo", { delay: 120 });
  await expect(page.locator(".find-row", { hasText: "Rayuela" })).toBeVisible();
  await page.locator(".find-input input").fill("");
  await page.keyboard.type("paramo", { delay: 120 });
  await expect(page.locator(".find-row").first()).toContainText("Pedro Páramo");
  await page.keyboard.press("Enter");
  await expect(page.locator(".find-box")).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue("Pedro Páramo");
});

test("a collection as a Notion database: table, board, calendar; cells edited in place", async ({
  page,
}) => {
  // Its own hour, far from midnight: a row dated today must still be today's when the calendar shows it.
  await page.clock.install({ time: new Date("2026-12-22T10:00:00+01:00") });
  await openApp(page, "/?still", {
    pages: [{ id: "lect", title: "Lecturas", spec: { version: 1, blocks: [] } }],
  });
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/libros", { delay: 15 });
  await expect(page.locator(".slash-menu")).toContainText("Libros");
  await page.keyboard.press("Enter");
  const db = page.locator(".db");
  await expect(db.locator(".db-table tbody tr")).toHaveCount(3);
  // A title renamed where it is, with a double click (a click opens its row).
  await db.getByRole("button", { name: "Título: Pedro Páramo", exact: true }).dblclick();
  // The cell's input takes the focus a frame later: on a slow machine, keys pressed before went elsewhere and the
  // selected title was replaced (the picker below then found no «pedro»).
  await expect(db.getByRole("textbox", { name: "Título" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.type(" (relectura)", { delay: 15 });
  await page.keyboard.press("Enter");
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/data/rows/r3 ") && r.includes("relectura"),
      ),
    )
    .toBe(true);
  // A select chosen from its coloured options.
  await db.locator("tr", { hasText: "Rayuela" }).getByRole("button", { name: "Estado" }).click();
  await page.getByRole("menuitemradio", { name: "Leído" }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/data/rows/r1 ") && r.includes('"f_estado":"o_leido"'),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/db-table.png` });
  // The board groups by the select; a card dragged to another column changes it.
  await setLayout(page, db, "Tablero");
  await expect(db.locator(".db-column")).toHaveCount(3);
  // By its title: Rayuela's card names Ficciones too, as what it relates to.
  await db
    .locator(".db-card", { has: page.locator(".db-card-title", { hasText: "Ficciones" }) })
    .dragTo(db.locator(".db-column", { hasText: "Pendiente" }));
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/data/rows/r2 ") && r.includes('"f_estado":"o_pendiente"'),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/db-board.png` });
  // A row opened as a page: its properties and its text, saved by itself.
  await setLayout(page, db, "Tabla");
  const rayuela = db.getByRole("button", { name: "Título: Rayuela", exact: true });
  await rayuela.click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  // The properties start unfolded; folded, the collection remembers it.
  await expect(page.locator(".row-prop")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Ocultar propiedades" })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await page.getByRole("button", { name: "Ocultar propiedades" }).click();
  await expect(page.locator(".row-prop")).toHaveCount(0);
  const fold = page.getByRole("button", { name: "5 propiedades" });
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await fold.click();
  await expect(page.locator(".row-prop")).toHaveCount(5);
  // A relation is edited with its picker: the collection's rows by title, filtered as one types.
  const related = page.locator(".row-prop", { hasText: "Relacionado" });
  await expect(related).toContainText("Ficciones");
  await related
    .getByRole("button", { name: "Relacionado: Ficciones", exact: true })
    .locator("> svg")
    .click();
  await page.getByRole("textbox", { name: "Buscar por título" }).fill("pedro");
  await expect(page.getByRole("menuitemcheckbox")).toHaveCount(1);
  await page.getByRole("menuitemcheckbox", { name: "Pedro Páramo" }).click();
  await page.keyboard.press("Escape");
  await expect(related).toContainText("Ficciones, Pedro Páramo");
  expect(
    (await recorded(page)).requests.some((r) =>
      // With what it had (task 211): the server never writes it over a newer change.
      r.startsWith(
        'PUT api/data/rows/r1 {"values":{"f_relacionado":["r2","r3"]},"was":{"f_relacionado":[["r2"]]}}',
      ),
    ),
  ).toBe(true);
  // One property hidden with its eye (on hover); it waits under "1 oculta" and comes back the same way.
  await page.locator(".row-prop", { hasText: "Páginas" }).hover();
  await page.getByRole("button", { name: "Ocultar «Páginas»" }).click();
  await expect(page.locator(".row-prop:not(.row-prop-hidden)")).toHaveCount(4);
  await page.getByRole("button", { name: "1 oculta" }).click();
  await expect(page.locator(".row-prop-hidden")).toContainText("Páginas");
  await page.screenshot({ path: `${SHOTS}/db-row-hidden.png` });
  await page.locator(".row-prop-hidden").hover();
  await page.getByRole("button", { name: "Mostrar «Páginas»" }).click();
  await expect(page.locator(".row-prop:not(.row-prop-hidden)")).toHaveCount(5);
  expect(
    (await recorded(page)).requests.some((r) => r.startsWith("PUT api/data/types/t_libro/row-ui")),
  ).toBe(true);
  await page.locator(".row-doc .doc-tail").click();
  await page.keyboard.type("Releer el capítulo 7.", { delay: 15 });
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) =>
          (r.startsWith("PUT api/data/rows/r1 ") && r.includes("cap\u00edtulo 7")) ||
          r.includes("capítulo 7"),
      ),
    )
    .toBe(true);
  await page.screenshot({ path: `${SHOTS}/db-row.png` });
  // Beside its table it is closed; in full, its page is a step above.
  await page.locator(".row-side").getByRole("button", { name: "Cerrar" }).click();
  await rayuela.click();
  await expect(page.locator(".row-prop")).toHaveCount(5); // still unfolded for this collection
  await page.getByRole("button", { name: "Ocultar propiedades" }).click();
  await expect(page.locator(".row-prop")).toHaveCount(0);
  await inFull(page);
  await page.locator(".topbar .crumb", { hasText: "Lecturas" }).click();
  // Notion's filter: only what matches every rule.
  await addFilter(page, db, "Estado", "Leído");
  await expect(db.locator(".db-table tbody tr")).toHaveCount(1);
  await expect(db.locator(".db-bar .db-chip.on")).toHaveText("Estado es Leído");
  await removeFilter(page, db, "Estado es Leído");
  await expect(db.locator(".db-table tbody tr")).toHaveCount(3);
  await expect(db.locator(".db-bar")).toHaveCount(0);
  // The calendar places a row by its date (Ficciones ended today), by month or by week.
  await setLayout(page, db, "Calendario");
  await expect(db.locator(".db-cal-day.today")).toContainText("Ficciones");
  await db.getByRole("radio", { name: "Semana" }).click();
  await expect(db.locator(".db-cal-grid.week .db-cal-day")).toHaveCount(7);
  await expect(db.locator(".db-cal-day.today")).toContainText("Ficciones");
  await page.screenshot({ path: `${SHOTS}/db-week.png` });
  // The layout is the page's: saved with it.
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some(
        (r) => r.startsWith("PUT api/pages/lect ") && r.includes('"layout":"calendar"'),
      ),
    )
    .toBe(true);
});

test("no pages: a welcome, nothing fixed; the first page from there", async ({ page }) => {
  await openApp(page, "/?still", { pages: [] });
  await expect(page.locator(".welcome")).toContainText("Te damos la bienvenida a Boni");
  await expect(page.locator(".chart-card")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Apuntar gasto" })).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/welcome.png` });
  await page.locator(".welcome").getByRole("button", { name: "Nueva página" }).click();
  await expect(page.locator(".sidebar .page-row")).toHaveCount(1);
  await expect(page.locator(".doc-title")).toBeFocused();
});

test("this computer's widgets, in Settings → Desktop: hidden here, added", async ({ page }) => {
  await openApp(page, "/?still");
  await page.getByRole("button", { name: "Ajustes" }).click();
  await page.getByRole("tab", { name: "Escritorio" }).click();
  const widget = page.locator(".widget-list .chart-row").first();
  await widget.getByRole("button", { name: /^Ocultar en este equipo/ }).click();
  expect(
    (await recorded(page)).calls.some((c) =>
      c.includes('"widgetHidden":{"id":"w-spending-by-category","hidden":true}'),
    ),
  ).toBe(true);
  await expect(widget).toHaveClass(/off/);
  await page.getByRole("button", { name: "Añadir widget" }).click();
  await page.getByRole("menuitem", { name: "Comida fuera" }).click();
  await expect
    .poll(async () =>
      (await recorded(page)).requests.some((r) => r.startsWith("POST api/v1/widgets")),
    )
    .toBe(true);
});

test("account as Boni Calendar's: log in with user and device; an old token asks to", async ({
  page,
}) => {
  await openApp(page, "/?still", { legacy: true });
  await expect(page.getByRole("button", { name: "Entra con tu usuario" })).toBeVisible();
  await page.getByRole("button", { name: "Entra con tu usuario" }).click();
  const modal = page.locator(".modal");
  await expect(modal.locator(".notice")).toContainText("token de los primeros clientes");
  await expect(modal.getByLabel("Nombre de este equipo")).toHaveValue("portatil");
  await modal.getByLabel("Usuario").fill("ejemplo");
  await modal.getByLabel("Contraseña").fill("no-es-la-buena");
  await modal.getByRole("button", { name: "Entrar" }).click();
  await expect(modal.locator(".form-error")).toHaveText("Usuario o contraseña incorrectos");
  await modal.getByLabel("Contraseña").fill("una-contrasena-larga");
  await modal.getByRole("button", { name: "Entrar" }).click();
  // In, the window goes (task 384); opened again, it says who is in.
  await expect(modal).toHaveCount(0);
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await expect(modal).toContainText("Conectado como ejemplo · portatil");
  await page.screenshot({ path: `${SHOTS}/settings.png` });
  expect((await recorded(page)).calls).toContain(
    "login https://boni.example.ts.net ejemplo portatil",
  );
  await modal.getByRole("tab", { name: "Apariencia" }).click();
  await modal.getByRole("button", { name: "Claro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Entra con tu usuario" })).toHaveCount(0);
});

test("first start: the app asks for the server", async ({ page }) => {
  await openApp(page, "/?still", { configured: false });
  await expect(page.getByText("Configura el servidor de Boni para empezar.")).toBeVisible();
  await page.getByRole("button", { name: "Configurar servidor" }).click();
  await expect(page.locator(".modal").getByLabel("Dirección del servidor")).toBeVisible();
});

test("a desktop widget: interactive, its controls on hover, dragged and resized, its own menu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  await expect(page.locator(".widget .card-title")).toHaveText("Gasto por mes");
  await page.screenshot({ path: `${SHOTS}/widget.png`, omitBackground: true });
  const chart = (await page.locator(".chart").boundingBox())!;
  await page.mouse.move(chart.x + chart.width - 20, chart.y + chart.height / 2);
  await expect(page.locator(".chart-tip")).toBeVisible();
  // compact controls: the period and the menu only
  await expect(page.locator(".card-controls .ctl")).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/widget-hover.png`, omitBackground: true });
  // drag from the title (outside the controls)
  const title = (await page.locator(".card-sub").boundingBox())!;
  await page.mouse.move(title.x + 10, title.y + 5);
  await page.mouse.down();
  await page.mouse.move(title.x + 40, title.y + 25, { steps: 4 });
  await page.mouse.up();
  let calls = (await recorded(page)).calls;
  expect(calls).toContain("dragStart move");
  expect(calls).toContain("dragEnd");
  await page.mouse.move(366, 246);
  await page.mouse.down();
  await page.mouse.move(340, 230, { steps: 3 });
  await page.mouse.up();
  calls = (await recorded(page)).calls;
  expect(calls).toContain("dragStart resize");
  // right click: the widget's menu, inside the small window
  await page.mouse.click(190, 150, { button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveCount(5);
  const m = (await menu.boundingBox())!;
  expect(m.x + m.width).toBeLessThanOrEqual(380);
  expect(m.y + m.height).toBeLessThanOrEqual(260);
  await menu.getByRole("menuitem", { name: "Editar en Boni" }).click();
  expect((await recorded(page)).calls).toContain("openMain edit:monthly-spending");
});

/** The invented charts are of 12 October 2026: from another year, a date is written with its own. */
const SAME_YEAR = new Date("2026-12-22T10:00:00+01:00");

test("a widget without network shows the last saved data", async ({ page }) => {
  await page.clock.setFixedTime(SAME_YEAR);
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-eating-out&chart=eating-out&still", {
    offline: true,
    files: { "chart-eating-out.json": EXAMPLES["chart-eating-out.json"]! },
  });
  await expect(page.locator(".card-title")).toHaveText("Comida fuera");
  await expect(page.locator(".card-note")).toHaveText("Sin conexión · datos del 12 oct, 18:30");
});

test("the money changing again and again does not reload the whole window each time (A-63, task 317)", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
  const asked = async () =>
    (await recorded(page)).requests.filter((r) => /^GET api\/v1\/charts\/[^/]+\/data/.test(r))
      .length;
  const before = await asked();
  await emit(page, { type: "changed", what: "data" });
  await expect.poll(asked).toBe(before + 3);
  for (let i = 0; i < 5; i++) await emit(page, { type: "changed", what: "data" });
  await page.waitForTimeout(500);
  expect(await asked()).toBe(before + 3);
});

test("in English, on a phone-sized window, an old chart and a deleted one say so (task 317)", async ({
  page,
}) => {
  await page.clock.setFixedTime(SAME_YEAR);
  await page.setViewportSize({ width: 360, height: 220 });
  await openApp(page, "/?widget=w-eating-out&chart=eating-out&still", { language: "en" });
  await expect(page.locator(".widget .card-total")).toBeVisible();
  await fault(page, { on: "GET api/v1/charts/eating-out/data" });
  await emit(page, { type: "changed", what: "data" });
  const note = page.locator(".card-note");
  await expect(note).toHaveText(/^Offline · data from \w+ \w+, 18:30$/);
  const box = (await note.boundingBox())!;
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  await fault(page, { on: "GET api/v1/charts/eating-out/data", status: 404 });
  await emit(page, { type: "changed", what: "data" });
  await expect(page.locator(".widget")).toContainText("This chart no longer exists");
});

test("a widget whose server fails says so and since when its numbers are; of a deleted chart it shows none (task 317)", async ({
  page,
}) => {
  await page.clock.setFixedTime(SAME_YEAR);
  await page.setViewportSize({ width: 220, height: 150 });
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  const total = page.locator(".widget .card-total");
  await expect(total).toBeVisible();
  await expect(page.locator(".card-note")).toHaveCount(0);
  await fault(page, { on: "GET api/v1/charts/monthly-spending/data", status: 500 });
  await emit(page, { type: "changed", what: "data" });
  const note = page.locator(".card-note");
  await expect(note).toHaveText("No se ha podido actualizar · datos del 12 oct, 18:30");
  await expect(total).toBeVisible();
  // One this small has a line for it: since when its numbers are.
  await expect(note.locator(".why")).toBeHidden();
  expect((await note.boundingBox())!.height).toBeLessThan(20);
  // Nor are the amounts of its axis written one over another.
  const amounts = await page
    .locator(".widget .chart text[text-anchor=end]")
    .evaluateAll((all) => all.map((x) => x.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
  amounts.sort((a, b) => a[0]! - b[0]!);
  for (const [i, a] of amounts.entries())
    if (i) expect(a[0]).toBeGreaterThan((amounts[i - 1]![0]! + amounts[i - 1]![1]!) / 2);
  await page.screenshot({ path: `${SHOTS}/widget-old.png`, omitBackground: true });
  await fault(page, { on: "GET api/v1/charts/monthly-spending/data", status: 404 });
  await emit(page, { type: "changed", what: "data" });
  await expect(page.locator(".widget")).toContainText("Esta gráfica ya no existe");
  await expect(total).toHaveCount(0);
});

test("a widget nobody touches asks again on a new day, and after an answer that did not come (task 317)", async ({
  page,
}) => {
  await page.clock.install({ time: new Date("2026-12-22T23:50:00+01:00") });
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  await expect(page.locator(".widget .card-total")).toBeVisible();
  const asked = async () =>
    (await recorded(page)).requests.filter((r) =>
      r.startsWith("GET api/v1/charts/monthly-spending/data"),
    ).length;
  const before = await asked();
  await page.clock.runFor(5 * 60_000);
  expect(await asked()).toBe(before);
  await page.clock.runFor(6 * 60_000);
  await expect.poll(asked).toBe(before + 1);
  // An answer that did not come is asked for again, until it does.
  await fault(page, { on: "GET api/v1/charts/monthly-spending/data", status: 500 });
  await emit(page, { type: "changed", what: "data" });
  const note = page.locator(".card-note");
  await expect(note).toContainText("No se ha podido actualizar");
  await fault(page, null);
  await page.clock.runFor(61_000);
  await expect(note).toHaveCount(0);
  // One that never comes is cut at its limit: the server is slow, not «Sin conexión».
  await fault(page, { on: "GET api/v1/charts/monthly-spending/data", cutAfter: 30_000 });
  await emit(page, { type: "changed", what: "data" });
  await page.clock.runFor(31_000);
  await expect(note).toContainText("Tiempo de espera agotado");
});

test("a change a widget could not make is said in the widget itself (task 317)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 380, height: 260 });
  await openApp(page, "/?widget=w-monthly-spending&chart=monthly-spending&still");
  await expect(page.locator(".widget .card-total")).toBeVisible();
  await fault(page, { on: "DELETE api/v1/widgets/" });
  await page.mouse.click(190, 150, { button: "right" });
  await page.getByRole("menuitem", { name: "Quitar este widget" }).click();
  const toast = page.locator(".widget .toast");
  await expect(toast).toHaveText("Sin conexión: no se ha hecho nada");
  const box = (await toast.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(380);
  expect(box.y + box.height).toBeLessThanOrEqual(260);
  await page.screenshot({ path: `${SHOTS}/widget-toast.png`, omitBackground: true });
});

test("live changes: the server says the charts changed, the page loads them again", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".doc-charts .chart-card")).toHaveCount(3);
  const before = (await recorded(page)).requests.filter((r) => r === "GET api/v1/charts").length;
  await emit(page, { type: "changed", what: "charts" });
  await expect
    .poll(
      async () => (await recorded(page)).requests.filter((r) => r === "GET api/v1/charts").length,
    )
    .toBe(before + 1);
  // with the live connection, the minute ticks do not reload everything
  await emit(page, { type: "tick", minute: 15 });
  await page.waitForTimeout(300);
  expect((await recorded(page)).requests.filter((r) => r === "GET api/v1/charts").length).toBe(
    before + 1,
  );
});

test("ghost rows: a pending proposal drawn dashed in its collection, accepted or rejected there", async ({
  page,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  await openApp(page, "/?still", {
    pages: [{ id: "lect", title: "Lecturas", spec: { version: 1, blocks: [] } }],
    ghosts: [
      {
        id: "ghost:pg1",
        proposal: "pg1",
        values: { f_titulo: "Leer Rayuela otra vez", f_estado: "o_pendiente", f_fin: today },
        updated: 9,
      },
    ],
    agent: {
      "GET api/agent/proposals": [
        {
          proposals: [
            {
              ...CARD_DETAILED,
              id: "pg1",
              card: { ...CARD_DETAILED.card, collection: "Libros", title: "Leer Rayuela otra vez" },
            },
          ],
        },
      ],
      "POST api/agent/proposals/:id/accept": [
        {
          run: "x",
          status: "done",
          replies: [],
          pending: null,
          proposals: [],
          notices: [],
          error: null,
        },
      ],
    },
  });
  await page.locator(".doc-tail").click();
  await page.keyboard.type("/libros", { delay: 15 });
  await page.keyboard.press("Enter");
  const db = page.locator(".db");
  // Apart from the three books: dashed, read only, "Propuesta", ✓ and ✕.
  await expect(db.locator(".db-table tbody tr.ghost-row")).toHaveCount(1);
  await expect(db.locator(".db-table tbody tr:not(.ghost-row)")).toHaveCount(3);
  const ghost = db.locator("tr.ghost-row");
  await expect(ghost).toContainText("Leer Rayuela otra vez");
  await expect(ghost).toContainText("Pendiente");
  await expect(ghost).toContainText("Propuesta");
  await page.screenshot({ path: `${SHOTS}/db-ghost.png` });
  // In the calendar layout too, dashed.
  await setLayout(page, db, "Calendario");
  await expect(db.locator(".db-cal-item.ghost")).toContainText("Leer Rayuela otra vez");
  await setLayout(page, db, "Tabla");
  // Its title opens the proposal on its own page (read only); Esc comes back.
  await ghost.getByRole("button", { name: "Leer Rayuela otra vez", exact: true }).click();
  await expect(page.locator(".proposal-page .pp-title")).toHaveText("Leer Rayuela otra vez");
  await page.keyboard.press("Escape");
  await expect(page.locator(".proposal-page")).toHaveCount(0);
  await ghost.getByRole("button", { name: /^Aceptar/ }).click();
  await expect(db.locator(".db-table tbody tr.ghost-row")).toHaveCount(0);
  expect(
    (await recorded(page)).requests.some((r) =>
      r.startsWith("POST api/agent/proposals/pg1/accept"),
    ),
  ).toBe(true);
});
