import { mkdirSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { AUDIT_SUMMARY, ROW_HISTORY, ROW_HISTORY_AUTOMATION, STORAGE } from "./agent-scenarios.ts";
import {
  addFilter,
  elsewhere,
  emit,
  grown,
  inFull,
  openApp,
  PAGE_FROM_HOME,
  recorded,
  removeFilter,
  setLayout,
  TEMPLATE,
} from "./fixtures.ts";

/**
 * One tree (docs/clases.md §2.7; decided 2026-10-28): the sidebar has «Mis datos» beside Buscar and
 * Conversación, then «Recientes» and «Páginas» (to open, add and delete, with the eye); «Mis datos» is a
 * collection of it all (docs/flujos.md §4.7, F6b): a row per page and collection, changed in place, with the
 * views of any collection (the diagram one of them); and each note's history.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
const AGENT = {
  "GET api/data/audit/rows/:id": [ROW_HISTORY],
  "GET api/data/audit/storage": [STORAGE],
  "GET api/data/audit/summary": [AUDIT_SUMMARY],
};

test("the sidebar: «Mis datos» by Buscar and Conversación, then «Recientes» and «Páginas», folded by their names", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { pages: [PAGE_FROM_HOME, TEMPLATE("uso-ia")] });
  const side = page.locator(".sidebar");
  await expect(side.locator(".sidebar-places > .nav-row")).toHaveText([
    /^Buscar/,
    "Hoy",
    "Conversación",
    "Mis datos",
    "Automatizaciones",
  ]);
  const pages = side.getByRole("list", { name: "Páginas" });
  // The user's pages, then the collections (folded), then Boni's own things.
  await expect(pages.locator(":scope > li > .chart-row .nav-name")).toHaveText([
    "Gastos",
    "Documentos",
    "Libros",
    "Boni",
  ]);
  // «Recientes»: the page opened at the start; a collection opened goes first.
  const recent = side.getByRole("list", { name: "Recientes" });
  await expect(recent.locator(".nav-name")).toHaveText(["Gastos"]);
  await pages.getByRole("button", { name: "Libros", exact: true }).click();
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await expect(recent.locator(".nav-name")).toHaveText(["Libros", "Gastos"]);
  await expect(recent.locator(".tree-row.active")).toHaveText("📚Libros");
  // Boni's branch: its template pages and its own collections, read only.
  await pages.getByRole("button", { name: "Mostrar subpáginas: Boni" }).click();
  await expect(pages.getByRole("button", { name: "Uso de la IA", exact: true })).toBeVisible();
  await expect(
    pages.getByRole("button", { name: "Llamadas a modelos", exact: true }),
  ).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/sidebar.png` });
  // Each section folds by its name, and unfolds the same way.
  await side.getByRole("button", { name: "Recientes" }).click();
  await expect(recent).toHaveCount(0);
  await expect(side.getByRole("button", { name: "Recientes" })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await side.getByRole("button", { name: "Páginas", exact: true }).click();
  await expect(pages).toHaveCount(0);
  await side.getByRole("button", { name: "Páginas", exact: true }).click();
  await expect(pages.getByRole("button", { name: "Uso de la IA", exact: true })).toBeVisible();
});

test("the tree: a folder shows its notes, the eye another's; a collection made inside; only an empty one is deleted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still");
  const pages = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  // Documentos is a folder of notes (no fields of its own): its notes show under it.
  await pages.getByRole("button", { name: "Mostrar subpáginas: Documentos" }).click();
  await expect(
    pages.getByRole("button", { name: "Contrato de ejemplo", exact: true }),
  ).toBeVisible();
  // Libros has fields of its own: its notes show only with its eye.
  await expect(pages.getByRole("button", { name: "Mostrar subpáginas: Libros" })).toHaveCount(0);
  await pages.locator(".tree-row", { hasText: "Libros" }).hover();
  await pages.getByRole("button", { name: "Mostrar sus notas en la barra: Libros" }).click();
  await pages.getByRole("button", { name: "Mostrar subpáginas: Libros" }).click();
  await expect(pages.getByRole("button", { name: "Rayuela", exact: true })).toBeVisible();
  // A collection made inside Libros, named in place: it opens on its own page, under Libros.
  await pages.getByRole("button", { name: "Más opciones: Libros" }).click();
  await page.getByRole("menuitem", { name: "Nueva colección dentro" }).click();
  await page
    .getByRole("textbox", { name: "Nombre de la colección" })
    .pressSequentially("Clásicos", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".cols-title")).toHaveText("Clásicos");
  await expect(page.locator(".topbar .crumbs")).toHaveText(/Libros\s*\/\s*Clásicos/);
  await expect(pages.getByRole("button", { name: "Clásicos", exact: true })).toBeVisible();
  // A name already taken is said, and the box stays to change it.
  await pages.getByRole("button", { name: "Más opciones: Libros" }).click();
  await page.getByRole("menuitem", { name: "Nueva colección dentro" }).click();
  await page
    .getByRole("textbox", { name: "Nombre de la colección" })
    .pressSequentially("Documentos", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Ya hay una colección con ese nombre");
  await expect(page.getByRole("textbox", { name: "Nombre de la colección" })).toHaveValue(
    "Documentos",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Nombre de la colección" })).toHaveCount(0);
  // Only an empty collection is deleted: Libros has Clásicos inside, then only its books; Clásicos, nothing.
  const remove = async (name: string) => {
    await pages.getByRole("button", { name: `Más opciones: ${name}` }).click();
    await page.getByRole("menuitem", { name: "Borrar colección" }).click();
  };
  // D-145: while it has something it is off, and says what; the key still asks the server, which says it whole.
  const off = async (name: string, why: string) => {
    await pages.getByRole("button", { name: `Más opciones: ${name}` }).click();
    const row = page.getByRole("menuitem", { name: "Borrar colección" });
    await expect(row).toBeDisabled();
    await expect(row.locator(".menu-sub")).toHaveText(why);
    await page.keyboard.press("Escape");
  };
  await off("Libros", "1 colección dentro");
  await pages.getByRole("button", { name: "Libros", exact: true }).press("Delete");
  await expect(page.locator(".toast")).toContainText("Tiene dentro «Clásicos»");
  await remove("Clásicos");
  await expect(pages.getByRole("button", { name: "Clásicos", exact: true })).toHaveCount(0);
  await off("Libros", "3 elementos");
  // A new note: a record of the collection, open as its page.
  await pages.locator(".tree-row", { hasText: "Documentos" }).first().hover();
  await pages.getByRole("button", { name: "Nueva nota: Documentos" }).click();
  await expect(page.locator(".topbar .crumbs")).toHaveText(/Documentos\s*\/\s*Sin título/);
});

test("the right button in the sidebar (task 42): a page's, a collection's and a note's «Más opciones» where the pointer is; each renamed in place", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // A note opened before is in «Recientes»: renamed from the tree, it says its new name there too.
  const before = {
    kind: "row",
    id: "d1",
    type: "t_private_documentos",
    title: "Contrato de ejemplo",
  };
  await openApp(page, "/?still", {
    pages: [PAGE_FROM_HOME, TEMPLATE("uso-ia")],
    files: { "recent.json": JSON.stringify({ items: [before] }) },
  });
  const pages = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
  const sent = async (start: string, part: string) =>
    (await recorded(page)).requests.some((r) => r.startsWith(start) && r.includes(part));
  const items = (name: string) =>
    page.getByRole("dialog", { name: `Más opciones: ${name}` }).getByRole("menuitem");
  // «Cambiar nombre» writes in place, its name chosen to be written over.
  const rename = async (name: string, to: string) => {
    await items(name).filter({ hasText: "Cambiar nombre" }).click();
    await expect(pages.getByRole("textbox", { name: `Cambiar nombre: ${name}` })).toBeFocused();
    await page.keyboard.type(to, { delay: 15 });
  };
  // A page: the same menu as its «Más opciones», opened where the pointer is (task 39), its row lit meanwhile.
  const gastos = pages.locator(".page-row", { hasText: "Gastos" });
  await gastos.click({ button: "right", position: { x: 60, y: 12 } });
  await grown(page.getByRole("dialog", { name: "Más opciones: Gastos" }));
  const at = (await gastos.boundingBox()) as { x: number; y: number };
  const menu = (await page.getByRole("dialog", { name: "Más opciones: Gastos" }).boundingBox()) as {
    x: number;
    y: number;
  };
  expect(Math.abs(menu.x - (at.x + 60))).toBeLessThan(6);
  expect(Math.abs(menu.y - (at.y + 12))).toBeLessThan(6);
  await expect(gastos).toHaveClass(/menu-open/);
  await page.screenshot({ path: `${SHOTS}/sidebar-menu.png` });
  // «Ver en el mapa» (I-25): the page in the centre of «Automatizaciones»' map.
  const pageItems = [
    "Cambiar nombre",
    "Añadir subpágina",
    "Duplicar",
    "Ver en el mapa",
    "Mover a…",
    "Borrar página",
  ];
  await expect(items("Gastos")).toHaveText(pageItems);
  await page.keyboard.press("Escape");
  await expect(items("Gastos")).toHaveCount(0);
  await gastos.hover();
  await pages.getByRole("button", { name: "Más opciones: Gastos" }).click();
  await expect(items("Gastos")).toHaveText(pageItems);
  await page.keyboard.press("Escape");
  // Escape leaves the name as it was, Enter keeps the new one.
  await gastos.click({ button: "right" });
  await rename("Gastos", "Otra cosa");
  await page.keyboard.press("Escape");
  await expect(pages.getByRole("textbox")).toHaveCount(0);
  await expect(pages.getByRole("button", { name: "Gastos", exact: true })).toBeVisible();
  await gastos.click({ button: "right" });
  await rename("Gastos", "Gastos de casa");
  await page.keyboard.press("Enter");
  await expect(pages.getByRole("button", { name: "Gastos de casa", exact: true })).toBeVisible();
  await expect.poll(() => sent("PUT api/pages/gastos ", "Gastos de casa")).toBe(true);
  expect(await sent("PUT api/pages/gastos ", "Otra cosa")).toBe(false);
  // A collection: its own menu; a name taken by another is said and the old one stays.
  const libros = pages.locator(".tree-row", { hasText: "Libros" });
  await libros.click({ button: "right" });
  await expect(items("Libros")).toHaveText([
    "Nueva nota",
    "Nueva colección dentro",
    "Cambiar nombre",
    "Compartir…",
    "Ver en el mapa",
    /^Borrar colección/,
  ]);
  await rename("Libros", "Lecturas");
  await page.screenshot({ path: `${SHOTS}/sidebar-rename.png` });
  await page.keyboard.press("Enter");
  await expect(pages.getByRole("button", { name: "Lecturas", exact: true })).toBeVisible();
  await expect.poll(() => sent("PUT api/data/types/t_libro/name ", '"name":"Lecturas"')).toBe(true);
  await pages.locator(".tree-row", { hasText: "Documentos" }).click({ button: "right" });
  await rename("Documentos", "lecturas");
  await page.keyboard.press("Enter");
  await expect(page.locator(".toast")).toContainText("Ya hay una colección con ese nombre");
  await expect(pages.getByRole("button", { name: "Documentos", exact: true })).toBeVisible();
  // A note: renamed (its record's title), its link, to the trash.
  await pages.getByRole("button", { name: "Mostrar subpáginas: Documentos" }).click();
  await pages.getByRole("button", { name: "Contrato de ejemplo", exact: true }).click({
    button: "right",
  });
  await expect(items("Contrato de ejemplo")).toHaveText([
    "Cambiar nombre",
    "Copiar enlace",
    "Mover a la papelera",
  ]);
  await rename("Contrato de ejemplo", "Contrato firmado");
  await page.keyboard.press("Enter");
  await expect(pages.getByRole("button", { name: "Contrato firmado", exact: true })).toBeVisible();
  expect(await sent("PUT api/data/rows/d1 ", "Contrato firmado")).toBe(true);
  await expect(page.locator(".sidebar").getByRole("list", { name: "Recientes" })).toContainText(
    "Contrato firmado",
  );
  // Boni's own things have nothing to be done with: no menu.
  await pages.getByRole("button", { name: "Mostrar subpáginas: Boni" }).click();
  await pages
    .getByRole("button", { name: "Llamadas a modelos", exact: true })
    .click({ button: "right" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("«Mis datos» is a collection (F6b): a row per page and collection, then Boni's; name, level, mother and eye change in place; «Nuevo», delete and Undo; a row opens what it is", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT });
  const sent = async (start: string, part: string) =>
    (await recorded(page)).requests.some((r) => r.startsWith(start) && r.includes(part));
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Mis datos");
  const table = page.locator(".my-data .db-table");
  const titles = table.locator("tbody td.is-title");
  // The user's pages, then his collections, then Boni's own (D-04).
  await expect(titles).toHaveText([
    "Gastos",
    "Documentos",
    "Libros",
    "Llamadas a modelos",
    "Actividad de Boni",
    "Ejecuciones",
  ]);
  const line = (name: string) =>
    table.locator("tbody tr", {
      has: page.getByRole("button", { name: `Nombre: ${name}`, exact: true }),
    });
  await expect(line("Gastos")).toContainText("Página");
  await expect(line("Libros")).toContainText("Colección");
  await expect(line("Documentos")).toContainText("Privada");
  await expect(line("Ejecuciones")).toContainText("De Boni");
  // What does not apply to a row is text: a page has no eye; Boni's own rows are not deleted here.
  await expect(line("Gastos").getByRole("checkbox", { name: "En la barra" })).toHaveCount(0);
  await expect(line("Ejecuciones").getByRole("button", { name: /^Borrar/ })).toHaveCount(0);
  await expect(line("Libros").getByRole("checkbox", { name: "En la barra" })).toHaveCount(1);
  // What any collection's page has: its views as tabs with «+» (the diagram one of their layouts), «Filtro»,
  // «Ordenar», «Buscar», its settings, «Nuevo».
  const head = page.locator(".db-head");
  await expect(head.getByRole("tab")).toHaveText(["Tabla"]);
  for (const name of [
    "Añadir vista",
    "Filtro",
    "Ordenar",
    "Buscar",
    "Ajustes de la vista",
    "Nuevo",
  ])
    await expect(head.getByRole("button", { name, exact: true })).toBeVisible();
  await head.getByRole("button", { name: "Añadir vista" }).click();
  await expect(page.getByRole("dialog", { name: "Añadir vista" }).getByRole("button")).toHaveText([
    "Tabla",
    "Tablero",
    "Lista",
    "Galería",
    "Calendario",
    "Diagrama",
  ]);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: `${SHOTS}/all-pages.png` });
  // Its name, in place; the sidebar says it too.
  await line("Libros").getByRole("button", { name: "Nombre: Libros", exact: true }).dblclick();
  // The name is written once its box has the focus (on a slow machine a key typed before is lost).
  const naming = table.locator("tbody td.is-title input");
  await expect(naming).toBeFocused();
  await naming.fill("Lecturas");
  await naming.press("Enter");
  await expect.poll(() => sent("PUT api/data/rows/sys_data_t_libro ", "Lecturas")).toBe(true);
  await expect(page.locator(".sidebar")).toContainText("Lecturas");
  // Its level: up from here; a private one comes down only from its own page.
  await line("Lecturas").locator("td").nth(4).locator(".db-cell").click();
  await page.getByRole("menu").getByText("Restringida", { exact: true }).click();
  await expect
    .poll(() => sent("PUT api/data/rows/sys_data_t_libro ", "o_nivel_restricted"))
    .toBe(true);
  await expect(line("Lecturas")).toContainText("Restringida");
  await line("Documentos").locator("td").nth(4).locator(".db-cell").click();
  await page.getByRole("menu").getByText("Visible", { exact: true }).click();
  await expect(page.locator(".toast")).toContainText("solo se abre a la IA desde su página");
  await expect(line("Documentos")).toContainText("Privada");
  // Its eye: whether its notes show in the sidebar.
  await line("Documentos").getByRole("checkbox", { name: "En la barra" }).uncheck();
  await expect
    .poll(() => sent("PUT api/data/rows/sys_data_t_private_documentos ", '"f_barra":false'))
    .toBe(true);
  // «Nuevo»: a collection, «Nueva colección»; deleted, and back with «Deshacer».
  await page.locator(".db-head").getByRole("button", { name: "Nuevo" }).click();
  // Its name is open to be written; Esc leaves the one it was made with.
  await expect(naming).toBeFocused();
  await naming.press("Escape");
  await expect(line("Nueva colección")).toContainText("Colección");
  await expect(page.locator(".sidebar")).toContainText("Nueva colección");
  await line("Nueva colección")
    .getByRole("button", { name: /^Borrar/ })
    .click();
  await expect(line("Nueva colección")).toHaveCount(0);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
  await expect(line("Nueva colección")).toHaveCount(1);
  // One with notes is not deleted: its bin is off, and says what is inside (D-145).
  const lecturas = line("Lecturas").getByRole("button", { name: /^Borrar/ });
  await expect(lecturas).toBeDisabled();
  await expect(lecturas).toHaveAttribute("title", "3 elementos");
  // The right button's menu says the same.
  await line("Lecturas").click({ button: "right", position: { x: 60, y: 10 } });
  const inMenu = page.getByRole("menuitem", { name: /^Borrar/ });
  await expect(inMenu).toBeDisabled();
  await expect(inMenu).toContainText("3 elementos");
  await page.keyboard.press("Escape");
  await expect(line("Lecturas")).toHaveCount(1);
  // A row opens what it is: the collection's page, the page.
  await line("Lecturas").getByRole("button", { name: "Nombre: Lecturas", exact: true }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Lecturas");
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await line("Gastos").getByRole("button", { name: "Nombre: Gastos", exact: true }).click();
  await expect(page.locator(".page-doc .doc-title")).toHaveValue("Gastos");
});

test("a note's history: who wrote what, each in their colour, and what each AI saw", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Libros", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Libros");
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await inFull(page);
  await expect(page.locator(".topbar .crumbs")).toHaveText(/Libros\s*\/\s*Rayuela/);
  await page.getByRole("button", { name: "Historial" }).click();
  const h = page.locator(".history-panel");
  await expect(h.locator(".history-cols")).toContainText("Creado porTú · portatil");
  await expect(h.locator(".history-cols")).toContainText("OrigenDe un modelo");
  // Who did what, each one in their colour with how much is theirs; the page itself in those colours (decided
  // 2026-10-30), and a click on one lights only theirs.
  await expect(h.locator(".who-chip")).toHaveText([
    /Tú · portatil.*2 líneas · 2 propiedades/,
    /Lector · deepseek-v4\.1-flash.*1 línea/,
    /MCP · claude-ejemplo.*1 línea/,
  ]);
  const lit = page.locator(".row-doc .blk.by-who");
  await expect(lit).toHaveCount(3);
  await h.locator(".who-chip", { hasText: "MCP" }).click();
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText("24 oct");
  await h.locator(".who-chip", { hasText: "MCP" }).click();
  await expect(lit).toHaveCount(3);
  await expect(h.locator(".audit-seen").last().locator("li").first()).toContainText("con la nota");
  await page.screenshot({ path: `${SHOTS}/history.png` });
  await page.keyboard.press("Escape");
  await expect(h).toHaveCount(0);
});

test("a note is a page: the full editor, and what Markdown cannot say saved as a marked block", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT, pages: [] });
  // Libros' notes are not in the sidebar: «Mis datos» opens Libros, and Libros its notes.
  const open = async () => {
    await page
      .locator(".db-table")
      .getByRole("button", { name: "Título: Rayuela", exact: true })
      .click();
  };
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Libros", exact: true })
    .click();
  await open();
  const doc = page.locator(".doc-editor");
  // The page's own «/»: a Cifra over the collection the note belongs to, computed like any page's.
  await doc.locator(".doc-tail").click();
  await page.keyboard.type("/Cifra", { delay: 20 });
  await page.locator(".slash-menu").getByRole("menuitem", { name: "Cifra", exact: true }).click();
  const panel = page.getByRole("complementary", { name: "Cifra" });
  await panel.getByRole("combobox", { name: "Colección", exact: true }).selectOption("t_libro");
  await panel.getByRole("textbox", { name: "Nombre", exact: true }).focus();
  await expect(doc.locator(".blk-number .kpi-value")).toBeVisible();
  // Leaving by its crumb (the new block's title keeps the focus, as when the owner types) saves the note's text;
  // the block travels as a fenced «boni» block and comes back the same.
  await page.locator(".topbar .crumbs").getByRole("button", { name: "Libros" }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Libros");
  await open();
  await expect(page.locator(".doc-editor .blk-number .kpi-value")).toBeVisible();
  const body = await page.evaluate(async () => {
    const r = await (
      window as unknown as {
        boniDesktop: { request: (m: string, p: string) => Promise<{ body: string }> };
      }
    ).boniDesktop.request("GET", "api/data/rows/r1");
    return (JSON.parse(r.body) as { row: { body: string } }).row.body;
  });
  expect(body).toContain("```boni");
  expect(body).toContain('"type":"number"');
});

test("task 313 · a note's history names the automation that wrote in it, in its changes, its columns and the page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: { ...AGENT, "GET api/data/audit/rows/:id": [ROW_HISTORY_AUTOMATION] },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Libros", exact: true })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await inFull(page);
  await page.getByRole("button", { name: "Historial" }).click();
  const h = page.locator(".history-panel");
  const who =
    "Automatización · Apuntar cada mañana lo que cambió en el plan y avisar a quien lo lleva";
  await expect(h.locator(".who-chip").first()).toContainText(who);
  await expect(h.locator(".audit-seen li", { hasText: "Crear" })).toContainText(who);
  await expect(h.locator(".history-cols")).toContainText(`Creado por${who}`);
  await expect(h.locator(".history-cols")).toContainText(`Editores${who}, MCP · claude-ejemplo`);
  await expect(h).not.toContainText("Tú");
  // Its name whole, however long.
  const name = h.locator(".who-chip-name").first();
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  // In the page, under the pointer.
  await expect(page.locator(".row-doc .blk-who", { hasText: who }).first()).toBeAttached();
  await page.screenshot({ path: `${SHOTS}/history-automation.png` });
});

test("system columns in a table: none by default, chosen from the view's options, never editable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Libros", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Libros");
  const table = page.locator(".db-table");
  await expect(table.locator("th.sys-col")).toHaveCount(0);
  await page.getByRole("button", { name: "Ajustes de la vista" }).click();
  await page.getByRole("menuitem", { name: "Columnas de sistema" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Creado por" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Visto por" }).click();
  await page.keyboard.press("Escape");
  await expect(table.locator("th.sys-col")).toHaveText(["Creado por", "Visto por"]);
  await expect(table.locator("tbody tr").first().locator("td.sys-col").first()).toHaveText(
    "Importación",
  );
  await expect(table.locator("tbody tr").nth(1).locator("td.sys-col").last()).toHaveText(
    "MCP · claude-ejemplo",
  );
  await expect(table.locator("tbody tr").nth(2).locator("td.sys-col").first()).toHaveText(
    "Automatización · Leer libros",
  );
  await page.screenshot({ path: `${SHOTS}/system-columns.png` });
});

test("task 335 · an open table says the new name of an automation renamed on another device, with no row changed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = "au_libros";
  await openApp(page, "/?still", {
    agent: AGENT,
    changes: true,
    automations: [{ id, name: "Leer libros" }],
  });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page.getByRole("button", { name: "Ajustes de la vista" }).click();
  await page.getByRole("menuitem", { name: "Columnas de sistema" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Creado por" }).click();
  await page.keyboard.press("Escape");
  const rows = page.locator(".db-table tbody tr");
  const maker = rows.nth(2).locator("td.sys-col").first();
  await expect(maker).toHaveText("Automatización · Leer libros");
  const titles = await rows.allInnerTexts();

  const path = `api/agent/automations/${id}`;
  const { automation, rev } = (await elsewhere(page, "GET", path)).body;
  const renamed = { automation: { ...automation, name: "Repasar libros" }, rev };
  const kept = (await elsewhere(page, "PUT", `${path}/draft`, renamed)).body;
  expect((await elsewhere(page, "POST", `${path}/publish`, { rev: kept.rev })).body.version).toBe(
    1,
  );
  await expect(maker).toHaveText("Automatización · Repasar libros");
  expect(await rows.allInnerTexts()).toEqual(
    titles.map((x) => x.replace("Leer libros", "Repasar libros")),
  );
});

test("«Mis datos» says what the collections take: records, storage and its parts, size and use, advice", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  const usage = page.locator(".cols-usage");
  await expect(usage.locator(".kpi")).toHaveText([
    /Registros\s*85/,
    /Almacenamiento\s*400,5 MB/,
    /Ficheros\s*267 MB/,
    /Historial\s*2,3 MB/,
    /Textos de los modelos\s*124 MB/,
  ]);
  await expect(usage.locator(".cols-advice")).toContainText("ocupa 124 MB");
  // The store by part, in the order of its tiles; its rows add up to «Almacenamiento».
  await expect(
    usage.getByTestId("storage-parts").locator(".barlist-row .barlist-label"),
  ).toHaveText([
    "Datos",
    "Historial",
    "Ficheros",
    "Textos de los modelos",
    "Auditoría",
    "Índices y búsqueda",
  ]);
  await expect(usage.locator(".barlist").nth(1).locator(".barlist-row").first()).toContainText(
    "Proyecto",
  );
  await page.screenshot({ path: `${SHOTS}/collections-usage.png`, fullPage: true });
  await usage.locator(".barlist").last().locator(".barlist-row", { hasText: "Correos" }).click();
  await expect(page.locator(".topbar")).toContainText("Auditoría");
});

test("«Mis datos» as a diagram, one more of its views: a card per collection with its fields, arrows for relations, its «Filtro» dims the others, a click opens its panel and «Abrir» the collection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await setLayout(page, page.locator(".db"), "Diagrama");
  const canvas = page.locator(".data-diagram");
  const cards = canvas.locator(".dg-card-node");
  await expect(cards.locator(".dg-name")).toContainText(["Libros", "Documentos"]);
  const libros = cards.filter({ hasText: "Libros" });
  await expect(libros.locator(".dg-field")).toContainText(["Título", "Estado", "Relacionado"]);
  await expect(libros.locator(".dg-field.rel .dg-type")).toHaveText("→ Libros");
  await expect(canvas.locator(".react-flow__edge")).toHaveCount(
    await canvas.locator(".dg-field.rel").count(),
  );
  // A relation with itself is an arc over the card, named.
  await expect(canvas.locator(".dg-loop-label")).toHaveText("Relacionado · varios");
  // Its own selects are gone: the view's «Filtro» does it, as on any collection (F6b). «Nivel es Privada»: the
  // private one stays, the others fade; nothing moves.
  await expect(page.locator(".data-filter")).toHaveCount(0);
  const db = page.locator(".db");
  await addFilter(page, db, "Nivel", "Privada");
  await expect(cards.filter({ hasText: "Documentos" })).not.toHaveClass(/dim/);
  await expect(libros).toHaveClass(/dim/);
  await page.screenshot({ path: `${SHOTS}/data-diagram.png` });
  // The same filter in the table: only the private one.
  await setLayout(page, db, "Tabla");
  await expect(page.locator(".my-data .db-table tbody td.is-title")).toContainText(["Documentos"]);
  await expect(page.locator(".my-data .db-table tbody td.is-title")).not.toContainText(["Libros"]);
  await removeFilter(page, db, "Nivel es Privada");
  await setLayout(page, db, "Diagrama");
  await expect(libros).not.toHaveClass(/dim/);
  // A click opens its panel: its level, who writes and reads it, «Abrir».
  await libros.locator(".dg-name").click();
  const panel = page.locator(".data-panel");
  await expect(panel.locator("h3")).toContainText("Libros");
  await panel.getByRole("button", { name: "Abrir", exact: true }).click();
  await expect(page.locator(".topbar h1")).toHaveText("Libros");
  // Back in «Mis datos», the view it was left in.
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await expect(page.locator(".db-head").getByRole("tab", { name: "Diagrama" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(canvas).toBeVisible();
});

test("a collection's «Diagrama» (F6): Agenda with her daughters and who writes and reads them; filters; a relation drawn by dragging", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", {
    agent: AGENT,
    agenda: "mother",
    usage: {
      days: 30,
      types: {
        t_tareas: {
          writes: [
            { id: "leer-correo", name: "Leer correo", kind: "flow", n: 42, on: true },
            { id: "user", name: "Tú", kind: "user", n: 7 },
          ],
          reads: [{ id: "resumen-diario", name: "Resumen diario", kind: "flow", n: 3, on: false }],
        },
        t_eventos: {
          writes: [
            { id: "a_viejos", name: "Repetir", kind: "flow", n: 1, on: false, gone: true },
            { id: "user", name: "Tú", kind: "user", n: 2 },
          ],
          reads: [],
        },
      },
    },
  });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Agenda", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Agenda");
  await setLayout(page, page.locator(".db"), "Diagrama");
  const canvas = page.locator(".data-diagram");
  await expect(canvas.locator(".dg-frame")).toContainText("Agenda");
  const cards = canvas.locator(".dg-card-node");
  await expect(cards).toHaveCount(3);
  const tareas = cards.filter({ has: page.locator(".dg-name", { hasText: /^Tareas$/ }) });
  const eventos = cards.filter({ has: page.locator(".dg-name", { hasText: /^Eventos$/ }) });
  await expect(tareas.locator(".dg-who")).toContainText("Leer correo · Tú");
  await expect(tareas.locator(".dg-who")).toContainText("Resumen diario");
  await expect(eventos.locator(".dg-who")).toContainText("Tú");
  // «Escrita por» «Leer correo»: Eventos fades, Tareas stays.
  const writer = page.locator(".data-filter", { hasText: "Escrita por" }).locator("select");
  await writer.selectOption("leer-correo");
  await expect(eventos).toHaveClass(/dim/);
  await expect(tareas).not.toHaveClass(/dim/);
  await writer.selectOption("");
  await page.screenshot({ path: `${SHOTS}/data-diagram-agenda.png` });
  // A relation drawn from Tareas to Eventos: a column of Tareas pointing to Eventos, said with «Deshacer».
  await tareas.hover();
  const from = await tareas.locator(".react-flow__handle.source").boundingBox();
  const to = await eventos.locator(".react-flow__handle.target").boundingBox();
  if (!from || !to) throw new Error("no handles");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + 10, { steps: 12 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(".toast")).toContainText("Tareas apunta ahora a Eventos");
  const sent = await page.evaluate(() =>
    ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
      b.startsWith("POST api/data/types/t_tareas/fields"),
    ),
  );
  expect(sent).toEqual([
    'POST api/data/types/t_tareas/fields {"name":"Eventos","type":"relation","target":"t_eventos"}',
  ]);
  await expect(tareas.locator(".dg-field.rel .dg-type")).toHaveText("→ Eventos");
  // Its panel: who writes it, an automation on; who reads it, one off; each with its runs.
  await tareas.locator(".dg-name").click();
  const panel = page.locator(".data-panel");
  await expect(panel).toContainText("Leer correo");
  const flows = panel.locator(".data-who-flow");
  await expect(flows.first().locator("span")).toHaveText([
    "automatización encendida",
    "42 ejecuciones",
  ]);
  await expect(panel).toContainText("Resumen diario");
  await expect(flows.last().locator("span")).toHaveText([
    "automatización apagada",
    "3 ejecuciones",
  ]);
  await page.screenshot({ path: `${SHOTS}/data-diagram-panel.png` });
  // One deleted since it wrote says so, and with one run it says one.
  await eventos.locator(".dg-name").click();
  await expect(flows.locator("span")).toHaveText(["automatización eliminada", "1 ejecución"]);
});

/** Agenda's «Diagrama» dragged away from its place, and «Recolocar» pressed, its motion just begun (the page's time by hand). */
async function rearranging(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The page's time by hand, so the press falls in the middle of the motion's 200 ms on any machine.
  await page.clock.install();
  await openApp(page, "/?still", { agent: AGENT, agenda: "mother" });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Agenda", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Agenda");
  await setLayout(page, page.locator(".db"), "Diagrama");
  const canvas = page.locator(".data-diagram");
  const agenda = canvas
    .locator(".dg-card-node")
    .filter({ has: page.locator(".dg-name", { hasText: /^Agenda$/ }) });
  await expect(agenda).toBeVisible();
  const box = async () => {
    const b = await agenda.boundingBox();
    if (!b) throw new Error("no card");
    return b;
  };
  const arranged = await box();
  // The canvas dragged down and to the right by its empty corner.
  const area = await canvas.boundingBox();
  if (!area) throw new Error("no canvas");
  const corner = { x: area.x + area.width - 30, y: area.y + 20 };
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x - 100, corner.y + 260, { steps: 8 });
  await page.mouse.up();
  const left = await box();
  expect(left.y - arranged.y).toBeGreaterThan(200);
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  // What the change of view reads again has come: a new schema places the cards at once, with no motion.
  await page.clock.runFor(3000);
  await page.waitForTimeout(300);
  await page.locator(".data-tools").getByRole("button", { name: "Recolocar" }).click();
  await expect
    .poll(
      async () => {
        await page.clock.runFor(16);
        return left.y - (await box()).y;
      },
      { intervals: [0] },
    )
    .toBeGreaterThan(3);
  return { canvas, agenda, box, arranged, corner };
}

