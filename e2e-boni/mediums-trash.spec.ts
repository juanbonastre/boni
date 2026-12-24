import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  fault,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * What is deleted comes back the way it went (Ctrl+Z, a row's own page, «Papelera» behind another tab), a value of
 * before is put back from «Historial», and a tab learns of what was done elsewhere as it comes back to the front
 * (task 220; the numbers are the test campaign's problems).
 */
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const PAGES: Options = {
  pages: [
    {
      id: "p1",
      title: "Notas",
      spec: { version: 1, blocks: [TEXT("a", "Uno"), TEXT("b", "Dos")] },
    },
    { id: "p2", title: "Viajes", spec: { version: 1, blocks: [TEXT("c", "Tres")] } },
  ] as FakePage[],
};
const side = (page: Page) => page.locator(".sidebar");
const inTree = (page: Page, name: string) =>
  side(page).getByRole("list", { name: "Páginas" }).getByRole("button", { name, exact: true });
const inRecent = (page: Page, name: string) =>
  side(page).getByRole("list", { name: "Recientes" }).getByRole("button", { name, exact: true });
const toast = (page: Page) => page.locator(".toast");
const first = (page: Page) => page.locator(".doc-blocks .blk-input").first();
const rowTitle = (page: Page) => page.locator(".row-doc .doc-title");
const notice = (page: Page) => page.getByTestId("stale-notice");
const more = (page: Page, name = "Más opciones") =>
  page.locator(".topbar").getByRole("button", { name });
const asked = async (page: Page, on: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(on));
const book = async (page: Page) =>
  (await elsewhere(page, "GET", "api/data/rows/r1")).body.row as {
    values: Record<string, unknown>;
    body: string;
  };
/** The window comes back to the front, as a browser says it. */
const front = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

async function open(page: Page, opts: Options = PAGES, name = "Notas") {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", opts);
  await openInTree(page, name);
}
async function openRayuela(page: Page, opts: Options = {}) {
  await open(page, opts, "Libros");
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await inFull(page);
  await expect(rowTitle(page)).toHaveValue("Rayuela");
}
async function deletePage(page: Page) {
  await more(page).click();
  await page.getByRole("menu").getByText("Borrar página", { exact: true }).click();
  await expect(toast(page)).toContainText("Borrado: ");
}

// ---------- Ctrl+Z after a deletion ----------
test("problem 148 · Ctrl+Z brings back the page just sent to the trash, with its notice up and once it is gone", async ({
  page,
}) => {
  await open(page);
  await deletePage(page);
  await expect(inTree(page, "Notas")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(inTree(page, "Notas")).toBeVisible();
  await expect(first(page)).toHaveText("Uno");
  await expect(toast(page)).toHaveCount(0);
  // Once more does nothing: there is nothing left to take back.
  await page.keyboard.press("Control+z");
  expect(await asked(page, "POST api/pages/p1/restore")).toHaveLength(1);

  await deletePage(page);
  await expect(toast(page)).toHaveCount(0, { timeout: 15_000 });
  await page.keyboard.press("Control+z");
  await expect(first(page)).toHaveText("Uno");
});

test("problem 148 · Ctrl+Z stays a field's and a text's own, and takes back first what was written after the deletion", async ({
  page,
}) => {
  await open(page);
  await deletePage(page);
  // In a field, the field's.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("via");
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Escape");
  await expect(inTree(page, "Notas")).toHaveCount(0);
  // In a page's text, what was typed there first; then the deletion, which left the user in that page.
  await openInTree(page, "Viajes");
  await first(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y cuatro");
  await expect(first(page)).toHaveText("Tres y cuatro");
  await page.keyboard.press("Control+z");
  await expect(first(page)).toHaveText("Tres");
  expect(await asked(page, "POST api/pages/p1/restore")).toEqual([]);
  await page.keyboard.press("Control+z");
  await expect(inTree(page, "Notas")).toBeVisible();
});

test("problem 148 · with the server refusing or no connection, Ctrl+Z after a deletion says so and the page waits in «Papelera»", async ({
  page,
}) => {
  await open(page);
  await deletePage(page);
  await fault(page, { on: "POST api/pages/p1/restore", status: 500, error: "disk" });
  await page.keyboard.press("Control+z");
  await expect(toast(page)).toHaveText("No se pudo guardar la página. Inténtalo de nuevo.");
  await fault(page, null);
  await side(page).getByRole("button", { name: "Papelera" }).click();
  await expect(page.getByRole("dialog", { name: "Papelera" })).toContainText("Notas");
  await page.keyboard.press("Escape");
  // The next one, with no connection.
  await deletePage(page);
  await page.evaluate(() => {
    (window as unknown as { __offline: boolean }).__offline = true;
  });
  await page.keyboard.press("Control+z");
  await expect(toast(page)).toHaveText(/^No se pudo guardar la página/);
  await expect(inTree(page, "Viajes")).toHaveCount(0);
});

// ---------- a row open as a page ----------
test("problem 311 · a row open as a page has a page's «…»: it goes to the trash from there, and comes back open with «Deshacer» or Ctrl+Z", async ({
  page,
}) => {
  await openRayuela(page);
  await rowTitle(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" 2");
  await more(page).focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu.locator(".menu-item")).toHaveText([
    "Historial",
    "Ver en el mapa",
    "Copiar enlace",
    "Borrar",
  ]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(more(page)).toBeFocused();
  await more(page).click();
  await menu.getByText("Borrar", { exact: true }).click();
  await expect(toast(page)).toContainText("Borrado: Rayuela");
  // Where it was: its collection, without it.
  await expect(page.locator(".db-table tbody tr")).toHaveCount(2);
  await expect(inRecent(page, "Rayuela 2")).toHaveCount(0);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(rowTitle(page)).toHaveValue("Rayuela 2");

  await more(page).click();
  await menu.getByText("Borrar", { exact: true }).click();
  await expect(page.locator(".db-table tbody tr")).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(rowTitle(page)).toHaveValue("Rayuela 2");
  await openInTree(page, "Libros");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
});

test("problem 311 · refused by the server, the row stays open and it is said; in English too", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { language: "en" });
  await side(page).getByRole("button", { name: "Libros", exact: true }).first().click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await inFull(page);
  await expect(rowTitle(page)).toHaveValue("Rayuela");
  await fault(page, { on: "DELETE api/data/rows/r1", status: 500, error: "disk" });
  await more(page, "More options").click();
  await page.getByRole("menu").getByText("Delete", { exact: true }).click();
  await expect(toast(page)).toBeVisible();
  await expect(toast(page)).not.toContainText("Deleted: Rayuela");
  await expect(rowTitle(page)).toHaveValue("Rayuela");
  await fault(page, null);
  await more(page, "More options").click();
  await page.getByRole("menu").getByText("Delete", { exact: true }).click();
  await expect(toast(page)).toContainText("Deleted: Rayuela");
});

// ---------- «Papelera» behind another tab ----------
test("problems 149 and 150 · «Papelera» says when each page went, and with the keyboard the focus goes in, stays inside and comes back", async ({
  page,
}) => {
  await open(page);
  await deletePage(page);
  const button = side(page).getByRole("button", { name: "Papelera" });
  await button.focus();
  await page.keyboard.press("Enter");
  const bin = page.getByRole("dialog", { name: "Papelera" });
  await expect(bin.locator(".find-row", { hasText: "Notas" })).toContainText(/\d/);
  await expect(bin).not.toContainText("esperan aquí");
  const inside = () => bin.evaluate((el) => el.contains(document.activeElement));
  await expect.poll(inside).toBe(true);
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await inside()).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(bin).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("problem 293 · a page another tab restored meanwhile is told as restored from «Papelera», and is in the sidebar", async ({
  page,
}) => {
  await open(page);
  await deletePage(page);
  await side(page).getByRole("button", { name: "Papelera" }).click();
  const bin = page.getByRole("dialog", { name: "Papelera" });
  await expect(bin).toContainText("Notas");
  await elsewhere(page, "POST", "api/pages/p1/restore", {});
  await bin.getByRole("button", { name: "Restaurar" }).click();
  await expect(toast(page)).toHaveText("Página restaurada");
  await expect(bin).toContainText("La papelera está vacía.");
  await page.keyboard.press("Escape");
  await expect(inTree(page, "Notas")).toBeVisible();
});

test("problem 292 · opening a page or a row another tab deleted says where it went and leaves what was open", async ({
  page,
}) => {
  await openRayuela(page, PAGES);
  await openInTree(page, "Notas");
  await elsewhere(page, "DELETE", "api/pages/p2");
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await inTree(page, "Viajes").click();
  await expect(toast(page)).toContainText("Página en la papelera");
  await expect(inTree(page, "Viajes")).toHaveCount(0);
  await expect(first(page)).toHaveText("Uno");
  await inRecent(page, "Rayuela").click();
  await expect(toast(page)).toContainText("Esa fila se borró. Si sigue en la papelera");
  await expect(inRecent(page, "Rayuela")).toHaveCount(0);
  await expect(first(page)).toHaveText("Uno");
});

// ---------- a tab that comes back ----------
test("problem 105 · back in front, a tab has the names, pages and deletions made in another one; with nothing changed it asks one thing", async ({
  page,
}) => {
  await openRayuela(page, PAGES);
  await openInTree(page, "Notas");
  await expect(first(page)).toHaveText("Uno");
  const before = (await recorded(page)).requests.length;
  await front(page);
  await expect.poll(async () => (await recorded(page)).requests.length).toBe(before + 1);
  expect((await recorded(page)).requests.at(-1)).toContain("GET api/data/changes?");

  await elsewhere(page, "PUT", "api/pages/p2", { title: "Escapadas" });
  await elsewhere(page, "PUT", "api/pages/p1", {
    title: "Apuntes",
    spec: { version: 1, blocks: [TEXT("a", "Uno de otra pestaña"), TEXT("b", "Dos")] },
  });
  await elsewhere(page, "POST", "api/pages", { title: "Recetas" });
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_titulo: "Rayuela A" } });
  await front(page);
  await expect(inTree(page, "Escapadas")).toBeVisible();
  await expect(inTree(page, "Recetas")).toBeVisible();
  await expect(inRecent(page, "Rayuela A")).toBeVisible();
  await expect(first(page)).toHaveText("Uno de otra pestaña");
  await expect(page.locator(".doc-title").first()).toHaveValue("Apuntes");

  await elsewhere(page, "DELETE", "api/pages/p2");
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await front(page);
  await expect(inTree(page, "Escapadas")).toHaveCount(0);
  await expect(inRecent(page, "Rayuela A")).toHaveCount(0);
});

