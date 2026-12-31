import { expect, type Page, test } from "@playwright/test";
import { BEFORE } from "./automations-kit.ts";
import { elsewhere, type FakePage, fault, inBrowser, openApp, TEMPLATE } from "./fixtures.ts";

/**
 * Where Boni is and where it goes back to (task 221): the screens visited behind Back, what is above a record, where a
 * delete leaves you, a page moved or copied, what a notice's «Deshacer» holds, and an account that leaves.
 */
const doc = (id: string, title: string, parent: string | null = null): FakePage => ({
  id,
  title,
  parent,
  spec: { version: 1, blocks: [{ id: `${id}b`, type: "text", text: `Texto de ${title}` }] },
});
const TREE = [
  doc("curso", "Curso"),
  doc("temas", "Temas", "curso"),
  doc("uno", "Tema uno", "temas"),
  doc("viaje", "Viaje"),
];
const side = (page: Page) => page.locator(".sidebar").getByRole("list", { name: "Páginas" });
const inSide = (page: Page, name: string) =>
  side(page).getByRole("button", { name, exact: true }).first();
const crumbs = (page: Page) => page.locator(".topbar .crumbs");
const docTitle = (page: Page) => page.locator(".doc-title");
const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: "Deshacer" });
/** An item of a page's or a collection's menu in the sidebar. */
async function fromMenu(page: Page, of: string, item: string) {
  await inSide(page, of).click({ button: "right" });
  await page.getByRole("menuitem", { name: item }).click();
}
/** The browser holds `n` entries of Boni's: added right after the screen is drawn, and Back is pressed once they are. */
const entries = (page: Page, n: number) =>
  expect
    .poll(() => page.evaluate(() => (history.state as { boniBack?: number } | null)?.boniBack ?? 0))
    .toBe(n);
/** The tree as the sidebar paints it, its top pages only. */
const tops = (page: Page) =>
  side(page).locator(":scope > li > .chart-row .nav-name").allTextContents();
/** The same once it is whole: the pages, the collections and Boni's own come each in their answer. */
const allTops = async (page: Page) => {
  await expect
    .poll(() => tops(page))
    .toEqual(expect.arrayContaining(["Curso", "Viaje", "Libros", "Boni"]));
  return tops(page);
};

test("problem 104 · a note opened from «Buscar» over a page is under its collection, and Esc goes up to it", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Viaje").click();
  await expect(docTitle(page)).toHaveValue("Viaje");
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Rayuela", { delay: 20 });
  await page.locator(".find-row", { hasText: "Rayuela" }).click();
  await expect(crumbs(page)).toHaveText(/^\s*Libros\s*\/\s*Rayuela/);
  await expect(page.locator(".row-doc")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
});

test("problem 151 · the browser's Back returns to the screen before and Forward to the next, passing over a deleted page", async ({
  page,
}) => {
  await inBrowser(page);
  await page.goto("about:blank");
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Curso").click();
  await expect(docTitle(page)).toHaveValue("Curso");
  await inSide(page, "Viaje").click();
  await expect(docTitle(page)).toHaveValue("Viaje");
  // What is being written when Back is pressed is saved, as when leaving by a click.
  await page.locator(".doc-blocks .blk-input").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y más", { delay: 40 });
  await inSide(page, "Libros").click();
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await entries(page, 2);
  await page.goBack();
  await expect(docTitle(page)).toHaveValue("Viaje");
  await expect(page.locator(".doc-blocks .blk-input").first()).toHaveText("Texto de Viaje y más");
  await page.goBack();
  await expect(docTitle(page)).toHaveValue("Curso");
  await page.goForward();
  await expect(docTitle(page)).toHaveValue("Viaje");
  await page.goForward();
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  // Settings, open over it, is what Back closes first.
  await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  await entries(page, 3);
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "Ajustes" })).toHaveCount(0);
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await fromMenu(page, "Viaje", "Borrar página");
  await expect(inSide(page, "Viaje")).toHaveCount(0);
  await entries(page, 1);
  await page.goBack();
  await expect(docTitle(page)).toHaveValue("Curso");
  // Nothing before the first screen: Boni is left, never a trap.
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
});

test("problem 146 · deleting the open page opens the one above it, or the one beside it", async ({
  page,
}) => {
  // Neither the first of the list nor one of Boni's.
  await openApp(page, "/?still", {
    pages: [TEMPLATE("uso-ia"), doc("primera", "Primera"), ...TREE],
  });
  await inSide(page, "Temas").click();
  await expect(docTitle(page)).toHaveValue("Temas");
  await fromMenu(page, "Temas", "Borrar página");
  await expect(docTitle(page)).toHaveValue("Curso");
  await inSide(page, "Viaje").click();
  await expect(docTitle(page)).toHaveValue("Viaje");
  await fromMenu(page, "Viaje", "Borrar página");
  await expect(docTitle(page)).toHaveValue("Curso");
});