test("a collection's «Diagrama»: a card pressed while «Recolocar» still moves it opens its panel, and the motion goes on after it (task 339)", async ({
  page,
}) => {
  const { box, arranged } = await rearranging(page);
  const b = await box();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  // Longer than what is left of the motion: the card is still under the pointer.
  await page.clock.runFor(300);
  const held = await box();
  await page.mouse.up();
  await expect(page.locator(".data-panel")).toContainText("Agenda");
  expect(held).toEqual(b);
  // Then it goes on to its end.
  await expect
    .poll(
      async () => {
        await page.clock.runFor(16);
        return Math.abs((await box()).y - arranged.y);
      },
      { intervals: [0] },
    )
    .toBeLessThan(2);
});

test("a collection's «Diagrama»: the canvas dragged while «Recolocar» moves it stays where it was left, also after a card is pressed (task 339)", async ({
  page,
}) => {
  const { box, corner } = await rearranging(page);
  await page.mouse.move(corner.x, corner.y);
  await page.mouse.down();
  await page.mouse.move(corner.x - 60, corner.y + 40, { steps: 4 });
  await page.mouse.up();
  await page.clock.runFor(1000);
  const left = await box();
  await page.mouse.click(left.x + left.width / 2, left.y + left.height / 2);
  await expect(page.locator(".data-panel")).toContainText("Agenda");
  // In short steps: what the app draws after a timer begins its own time only then.
  for (let i = 0; i < 20; i++) await page.clock.runFor(50);
  expect(await box()).toEqual(left);
});