test("problem 105 · the page or the row open here and deleted in another tab says so, and «Restaurar» brings it back", async ({
  page,
}) => {
  await openRayuela(page, PAGES);
  await elsewhere(page, "DELETE", "api/data/rows/r1");
  await front(page);
  await expect(notice(page)).toContainText("Fila borrada · Rayuela");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect(notice(page)).toHaveCount(0);
  expect((await book(page)).values.f_titulo).toBe("Rayuela");

  await openInTree(page, "Notas");
  await expect(first(page)).toHaveText("Uno");
  await elsewhere(page, "DELETE", "api/pages/p1");
  await front(page);
  await expect(notice(page)).toContainText("Página en la papelera · Notas");
  await notice(page).getByRole("button", { name: "Restaurar" }).click();
  await expect(notice(page)).toHaveCount(0);
  await expect(inTree(page, "Notas")).toBeVisible();
  await expect(first(page)).toHaveText("Uno");
  // Left without restoring it, its notice goes with it.
  await elsewhere(page, "DELETE", "api/pages/p1");
  await front(page);
  await expect(notice(page)).toBeVisible();
  await openInTree(page, "Viajes");
  await expect(notice(page)).toHaveCount(0);
});

test("problem 105 · what is being typed is not written over by what a tab takes in, and with no connection it tries again the next time", async ({
  page,
}) => {
  await open(page);
  await first(page).click();
  await page.keyboard.press("End");
  await elsewhere(page, "PUT", "api/pages/p1", {
    spec: { version: 1, blocks: [TEXT("a", "Uno"), TEXT("b", "Dos de otra pestaña")] },
  });
  await elsewhere(page, "PUT", "api/pages/p2", { title: "Escapadas" });
  await fault(page, { on: "GET api/data/changes" });
  await page.keyboard.type(" aquí");
  await front(page);
  await expect(inTree(page, "Viajes")).toBeVisible();
  await fault(page, null);
  await front(page);
  await page.keyboard.type(" mismo");
  await expect(inTree(page, "Escapadas")).toBeVisible();
  await expect(page.locator(".doc-blocks .blk-input")).toHaveText([
    "Uno aquí mismo",
    "Dos de otra pestaña",
  ]);
  const saved = async () =>
    JSON.stringify((await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks);
  await expect.poll(saved).toContain("Uno aquí mismo");
  expect(await saved()).toContain("Dos de otra pestaña");
  // The lists of one time the server failed to give are asked again the next, with nothing new to learn of.
  await elsewhere(page, "PUT", "api/pages/p2", { title: "Escapadas y viajes" });
  await fault(page, { on: "GET api/pages", status: 500 });
  const lists = async () => (await asked(page, "GET api/pages")).length;
  const had = await lists();
  await front(page);
  await expect.poll(lists).toBeGreaterThan(had);
  await fault(page, null);
  await expect(inTree(page, "Escapadas")).toBeVisible();
  await front(page);
  await expect(inTree(page, "Escapadas y viajes")).toBeVisible();
  // A name half typed is kept as well, in the page and in the sidebar.
  await page.locator(".doc-title").first().fill("Apuntes");
  await elsewhere(page, "PUT", "api/pages/p1", { title: "De otra pestaña" });
  await front(page);
  await expect(inTree(page, "Apuntes")).toBeVisible();
  await expect(page.locator(".doc-title").first()).toHaveValue("Apuntes");
});

// ---------- «Historial» and «Auditoría» ----------
const NAMES = {
  types: { t_libro: "Libros" },
  fields: { f_titulo: "Título", f_paginas: "Páginas", f_estado: "Estado" },
  titles: { r1: "Rayuela" },
};
const change = (seq: number, kind: string, more: Record<string, unknown> = {}) => ({
  seq,
  at: Date.UTC(2026, 9, 20, 9, seq),
  kind,
  by: "user:portatil",
  fields: [],
  body: false,
  ...more,
});
const HISTORY = {
  columns: null,
  seenBy: [],
  changes: [
    change(3, "create", { fields: ["f_titulo", "f_estado"] }),
    change(4, "update", {
      fields: ["f_paginas", "f_estado"],
      was: { f_paginas: 512, f_estado: "o_leyendo" },
    }),
    change(5, "update", { body: true, was: {} }),
  ],
  blame: [],
  names: NAMES,
};
const BACK = (was: Record<string, unknown>, after: unknown = HISTORY): Options => ({
  rayuelaBody: "Texto de ahora",
  agent: { "GET api/data/audit/rows/:id": [HISTORY, was, after] },
});
const panel = (page: Page) => page.getByRole("dialog", { name: "Historial" });
const history = async (page: Page) => {
  await more(page).click();
  await page.getByRole("menu").getByText("Historial", { exact: true }).click();
};

test("problem 312 · «Historial» puts back what a property held before, with «Deshacer»", async ({
  page,
}) => {
  await openRayuela(page, BACK({ values: { f_paginas: 512, f_estado: "o_leyendo" } }));
  const now = (await book(page)).values.f_paginas;
  await history(page);
  const back = page.getByRole("button", { name: "Recuperar: Páginas · 512" });
  await expect(back).toBeVisible();
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(toast(page)).toContainText("Valor recuperado");
  await expect.poll(async () => (await book(page)).values.f_paginas).toBe(512);
  // It holds that now: nothing to put back there, and the keyboard is still in the panel.
  await expect(back).toHaveCount(0);
  expect(await page.evaluate(() => !!document.activeElement?.closest(".audit-detail"))).toBe(true);
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(async () => (await book(page)).values.f_paginas).toBe(now);
  await expect(back).toBeVisible();
});

test("problem 312 · «Historial» puts back the text of before, with «Deshacer»", async ({
  page,
}) => {
  await openRayuela(page, BACK({ values: {}, body: "Texto de antes\n\nCon dos párrafos" }));
  await history(page);
  await page.getByRole("button", { name: "Recuperar: Texto", exact: true }).click();
  await expect(first(page)).toHaveText("Texto de antes");
  await expect.poll(async () => (await book(page)).body).toContain("Con dos párrafos");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect(first(page)).toHaveText("Texto de ahora");
  await expect.poll(async () => (await book(page)).body).toContain("Texto de ahora");
});

for (const away of [false, true])
  test(`task 245 · «Deshacer» of a text put back leaves what another window wrote since, ${away ? "from another note" : "on the note"}`, async ({
    page,
  }) => {
    await openRayuela(page, BACK({ values: {}, body: "Texto de antes\n\nCon dos párrafos" }));
    await history(page);
    await page.getByRole("button", { name: "Recuperar: Texto", exact: true }).click();
    await expect.poll(async () => (await book(page)).body).toContain("Con dos párrafos");
    await toast(page).hover();
    const now = (await book(page)).body as string;
    await elsewhere(page, "PUT", "api/data/rows/r1", { body: `${now.trimEnd()}\n\nDe allí.\n` });
    if (away)
      await page.locator(".sidebar").getByRole("button", { name: "Hoy", exact: true }).click();
    else {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(page.getByText("De allí.")).toBeVisible();
    }
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect.poll(async () => (await book(page)).body).toContain("Texto de ahora");
    expect((await book(page)).body).toContain("De allí.");
    expect((await book(page)).body).not.toContain("Con dos párrafos");
  });

test("problem 312 · a value the server refuses, or one changed in another tab, is not put back, and it says so", async ({
  page,
}) => {
  await openRayuela(page, BACK({ values: { f_paginas: 512 } }, { values: { f_paginas: 512 } }));
  const now = (await book(page)).values.f_paginas;
  await history(page);
  const back = page.getByRole("button", { name: "Recuperar: Páginas · 512" });
  await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-values" });
  await back.click();
  await expect(toast(page)).toBeVisible();
  await expect(toast(page)).not.toContainText("Valor recuperado");
  expect((await book(page)).values.f_paginas).toBe(now);
  await fault(page, null);
  await elsewhere(page, "PUT", "api/data/rows/r1", { values: { f_paginas: 700 } });
  await back.click();
  await expect(notice(page)).toContainText("Páginas: 512");
  expect((await book(page)).values.f_paginas).toBe(700);
});

/** Its next answers of «api/data/audit/rows» wait until `letGo`. */
const holdHistory = (page: Page) =>
  page.evaluate(() => {
    type Request = (m: string, p: string, b?: unknown) => Promise<unknown>;
    const w = window as unknown as { boniDesktop: { request: Request }; letGo: () => void };
    const request = w.boniDesktop.request.bind(w.boniDesktop);
    const gone = new Promise<void>((r) => {
      w.letGo = r;
    });
    w.boniDesktop.request = async (m, p, b) => {
      if (p.startsWith("api/data/audit/rows/")) await gone;
      return request(m, p, b);
    };
  });
const pageText = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks);