test("problem 146 · a page the server does not delete stays open, and nothing offers to undo it", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Viaje").click();
  const before = await allTops(page);
  await fault(page, { on: "DELETE api/pages/viaje", status: 500, error: "disk" });
  await fromMenu(page, "Viaje", "Borrar página");
  await expect(toast(page)).toContainText("No se pudo guardar la página");
  await expect(undo(page)).toHaveCount(0);
  await expect(docTitle(page)).toHaveValue("Viaje");
  expect(await tops(page)).toEqual(before);
});

test("problem 147 · deleting the open collection goes to the one above it and says so, with «Deshacer»", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await fromMenu(page, "Libros", "Nueva colección dentro");
  await page
    .getByRole("textbox", { name: "Nombre de la colección" })
    .pressSequentially("Temporal", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(page.locator(".cols-title")).toHaveText("Temporal");
  await fromMenu(page, "Temporal", "Borrar colección");
  await expect(page.locator(".cols-title")).toHaveText("📚Libros");
  await expect(toast(page)).toContainText("«Temporal» borrada");
  await undo(page).click();
  await expect(inSide(page, "Temporal")).toBeVisible();
});

test("problem 144 · «Mover a…» moves a page without a mouse, and «Deshacer» or Ctrl+Z puts it back", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Curso").click();
  await fromMenu(page, "Viaje", "Mover a…");
  const box = page.getByRole("dialog", { name: "Mover a… Viaje" });
  await expect(box.locator(".find-row")).toHaveText([/Curso/, /Temas/, /Tema uno/]);
  await page.keyboard.type("cur", { delay: 30 });
  await expect(box.locator(".find-row")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(toast(page)).toContainText("Página movida");
  await expect.poll(() => tops(page)).not.toContain("Viaje");
  await page.keyboard.press("Control+z");
  await expect.poll(() => tops(page)).toContain("Viaje");
  await expect(toast(page)).toHaveCount(0);
  // One that is under another goes to the first level too.
  await fromMenu(page, "Temas", "Mover a…");
  await page.getByRole("option", { name: "Al primer nivel" }).click();
  await expect.poll(() => tops(page)).toContain("Temas");
  await undo(page).click();
  await expect.poll(() => tops(page)).not.toContain("Temas");
});

test("task 228 · with the keyboard alone, a page goes under another from its «Más opciones»", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Viaje").focus();
  await page.keyboard.press("Shift+F10");
  const item = page.getByRole("menuitem", { name: "Mover a…" });
  for (let i = 0; i < 8 && !(await item.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press("ArrowDown");
  await expect(item).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Mover a… Viaje" })).toBeVisible();
  await page.keyboard.type("tema uno", { delay: 20 });
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Página movida");
  await expect.poll(() => tops(page)).not.toContain("Viaje");
});

test("problem 145 · «Duplicar» copies the page with its subpages below it, numbers the next one, and can be undone", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await fromMenu(page, "Curso", "Duplicar");
  await expect(docTitle(page)).toHaveValue("Curso (1)");
  await expect(toast(page)).toContainText("Página duplicada");
  await expect
    .poll(async () => (await tops(page)).slice(0, 3))
    .toEqual(["Curso", "Curso (1)", "Viaje"]);
  // Its subpages came with it, all the way down.
  const copy = side(page).locator(":scope > li", { hasText: "Curso (1)" });
  await expect(copy.locator(".nav-name")).toHaveText(["Curso (1)", "Temas", "Tema uno"]);
  await fromMenu(page, "Curso (1)", "Duplicar");
  await expect(docTitle(page)).toHaveValue("Curso (2)");
  await undo(page).click();
  await expect(inSide(page, "Curso (2)")).toHaveCount(0);
  await expect(docTitle(page)).toHaveValue("Curso (1)");
});

test("problem 144 · a page the server does not move goes back to its place and says so, also when its undo is refused", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  const before = await allTops(page);
  const move = async () => {
    await fromMenu(page, "Viaje", "Mover a…");
    await page.getByRole("option", { name: "Curso", exact: true }).click();
  };
  await fault(page, { on: "PUT api/pages/viaje", status: 500, error: "disk" });
  await move();
  await expect(toast(page)).toContainText("No se pudo guardar la página");
  await expect(undo(page)).toHaveCount(0);
  await expect.poll(() => tops(page)).toEqual(before);
  await fault(page, null);
  await move();
  await expect(toast(page)).toContainText("Página movida");
  await expect.poll(() => tops(page)).not.toContain("Viaje");
  // No answer at all: it stays where it is on the server, and the notice says it was not put back.
  await fault(page, { on: "PUT api/pages/viaje" });
  await undo(page).click();
  await expect(toast(page)).toContainText("No se pudo guardar la página");
  await expect.poll(() => tops(page)).not.toContain("Viaje");
});