test("a collection's «Diagrama»: when everything is read again, its cards stay drawn where they are", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: AGENT, agenda: "mother" });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Agenda", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Agenda");
  await setLayout(page, page.locator(".db"), "Diagrama");
  const cards = page.locator(".data-diagram .dg-card-node");
  await expect(cards).toHaveCount(3);
  for (const c of await cards.all()) await expect(c).toBeVisible();
  // Each way a card is drawn from now on: its place, and whether it is seen.
  await cards.evaluateAll((all) => {
    const styles = all.map((e) => new Set([(e as HTMLElement).style.cssText]));
    (window as unknown as { __styles: Set<string>[] }).__styles = styles;
    all.forEach((e, i) => {
      new MutationObserver(() => styles[i]?.add((e as HTMLElement).style.cssText)).observe(e, {
        attributeFilter: ["style"],
      });
    });
  });
  const asked = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("GET api/data/types")).length;
  const before = await asked();
  for (let n = 0; n < 3; n++) await emit(page, { type: "changed", what: "all" });
  await expect.poll(asked).toBeGreaterThan(before);
  await page.waitForTimeout(500);
  const ways = await page.evaluate(() =>
    (window as unknown as { __styles: Set<string>[] }).__styles.map((s) => s.size),
  );
  expect(ways).toEqual([1, 1, 1]);
  await expect(cards).toHaveCount(3);
});