test("problem 312 · a text put back or taken back from another page is the row's: the page open by then keeps its own", async ({
  page,
}) => {
  await openRayuela(page, { ...PAGES, ...BACK({ values: {}, body: "Texto de antes" }) });
  await history(page);
  await page.getByRole("button", { name: "Recuperar: Texto", exact: true }).click();
  await expect.poll(async () => (await book(page)).body).toContain("Texto de antes");
  // Its «Deshacer», from a page.
  await openInTree(page, "Notas");
  await expect(first(page)).toHaveText("Uno");
  await toast(page).getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(async () => (await book(page)).body).toContain("Texto de ahora");
  await expect(first(page)).toHaveText("Uno");
  expect(await pageText(page)).toContain("Uno");
});

test("problem 312 · a text of before that arrives once the row was left is written nowhere", async ({
  page,
}) => {
  await openRayuela(page, { ...PAGES, ...BACK({ values: {}, body: "Texto de antes" }) });
  await history(page);
  const back = page.getByRole("button", { name: "Recuperar: Texto", exact: true });
  await expect(back).toBeVisible();
  await holdHistory(page);
  await back.click();
  await openInTree(page, "Notas");
  await expect(first(page)).toHaveText("Uno");
  await page.evaluate(() => (window as unknown as { letGo: () => void }).letGo());
  await first(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" y medio");
  await expect.poll(() => pageText(page)).toContain("Uno y medio");
  await expect(toast(page)).toHaveCount(0);
  expect((await book(page)).body).toContain("Texto de ahora");
});