test("problem 145 · a copy the server refuses leaves the page open and offers no «Deshacer»", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inSide(page, "Curso").click();
  const before = await allTops(page);
  await fault(page, { on: "POST api/pages/curso/copy", status: 500, error: "disk" });
  await fromMenu(page, "Curso", "Duplicar");
  await expect(toast(page)).toContainText("No se pudo guardar la página");
  await expect(undo(page)).toHaveCount(0);
  await expect(docTitle(page)).toHaveValue("Curso");
  await expect.poll(() => tops(page)).toEqual(before);
});

test("problem 136 · a sideways swipe that reaches a table's or a page's edge stays in Boni", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  const contained = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((e) => getComputedStyle(e).overscrollBehaviorX);
  await inSide(page, "Curso").click();
  expect(await contained(".content")).toBe("contain");
  await inSide(page, "Libros").click();
  await expect(page.locator(".cols-title")).toBeVisible();
  expect(await contained(".db-table-wrap")).toBe("contain");
  expect(await contained("html")).toBe("none");
});

test.describe("problem 234 · what a notice can undo", () => {
  const rows = (page: Page) =>
    page.locator(".db-table tbody tr").filter({ has: page.locator(".db-check") });
  const drop = async (page: Page, name: string) => {
    await page.getByRole("checkbox", { name: `Seleccionar: ${name}` }).click();
    await page.keyboard.press("Delete");
    await expect(page.locator(".db-table")).not.toContainText(name);
  };
  test("problem 234 · each delete has its own Undo, by the notice and by Ctrl+Z once it is gone", async ({
    page,
  }) => {
    await openApp(page, "/?still", { pages: TREE });
    await inSide(page, "Libros").click();
    const table = page.locator(".db-table");
    await drop(page, "Rayuela");
    await drop(page, "Ficciones");
    await undo(page).click();
    await expect(table).toContainText("Ficciones");
    // The first one's notice, which the second had covered, is back.
    await undo(page).click();
    await expect(table).toContainText("Rayuela");
    await drop(page, "Rayuela");
    await drop(page, "Ficciones");
    await expect(toast(page)).toHaveCount(0, { timeout: 15_000 });
    await page.keyboard.press("Control+z");
    await expect(table).toContainText("Ficciones");
    await expect(table).not.toContainText("Rayuela");
    await page.keyboard.press("Control+z");
    await expect(table).toContainText("Rayuela");
    await expect(rows(page)).toHaveCount(3);
  });

  test("problem 234 · a notice that comes back has its whole time again", async ({ page }) => {
    await page.clock.install();
    await openApp(page, "/?still", { pages: TREE });
    await inSide(page, "Libros").click();
    await drop(page, "Rayuela");
    await page.clock.runFor(4000);
    await drop(page, "Ficciones");
    await undo(page).click();
    await page.mouse.move(5, 5);
    await undo(page).blur();
    // Past the six seconds of the first time it was shown.
    await page.clock.runFor(4000);
    await undo(page).click();
    await expect(page.locator(".db-table")).toContainText("Rayuela");
  });

  test("problem 234 · the notice waits while the pointer or the focus is on it", async ({
    page,
  }) => {
    await page.clock.install();
    await openApp(page, "/?still", { pages: TREE });
    await inSide(page, "Libros").click();
    await drop(page, "Rayuela");
    await toast(page).hover();
    await page.clock.runFor(20_000);
    await expect(toast(page)).toBeVisible();
    await page.mouse.move(5, 5);
    await undo(page).focus();
    await page.clock.runFor(20_000);
    await expect(toast(page)).toBeVisible();
    await undo(page).blur();
    await page.clock.runFor(5_000);
    await expect(toast(page)).toHaveCount(0);
  });
});