test("D-12 · in the diagram a collection left on another goes inside it, and «Deshacer» puts it back in the mother it had", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT, agenda: "mother" });
  const link = { name: "Eventos", type: "relation", target: "t_eventos" };
  expect((await elsewhere(page, "POST", "api/data/types/t_tareas/fields", link)).status).toBe(200);
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Tareas", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Agenda/Tareas");
  await setLayout(page, page.locator(".db"), "Diagrama");
  // Both are inside Agenda, which this diagram does not draw.
  const name = (of: string) =>
    page.locator(".dg-card-node .dg-name", { hasText: new RegExp(`^${of}$`) });
  await expect(name("Eventos")).toBeVisible();
  const middle = async (of: string) => {
    let at = { x: 0, y: 0 };
    // Once the diagram, which slides into place, has stopped.
    await expect(async () => {
      const was = await name(of).boundingBox();
      await page.waitForTimeout(100);
      const b = await name(of).boundingBox();
      expect(b).toEqual(was);
      at = { x: (b?.x ?? 0) + (b?.width ?? 0) / 2, y: (b?.y ?? 0) + (b?.height ?? 0) / 2 };
    }).toPass();
    return at;
  };
  const [from, to] = [await middle("Eventos"), await middle("Tareas")];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 14 });
  await page.mouse.up();
  const toast = page.locator(".toast");
  await expect(toast).toContainText("Eventos está ahora dentro de Tareas");
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
          b.includes("t_eventos/parent"),
        ),
      ),
    )
    .toEqual(
      ["t_tareas", "t_agenda"].map((m) => `PUT api/data/types/t_eventos/parent {"parent":"${m}"}`),
    );
});