test("problem 312 · a text of before the server refuses is never said to be put back", async ({
  page,
}) => {
  await openRayuela(page, BACK({ values: {}, body: "Texto de antes" }));
  await history(page);
  await fault(page, { on: "PUT api/data/rows/r1", status: 400, error: "bad-values" });
  await page.getByRole("button", { name: "Recuperar: Texto", exact: true }).click();
  await expect(toast(page)).toHaveText(/^No se pudo guardar/);
  expect((await book(page)).body).toContain("Texto de ahora");
});

const hand = (seq: number, kind: string) => {
  const { seq: _, ...c } = change(seq, kind);
  return { ...c, seqs: [seq], target: "r1", type: "t_libro" };
};
const AUDITED: Options = {
  agent: {
    "GET api/data/audit/rows/:id": [HISTORY],
    "GET api/data/audit/actions": [
      {
        actions: [],
        changes: [{ ...hand(5, "update"), fields: ["f_paginas"], body: true, undoable: true }],
        names: NAMES,
        more: true,
      },
      { actions: [], changes: [hand(3, "create")], names: NAMES, more: false },
    ],
    "GET api/data/audit/summary": [
      { from: 0, to: 0, activity: [], byType: [], totals: { reads: 0, writes: 2 } },
    ],
  },
};
test("problem 312 · from «Historial», «Auditoría» shows the changes made by hand in that collection, page after page, and opens the record", async ({
  page,
}) => {
  await openRayuela(page, AUDITED);
  await history(page);
  await page.getByRole("button", { name: "Ver la auditoría de la colección" }).click();
  const rows = page.locator(".audit-tr:not(.audit-th)");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Cambió · Páginas, el texto");
  await expect(rows.first()).toContainText("Libros · Rayuela");
  await page.getByRole("button", { name: "Cargar más" }).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText("Creó");
  await expect(page.getByRole("button", { name: "Cargar más" })).toHaveCount(0);
  const calls = await asked(page, "GET api/data/audit/actions?");
  expect(calls[0]).toContain("changes=1");
  expect(calls[0]).toContain("type=t_libro");
  expect(calls.at(-1)).toContain("beforeOp=5");
  await rows.first().getByRole("button", { name: "Rayuela", exact: true }).click();
  await expect(rowTitle(page)).toHaveValue("Rayuela");
});

test.describe("on the phone", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });
  test("problems 311 and 312 · at 412 px, a row's «Historial» puts back a value and its menu deletes it, each with «Deshacer»", async ({
    page,
  }) => {
    await openApp(page, "/?still", BACK({ values: { f_paginas: 512 } }));
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page.locator(".m-item-main", { hasText: "Libros" }).tap();
    await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
    const now = (await book(page)).values.f_paginas;
    const menu = async (name: string) => {
      await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
      await page.getByRole("menuitem", { name }).tap();
    };
    await menu("Historial");
    const back = panel(page).getByRole("button", { name: "Recuperar: Páginas · 512" });
    await back.tap();
    await expect.poll(async () => (await book(page)).values.f_paginas).toBe(512);
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(async () => (await book(page)).values.f_paginas).toBe(now);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await menu("Mover a la papelera");
    await expect(toast(page)).toContainText("Borrado: Rayuela");
    await toast(page).getByRole("button", { name: "Deshacer" }).tap();
    await expect.poll(async () => (await book(page)).values.f_titulo).toBe("Rayuela");
  });
});