test.describe("an account that leaves", () => {
  const ACCOUNT = ["Curso", "Viaje", "Libros"];
  const kept = (page: Page) =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([k]) => k.startsWith("boni:store:"))
        .map(([k, v]) => `${k} ${v}`)
        .join("\n"),
    );
  /** Boni in a plain browser, a page of the account shown and noted in «Recientes». */
  async function inside(page: Page) {
    await inBrowser(page);
    await openApp(page, "/?still", { pages: TREE });
    await inSide(page, "Curso").click();
    await expect(docTitle(page)).toHaveValue("Curso");
    await expect.poll(() => kept(page)).toContain("curso");
  }
  async function logOut(page: Page) {
    await page.locator(".sidebar").getByRole("button", { name: "Ajustes" }).click();
    await page
      .getByRole("dialog", { name: "Ajustes" })
      .getByRole("button", { name: "Cerrar sesión", exact: true })
      .click();
  }
  const nothingLeft = async (page: Page) => {
    for (const name of ACCOUNT)
      await expect(page.locator(".app").getByText(name, { exact: true })).toHaveCount(0);
    await expect(docTitle(page)).toHaveCount(0);
  };

  test("problem 119 · signing out takes the account's names off the screen and off the device, and offers to sign in", async ({
    page,
    context,
  }) => {
    await inside(page);
    await logOut(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Ajustes" })).toHaveCount(0);
    await nothingLeft(page);
    await expect(page.locator(".empty-state")).toContainText("Sesión cerrada");
    for (const name of [...ACCOUNT, "curso"])
      await expect.poll(() => kept(page)).not.toContain(name);
    // Opened again, as the next person finds it (the stand-in signs in at each load).
    const next = await context.newPage();
    await inBrowser(next);
    await next.addInitScript(() => localStorage.removeItem("boni:token"));
    await openApp(next, "/?still", { pages: TREE });
    await expect(next.locator(".empty-state")).toBeVisible();
    await nothingLeft(next);
    await page.locator(".empty-state").getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByRole("dialog", { name: "Ajustes" })).toBeVisible();
  });

  test("problem 230 · signed out in another tab, this one says so at once and keeps a message half written for its account", async ({
    page,
    context,
  }) => {
    await inside(page);
    await page.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
    await page.getByRole("textbox", { name: "Escribe a Boni…" }).click();
    await page.keyboard.type("Una pregunta a medias", { delay: 20 });
    const other = await context.newPage();
    await inBrowser(other);
    await openApp(other, "/?still", { pages: TREE });
    await logOut(other);
    await expect(page.locator(".empty-state")).toContainText("Sesión cerrada");
    await nothingLeft(page);
    await expect(page.locator(".app")).not.toContainText("Una pregunta a medias");
    // Another account does not see it; its own finds it again.
    const enter = (user: string) =>
      other.evaluate((user) => {
        const s = JSON.parse(localStorage.getItem("boni:settings") ?? "{}");
        localStorage.setItem("boni:settings", JSON.stringify({ ...s, user }));
        localStorage.setItem("boni:token", `invented-${user}`);
      }, user);
    const leave = () => other.evaluate(() => localStorage.removeItem("boni:token"));
    const asking = page.getByRole("textbox", { name: "Escribe a Boni…" });
    await enter("otra");
    await page.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
    await expect(asking).toHaveValue("");
    await leave();
    await expect(page.locator(".empty-state")).toBeVisible();
    await enter("ejemplo");
    await page.locator(".sidebar").getByRole("button", { name: "Conversación" }).click();
    await expect(asking).toHaveValue("Una pregunta a medias");
  });
});