test("the diagram gives control (task 77): an arrow left anywhere on a collection relates it, left on the canvas makes a related one; the right button's actions; what changes shows in the table at once", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { agent: AGENT, agenda: "mother" });
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await page
    .locator(".my-data")
    .getByRole("button", { name: "Nombre: Agenda", exact: true })
    .click();
  await expect(page.locator(".topbar h1")).toHaveText("Agenda");
  await setLayout(page, page.locator(".db"), "Diagrama");
  const canvas = page.locator(".data-diagram");
  const cards = canvas.locator(".dg-card-node");
  await expect(cards).toHaveCount(3);
  const card = (name: string) =>
    cards.filter({ has: page.locator(".dg-name", { hasText: new RegExp(`^${name}$`) }) });
  // Where it is once the diagram, which slides into place each time it is laid out, has stopped.
  const center = async (l: import("@playwright/test").Locator) => {
    let at = { x: 0, y: 0 };
    await expect(async () => {
      const was = await l.boundingBox();
      await page.waitForTimeout(100);
      const b = await l.boundingBox();
      if (!b) throw new Error("not on screen");
      expect(b).toEqual(was);
      at = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }).toPass();
    return at;
  };
  const arrows = canvas.locator(".react-flow__edge");
  const posts = (start: string) =>
    page.evaluate(
      (s) =>
        ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
          b.startsWith(s),
        ),
      start,
    );
  // An arrow from Tareas' dot left anywhere on Eventos (not on its small dot): Tareas points to Eventos.
  const drawn = await arrows.count();
  await card("Tareas").hover();
  const from = await center(card("Tareas").locator(".react-flow__handle.source"));
  const onEventos = await center(card("Eventos").locator(".dg-name"));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(onEventos.x, onEventos.y, { steps: 14 });
  await expect(card("Eventos").locator(".react-flow__handle.target")).toHaveCSS("opacity", "1");
  await page.mouse.up();
  await expect(page.locator(".toast")).toContainText("Tareas apunta ahora a Eventos");
  await expect
    .poll(() => posts("POST api/data/types/t_tareas/fields"))
    .toEqual([
      'POST api/data/types/t_tareas/fields {"name":"Eventos","type":"relation","target":"t_eventos"}',
    ]);
  // The new arrow is drawn: the diagram is laid out again with it.
  await expect(arrows).toHaveCount(drawn + 1);
  // Left on the canvas: a new collection, which Eventos then points to.
  await card("Eventos").hover();
  const start = await center(card("Eventos").locator(".react-flow__handle.source"));
  // Measured now: reaching a card may scroll the page.
  const pane = await canvas.locator(".react-flow__pane").boundingBox();
  if (!pane) throw new Error("no canvas");
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  // An empty corner of the canvas, on screen and outside Agenda's frame; not within 40 px of its edge, where the
  // diagram moves by itself while an arrow is drawn and brings the frame under the pointer.
  await page.mouse.move(pane.x + 55, pane.y + 55, { steps: 14 });
  await page.mouse.up();
  const name = page.getByRole("textbox", { name: "Nombre de la colección" });
  await expect(name).toBeFocused();
  await name.fill("Salas");
  await name.press("Enter");
  await expect(card("Salas")).toHaveCount(1);
  await expect(page.locator(".toast")).toContainText("Eventos apunta ahora a Salas");
  // The right button on a collection: what can be done with it.
  await card("Eventos").locator(".dg-name").click({ button: "right" });
  const menu = page.getByRole("dialog", { name: "Acciones de la colección" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Abrir",
    "Abrir Agenda",
    "Cambiar nombre",
    "Nueva colección dentro",
    "Sacar de Agenda",
    "Borrar",
  ]);
  await page.screenshot({ path: `${SHOTS}/data-diagram-menu.png` });
  // «Sacar de Agenda»: out of its mother, with Undo.
  await menu.getByRole("menuitem", { name: "Sacar de Agenda" }).click();
  await expect(page.locator(".toast")).toContainText("Eventos ya no está dentro de Agenda");
  await expect.poll(() => posts("PUT api/data/types/t_eventos/parent")).not.toEqual([]);
  // «Cambiar nombre», in place over the canvas.
  await card("Salas").locator(".dg-name").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
  const rename = page.getByRole("textbox", { name: "Nuevo nombre" });
  await expect(rename).toHaveValue("Salas");
  await rename.fill("Aulas");
  await rename.press("Enter");
  await expect(card("Aulas")).toHaveCount(1);
  // In «Mis datos», a collection made in its diagram is in its table at once, the page not opened again
  // (before, another page had to be opened and left to see the change).
  await page.locator(".sidebar").getByRole("button", { name: "Mis datos" }).click();
  await expect(page.locator(".my-data")).toBeVisible();
  const db = page.locator(".my-data .db");
  await setLayout(page, db, "Diagrama");
  // A collection with notes is not deleted from here either: «Borrar» is off and says why, as in the sidebar (D-145).
  await card("Libros").locator(".dg-name").click({ button: "right" });
  const remove = page.getByRole("menuitem", { name: /^Borrar/ });
  await expect(remove).toBeDisabled();
  await expect(remove).toContainText(/\d+ elementos/);
  await page.keyboard.press("Escape");
  await expect(card("Libros")).toHaveCount(1);
  await card("Libros").locator(".dg-name").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Nueva colección dentro" }).click();
  const made = page.getByRole("textbox", { name: "Nombre de la colección" });
  await made.fill("Préstamos");
  await made.press("Enter");
  await expect(card("Préstamos")).toHaveCount(1);
  await setLayout(page, db, "Tabla");
  await expect(page.locator(".my-data .db-table tbody tr", { hasText: "Préstamos" })).toHaveCount(
    1,
  );
});