test.describe("the phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const title = (page: Page) => page.locator(".m-large h1");
  const back = (page: Page) => page.getByRole("button", { name: "Atrás" });
  const list = (page: Page) => page.locator(".m-scroll");
  const top = (page: Page) => list(page).evaluate((e) => e.scrollTop);

  test("problem 127 · Back returns to where something was opened from: Inicio, or the page with the link", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      pages: [
        ...TREE,
        {
          id: "indice",
          title: "Índice",
          spec: { version: 1, blocks: [{ id: "l", type: "page", page: "viaje" }] },
        },
      ],
    });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Índice" }).tap();
    await page.locator(".doc-page-link", { hasText: "Viaje" }).tap();
    await expect(title(page).or(docTitle(page)).first()).toBeVisible();
    await back(page).tap();
    await expect(page.locator(".doc-page-link", { hasText: "Viaje" })).toBeVisible();
    await back(page).tap();
    await expect(title(page)).toHaveText("Páginas");
    // From Inicio, straight back to Inicio.
    await page.locator(".m-tabs").getByRole("button", { name: "Inicio" }).tap();
    await page.locator(".m-tile", { hasText: "Índice" }).tap();
    await expect(page.locator(".doc-page-link", { hasText: "Viaje" })).toBeVisible();
    await back(page).tap();
    await expect(title(page)).toHaveText("Inicio");
  });

  test("problems 127 and 253 · a record opened from «Hoy» goes back to Inicio, where it was", async ({
    page,
  }) => {
    const today = Array.from({ length: 14 }, (_, i) => ({
      id: i === 11 ? "r1" : `otro${i}`,
      type: "t_libro",
      collection: "Libros",
      title: i === 11 ? "Rayuela" : `Cita ${i}`,
      start: null,
      task: false,
      done: false,
      doneField: null,
    }));
    await openApp(page, "/?still", { pages: TREE, today });
    const item = page.locator("section", { hasText: "Hoy" }).locator(".m-item", {
      hasText: "Rayuela",
    });
    await item.scrollIntoViewIfNeeded();
    const was = await top(page);
    expect(was).toBeGreaterThan(100);
    await item.locator(".m-item-main").tap();
    await expect(page.locator(".row-doc")).toBeVisible();
    await back(page).tap();
    await expect(title(page)).toHaveText("Inicio");
    await expect.poll(async () => Math.abs((await top(page)) - was)).toBeLessThan(4);
  });

  test("problem 127 · an automation opened from its list goes back to the list", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      agent: BEFORE(),
      automations: [{ id: "a_ejemplo", name: "Revisar gastos", trigger: "manual" }],
    });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
    await page.getByText("Revisar gastos", { exact: true }).first().tap();
    await expect(page.getByRole("tab", { name: "Mapa" })).toHaveCount(0);
    await back(page).tap();
    await expect(page.getByRole("tab", { name: "Mapa" })).toBeVisible();
    await expect(page.getByText("Revisar gastos", { exact: true }).first()).toBeVisible();
  });

  test("problem 253 · a long list read whole is not cut to its first part on the way back", async ({
    page,
  }) => {
    await openApp(page, "/?still", { pages: TREE, books: 2500 });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    const all = page.locator(".m-swipe-row");
    await expect(all).toHaveCount(2000);
    await page.getByRole("button", { name: "Cargar el resto" }).tap();
    await expect(all).toHaveCount(2503);
    await all.last().locator(".m-item-main").tap();
    await expect(page.locator(".row-doc")).toBeVisible();
    await back(page).tap();
    await expect(title(page)).toHaveText("Libros");
    await page.waitForTimeout(500);
    await expect(all).toHaveCount(2503);
    await expect(all.last()).toBeInViewport();
  });

  test("problem 253 · a list on the phone shows by itself what another tab changed, and stays where it was", async ({
    page,
  }) => {
    await openApp(page, "/?still", { pages: TREE, books: 60, changes: true });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    const row = page.locator(".m-swipe-row", { hasText: "Rayuela" });
    await row.scrollIntoViewIfNeeded();
    const was = await top(page);
    await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela, otra vez" } });
    await expect(row).toContainText("Rayuela, otra vez", { timeout: 10_000 });
    expect(Math.abs((await top(page)) - was)).toBeLessThan(4);
  });

  test("problem 253 · a list gone back to is where it was, with its filter", async ({ page }) => {
    await openApp(page, "/?still", { pages: TREE, books: 120 });
    // A done box of its own: the list has what to see of it.
    await elsewhere(page, "PUT", "api/data/types/t_libro/roles", { roles: { done: "f_fav" } });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.getByRole("tab", { name: "Todas" }).tap();
    const row = page.locator(".m-swipe-row", { hasText: "Libro de ejemplo 80" });
    await row.scrollIntoViewIfNeeded();
    const was = await top(page);
    expect(was).toBeGreaterThan(500);
    await row.locator(".m-item-main").tap();
    await expect(page.locator(".row-doc")).toBeVisible();
    await back(page).tap();
    await expect(title(page)).toHaveText("Libros");
    await expect.poll(async () => Math.abs((await top(page)) - was)).toBeLessThan(4);
    await expect(row).toBeInViewport();
    await expect(page.getByRole("tab", { name: "Todas" })).toHaveAttribute("aria-selected", "true");
  });

  test("problem 144 · «Mover a…» is in the page's menu on the phone too", async ({ page }) => {
    await openApp(page, "/?still", { pages: TREE });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Viaje" }).tap();
    await page.getByRole("button", { name: "Más", exact: true }).tap();
    await page.getByRole("menuitem", { name: "Mover a…" }).tap();
    await page.getByRole("option", { name: "Curso", exact: true }).tap();
    await expect(toast(page)).toContainText("Página movida");
    const bodies = await page.evaluate(
      () => (window as unknown as { __bodies?: string[] }).__bodies ?? [],
    );
    expect(bodies.some((b) => b.startsWith("PUT") && b.includes('"parent":"curso"'))).toBe(true);
  });
});
