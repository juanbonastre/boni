import { devices, expect, type Locator, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  inBrowser,
  inFull,
  openApp,
  openInTree,
  pngOf,
  TEMPLATE,
} from "./fixtures.ts";

/**
 * The sidebar, the top bar, «Buscar» and the window's sizes (task 225): the smaller problems of the test campaign, each
 * by its number.
 */
const doc = (id: string, title: string, parent?: string, lines = 1): FakePage => ({
  id,
  title,
  ...(parent ? { parent } : {}),
  spec: {
    version: 1,
    blocks: Array.from({ length: lines }, (_, i) => ({
      id: `${id}-${i}`,
      type: "text",
      text: `Texto ${i} de ${title}`,
    })),
  },
});
const TREE = [doc("curso", "Curso"), doc("temas", "Temas", "curso"), doc("nota", "Nota", "temas")];

const side = (page: Page) => page.locator(".sidebar");
const list = (page: Page) => side(page).getByRole("list", { name: /^(Páginas|Pages)$/ });
const recent = (page: Page) => side(page).getByRole("list", { name: "Recientes" });
const inTree = (page: Page, name: string) => list(page).getByRole("button", { name, exact: true });
const place = (page: Page, name: string) =>
  side(page).locator(".nav-row", { hasText: name }).first();
const docTitle = (page: Page) => page.locator("textarea.doc-title");
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return b;
};
/** Where the words of an element start and end, not its box. */
const words = (l: Locator) =>
  l.evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const b = r.getBoundingClientRect();
    return { x: Math.round(b.left), right: Math.round(b.right) };
  });
const search = async (page: Page) => {
  await expect(list(page)).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
};
const field = (page: Page) => page.locator(".find-input input");

test("problem 340 · the top bar's name has one size and one left edge, and is written once", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: [doc("larga", "Larga", undefined, 60), ...TREE] });
  await expect(docTitle(page)).toHaveValue("Larga");
  const name = page.locator(".topbar h1");
  const current = name.locator(".crumb.current");
  // The page's own title is in view: the bar leaves its name to it until it is scrolled away.
  await expect(current).toHaveCSS("opacity", "0");
  await page.locator(".content").evaluate((el) => el.scrollTo(0, 600));
  await expect(current).toHaveCSS("opacity", "1");
  const said = await words(current);
  // The pages above it stay, without a bar at their end.
  await inTree(page, "Temas").click();
  await expect(docTitle(page)).toHaveValue("Temas");
  await expect(current).toHaveCSS("opacity", "0");
  await expect(name.getByRole("button", { name: "Curso" })).toBeVisible();
  await expect(name.locator(".crumb-sep")).toHaveCSS("opacity", "0");
  // Where the screen has no large title the bar says it, as big and from the same edge; a collection starts there too (475).
  await place(page, "Conversación").click();
  await expect(name).toHaveText("Conversación");
  await expect(name).toHaveCSS("opacity", "1");
  await expect(name).toHaveCSS("font-size", "14px");
  await expect(current).toHaveCount(0);
  expect((await words(name)).x).toBe(said.x);
  await place(page, "Mis datos").click();
  await expect(name).toHaveCSS("opacity", "0");
  // Once its rows are in: a collection is as wide as its table, centred (decided 2026-10-30), and this one fills it.
  await expect(page.locator(".db-table tbody tr").first()).toBeVisible();
  expect(Math.abs((await words(page.locator(".cols-title"))).x - said.x)).toBeLessThanOrEqual(1);
  await place(page, "Automatizaciones").click();
  await expect(page.locator(".flows-head h1")).toBeVisible();
  await expect(name).toHaveCSS("opacity", "0");
});

for (const [language, says] of [
  ["es", { chat: "Conversación", data: "Mis datos", none: "Sin título", add: "Nueva página" }],
  ["en", { chat: "Conversation", data: "My data", none: "Untitled", add: "New page" }],
] as const)
  test(`problem 376 · the browser's tab is called as the screen (${language})`, async ({
    page,
  }) => {
    await openApp(page, "/?still", { language, pages: TREE });
    await expect(page).toHaveTitle("Curso · Boni");
    await inTree(page, "Libros").click();
    await expect(page).toHaveTitle("Libros · Boni");
    // Beside its table the screen is still the table (task 231).
    await page.getByText("Rayuela", { exact: true }).first().click();
    await expect(docTitle(page)).toHaveValue("Rayuela");
    await expect(page).toHaveTitle("Libros · Boni");
    await inFull(page);
    await expect(page).toHaveTitle("Rayuela · Boni");
    await place(page, says.chat).click();
    await expect(page).toHaveTitle(`${says.chat} · Boni`);
    await place(page, says.data).click();
    await expect(page).toHaveTitle(`${says.data} · Boni`);
    await side(page).getByRole("button", { name: says.add }).first().click();
    await expect(page).toHaveTitle(`${says.none} · Boni`);
    await page.keyboard.type("Horario", { delay: 30 });
    await expect(page).toHaveTitle("Horario · Boni");
  });

test("problems 341 and 142 · every choice of a page's menu has its icon", async ({ page }) => {
  await openApp(page, "/?still", { pages: TREE });
  await inTree(page, "Curso").click({ button: "right" });
  const rows = page.locator(".pop-box").getByRole("menuitem");
  await expect(rows.first()).toHaveText("Cambiar nombre");
  await expect(rows.locator(".menu-icon svg")).toHaveCount(await rows.count());
  await page.keyboard.press("Escape");
  await inTree(page, "Libros").click({ button: "right" });
  await expect(rows.first()).toHaveText("Nueva nota");
  await expect(rows.locator(".menu-icon svg")).toHaveCount(await rows.count());
});

test("problem 359 · every row of the sidebar has one left edge, one height and one size of text", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await inTree(page, "Libros").click();
  const rows = [
    place(page, "Buscar"),
    place(page, "Mis datos"),
    recent(page).locator(".chart-row").first(),
    list(page).locator(".chart-row").first(),
    side(page).getByRole("button", { name: "Papelera" }),
    side(page).getByRole("button", { name: "Ajustes" }),
  ];
  const seen = await Promise.all(
    rows.map(async (row) => ({
      height: (await box(row)).height,
      icon: Math.round((await box(row.locator("svg, span.page-icon").first())).x),
      text: (await words(row.locator(".nav-name"))).x,
      size: await row.locator(".nav-name").evaluate((el) => getComputedStyle(el).fontSize),
    })),
  );
  const first = seen[0];
  for (const x of seen) {
    expect(x).toMatchObject({ height: first?.height, size: first?.size });
    // An icon a pixel narrower than another is centred in its place.
    expect(Math.abs(x.icon - (first?.icon ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs(x.text - (first?.text ?? 0))).toBeLessThanOrEqual(1);
  }
});

test("problem 476 · a long tree scrolls under «Buscar» and Boni's places, and a row's menu moves nothing", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: Array.from({ length: 60 }, (_, i) => doc(`p${i}`, `Hoja ${i}`)),
  });
  await expect(inTree(page, "Hoja 59")).toBeAttached();
  const scroll = page.locator(".sidebar-scroll");
  const before = await box(place(page, "Mis datos"));
  await inTree(page, "Hoja 40").scrollIntoViewIfNeeded();
  expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(300);
  expect(await box(place(page, "Mis datos"))).toEqual(before);
  await expect(place(page, "Buscar")).toBeInViewport({ ratio: 1 });
  const at = await scroll.evaluate((el) => el.scrollTop);
  await inTree(page, "Hoja 40").click({ button: "right" });
  await expect(page.locator(".pop-box")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".pop-box")).toHaveCount(0);
  expect(await scroll.evaluate((el) => el.scrollTop)).toBe(at);
});

test("problem 370 · a page over one inside it is no place to drop it; over another it is", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: [...TREE, doc("otra", "Otra")] });
  const row = (name: string) =>
    list(page)
      .locator(".page-row")
      .filter({ has: page.getByRole("button", { name, exact: true }) });
  /** Whether the row takes what is held over it: a drop is allowed only where `dragover` is prevented. */
  const takes = (l: Locator) =>
    l.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const over = new DragEvent("dragover", {
        bubbles: true,
        cancelable: true,
        clientX: r.left + 40,
        clientY: r.top + r.height / 2,
        dataTransfer: new DataTransfer(),
      });
      return !el.dispatchEvent(over);
    });
  await row("Curso").evaluate((el) =>
    el.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, dataTransfer: new DataTransfer() }),
    ),
  );
  await expect(row("Curso")).toHaveClass(/dragging/);
  expect(await takes(row("Otra"))).toBe(true);
  await expect(row("Otra")).toHaveClass(/drop-inside/);
  for (const name of ["Temas", "Nota", "Curso"]) {
    expect(await takes(row(name))).toBe(false);
    await expect(list(page).locator("[class*=' drop-']")).toHaveCount(0);
  }
});

test("problems 371 and 530 · «Recientes» has the page just made, and each by its name of now", async ({
  page,
}) => {
  await openApp(page, "/?still", { sharedPages: true, pages: TREE });
  await side(page).getByRole("button", { name: "Nueva página" }).click();
  await expect(recent(page).locator(".nav-name").first()).toHaveText("Sin título");
  await page.keyboard.type("Compra", { delay: 30 });
  await expect(recent(page).locator(".nav-name").first()).toHaveText("Compra");
  // A subpage too, from its «+».
  await list(page).locator(".page-row").filter({ hasText: "Curso" }).hover();
  await list(page).getByRole("button", { name: "Añadir subpágina: Curso" }).click();
  await expect(recent(page).locator(".nav-name").nth(1)).toHaveText("Compra");
  // A row named after it was visited: on its page, and then in its table.
  await inTree(page, "Libros").click();
  await page.getByText("Rayuela", { exact: true }).first().click();
  await docTitle(page).fill("Rayuela anotada");
  await docTitle(page).press("Enter");
  await inFull(page);
  await expect(recent(page).locator(".nav-name").first()).toHaveText("Rayuela anotada");
  await inTree(page, "Libros").click();
  await page.locator(".db-title-open", { hasText: "Rayuela anotada" }).dblclick();
  await page.locator(".db-table .db-input").fill("Rayuela leída");
  await page.keyboard.press("Enter");
  await expect(recent(page).getByRole("button", { name: "Rayuela leída" })).toBeVisible();
  await page.reload();
  await expect(recent(page).getByRole("button", { name: "Rayuela leída" })).toBeVisible();
});

test("problem 372 · notes with a number are in its order in the sidebar", async ({ page }) => {
  await openApp(page, "/?still", {
    treeNotes: [1, 10, 11, 19, 2, 20, 3].map((n) => ({
      id: `n${n}`,
      type: "t_private_documentos",
      title: `Artículo ${n}`,
    })),
  });
  await list(page).getByRole("button", { name: "Mostrar subpáginas: Documentos" }).click();
  await expect(list(page).locator(".nav-name", { hasText: "Artículo" })).toHaveText(
    [1, 2, 3, 10, 11, 19, 20].map((n) => `Artículo ${n}`),
  );
});

test("problems 373 and 447 · what is folded by hand stays folded after a reload", async ({
  page,
}) => {
  await openApp(page, "/?still", { sharedPages: true, pages: [...TREE, TEMPLATE("uso-ia")] });
  await inTree(page, "Nota").click();
  await list(page).getByRole("button", { name: "Ocultar subpáginas: Curso" }).click();
  await expect(inTree(page, "Temas")).toHaveCount(0);
  await page.reload();
  await expect(docTitle(page)).toHaveValue("Nota");
  await expect(inTree(page, "Libros")).toBeVisible();
  await expect(inTree(page, "Temas")).toHaveCount(0);
  // Opening something inside unfolds what is above it, as ever.
  await inTree(page, "Libros").click();
  await recent(page).getByRole("button", { name: "Nota" }).click();
  await expect(inTree(page, "Nota")).toBeVisible();

  await openInTree(page, "Uso de la IA");
  await expect(docTitle(page)).toHaveValue("Uso de la IA");
  await side(page).getByRole("button", { name: "Páginas", exact: true }).click();
  await expect(list(page)).toHaveCount(0);
  await page.reload();
  await expect(docTitle(page)).toHaveValue("Uso de la IA");
  await expect(recent(page)).toBeVisible();
  await expect(list(page)).toHaveCount(0);
});

test("problem 447 · the first page a new account opens on is still shown in the sidebar, inside «Boni»", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: [TEMPLATE("uso-ia")] });
  await expect(docTitle(page)).toHaveValue("Uso de la IA");
  await expect(inTree(page, "Uso de la IA")).toBeVisible();
});

test("problem 352 · a reload comes back to the screen it was on, and Back still goes to the one before", async ({
  page,
}) => {
  await inBrowser(page);
  await page.goto("about:blank");
  await openApp(page, "/?still", { sharedPages: true, pages: TREE });
  await expect(docTitle(page)).toHaveValue("Curso");
  // The browser has the screen: a reload before that is the next test's.
  const steps = (n: number) =>
    expect.poll(() => page.evaluate(() => history.state?.boniBack ?? 0)).toBe(n);
  for (const [n, name] of ["Conversación", "Mis datos", "Automatizaciones"].entries()) {
    await place(page, name).click();
    await steps(n + 1);
    await page.reload();
    await expect(page.locator(".nav-row.active")).toHaveText(name);
    await expect(page.locator(".topbar h1")).toHaveText(name);
  }
  await expect(page.locator(".db-table")).toBeVisible();
  // A record comes back with what it says.
  await inTree(page, "Libros").click();
  await page.getByText("Rayuela", { exact: true }).first().click();
  await inFull(page);
  await expect(docTitle(page)).toHaveValue("Rayuela");
  await steps(5);
  await page.reload();
  await expect(docTitle(page)).toHaveValue("Rayuela");
  await page.goBack();
  await expect(page.locator(".cols-title")).toContainText("Libros");
  await page.goBack();
  await expect(page.locator(".nav-row.active")).toHaveText("Automatizaciones");
  // Esc, as before the reload: from a place to the last page.
  await page.reload();
  await expect(page.locator(".nav-row.active")).toHaveText("Automatizaciones");
  await page.keyboard.press("Escape");
  await expect(docTitle(page)).toHaveValue("Curso");
});

test("problem 352 · reloaded right as a screen opens, each Back still goes to the one before", async ({
  page,
}) => {
  await inBrowser(page);
  await page.goto("about:blank");
  await openApp(page, "/?still", { sharedPages: true, pages: TREE });
  await expect(docTitle(page)).toHaveValue("Curso");
  const names = ["Conversación", "Mis datos", "Automatizaciones"];
  for (const name of names) {
    // As the page goes, before the browser's history has the screen.
    await place(page, name).evaluate((el: HTMLElement) =>
      window.addEventListener("beforeunload", () => el.click(), { once: true }),
    );
    await page.reload();
    await expect(page.locator(".nav-row.active")).toHaveText(name);
  }
  for (const name of names.slice(0, -1).reverse()) {
    await page.goBack();
    await expect(page.locator(".nav-row.active")).toHaveText(name);
  }
  await page.goBack();
  await expect(docTitle(page)).toHaveValue("Curso");
});

test("problem 352 · with an entry the browser repeated as it reloaded, Back is still one screen", async ({
  page,
}) => {
  await inBrowser(page);
  await page.goto("about:blank");
  await openApp(page, "/?still", { sharedPages: true, pages: TREE });
  await expect(docTitle(page)).toHaveValue("Curso");
  for (const name of ["Conversación", "Mis datos"]) {
    await place(page, name).click();
    await expect(page.locator(".nav-row.active")).toHaveText(name);
  }
  // What a reload a few milliseconds behind the last screen leaves.
  await page.evaluate(() => history.pushState(history.state, ""));
  await page.reload();
  await expect(page.locator(".nav-row.active")).toHaveText("Mis datos");
  await page.goBack();
  await expect(page.locator(".nav-row.active")).toHaveText("Conversación");
  await page.goBack();
  await expect(docTitle(page)).toHaveValue("Curso");
});

test("problem 352 · another tab keeps its own screen, and a page deleted meanwhile gives way to another", async ({
  page,
}) => {
  await openApp(page, "/?still", { sharedPages: true, pages: TREE });
  await place(page, "Mis datos").click();
  const other = await page.context().newPage();
  await openApp(other, "/?still", { sharedPages: true, pages: TREE });
  await inTree(other, "Nota").click();
  await expect(docTitle(other)).toHaveValue("Nota");
  await page.reload();
  await expect(page.locator(".nav-row.active")).toHaveText("Mis datos");
  await elsewhere(page, "DELETE", "api/pages/nota");
  await other.reload();
  await expect(docTitle(other)).toHaveValue("Curso");
});

for (const [language, label] of [
  ["es", "Ancho de la barra lateral"],
  ["en", "Sidebar width"],
] as const)
  test(`problem 374 · the sidebar's edge changes its width, which is kept (${language})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    const opts = { language, sharedPages: true, pages: TREE };
    await openApp(page, "/?still", opts);
    const edge = page.getByRole("separator", { name: label });
    const wide = () => box(side(page)).then((b) => b.width);
    await expect(edge).toHaveAttribute("aria-valuenow", "252");
    const at = await box(edge);
    await page.mouse.move(at.x + at.width / 2, 400);
    await page.mouse.down();
    await page.mouse.move(400, 400, { steps: 5 });
    await page.mouse.up();
    await expect(edge).toHaveAttribute("aria-valuenow", /^(399|40[01])$/);
    expect(Math.abs((await wide()) - 400)).toBeLessThanOrEqual(1);
    // With the keys, up to its ends.
    await page.keyboard.press("ArrowLeft");
    await expect(edge).toHaveAttribute("aria-valuenow", /^38[345]$/);
    await page.keyboard.press("End");
    await expect(edge).toHaveAttribute("aria-valuenow", "480");
    await page.reload();
    await expect.poll(wide).toBe(480);
    await edge.focus();
    await page.keyboard.press("Home");
    await expect.poll(wide).toBe(200);
    await edge.dblclick();
    await expect.poll(wide).toBe(252);
    // A smaller window never leaves the page without its room for a wide sidebar.
    await page.keyboard.press("End");
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(async () => (await box(page.locator(".main"))).width).toBeGreaterThan(600);
  });

test("problem 508 · with a panel open the sidebar stays only while the page keeps its room", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await openApp(page, "/?still", { pages: TREE });
  await page
    .locator(".topbar")
    .getByRole("button", { name: /^Bandeja/ })
    .click();
  await expect(page.locator(".inbox-panel")).toBeVisible();
  const main = () => box(page.locator(".main")).then((b) => b.width);
  await expect(side(page)).toHaveCount(0);
  for (const width of [1100, 1101, 1200, 1280, 1500]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(main, { message: `${width}` }).toBeGreaterThanOrEqual(640);
  }
  await expect(side(page)).toBeVisible();
});

test("problem 507 · in a narrow window nothing of the page is under Boni's circle", async ({
  page,
}) => {
  const pages: FakePage[] = [
    {
      id: "ancha",
      title: "Ancha",
      spec: {
        version: 1,
        full: true,
        blocks: [{ id: "g", type: "chart", chart: "monthly-spending" }],
      },
    },
    doc("lectura", "Lectura", undefined, 40),
  ];
  await openApp(page, "/?still", { pages });
  const circle = page.locator(".boni-circle");
  /** How far `what` ends from where the circle starts. */
  const free = (what: Locator) =>
    expect
      .poll(async () => {
        const [a, b] = [await box(what), await box(circle)];
        return b.x - a.x - a.width;
      })
      .toBeGreaterThanOrEqual(0);
  for (const [width, panel] of [
    [800, false],
    [660, false],
    [1280, true],
  ] as const) {
    await page.setViewportSize({ width: 1280, height: 700 });
    await inTree(page, "Ancha").click();
    await page.setViewportSize({ width, height: 700 });
    if (panel)
      await page
        .locator(".topbar")
        .getByRole("button", { name: /^Bandeja/ })
        .click();
    await free(page.locator(".doc-chart").first());
    await page.setViewportSize({ width: 1280, height: 700 });
    await inTree(page, "Lectura").click();
    await page.setViewportSize({ width, height: 700 });
    await free(page.locator(".doc-blocks"));
    await page.setViewportSize({ width: 1280, height: 700 });
    await inTree(page, "Libros").click();
    await page.setViewportSize({ width, height: 700 });
    await free(page.locator(".content .doc"));
  }
});

test("problems 375 and 477 · Boni's own have one line icon everywhere; an emoji its owner chose stays", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: [
      doc("curso", "Curso"),
      { ...doc("viaje", "Viaje"), icon: "🧾" },
      TEMPLATE("uso-ia"),
      { ...TEMPLATE("registro"), icon: "🚀" },
    ],
  });
  const drawn = (l: Locator) => l.locator("svg:not(.page-chev)").first().getAttribute("class");
  const row = (l: Locator, name: string) => l.locator(".chart-row", { hasText: name });
  await openInTree(page, "Uso de la IA");
  await expect(docTitle(page)).toHaveValue("Uso de la IA");
  for (const place of [
    row(list(page), "Uso de la IA"),
    row(recent(page), "Uso de la IA"),
    page.locator(".doc-icon"),
  ])
    expect(await drawn(place)).toContain("lucide-bot");
  await openInTree(page, "Llamadas a modelos");
  expect(await drawn(row(list(page), "Llamadas a modelos"))).toContain("lucide-bot");
  expect(await drawn(row(recent(page), "Llamadas a modelos"))).toContain("lucide-bot");
  await expect(side(page)).not.toContainText("🤖");
  // His own, on his page and on one of Boni's.
  await expect(row(list(page), "Viaje")).toContainText("🧾");
  await expect(row(list(page), "Registro")).toContainText("🚀");
  await search(page);
  await page.keyboard.type("uso de la", { delay: 30 });
  expect(await drawn(page.locator(".find-row", { hasText: "Uso de la IA" }))).toContain(
    "lucide-bot",
  );
});

test("problems 377 and 490 · «Buscar»: its field keeps its height, on the edge of its rows; «Papelera» on one too", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    pages: Array.from({ length: 60 }, (_, i) => doc(`c${i}`, `Clase ${i}`)),
  });
  await expect(inTree(page, "Clase 1")).toBeVisible();
  await search(page);
  await page.keyboard.type("zzzz", { delay: 30 });
  await expect(page.locator(".find-none")).toBeVisible();
  const few = await box(page.locator(".find-input"));
  await field(page).fill("clase");
  await expect(page.locator(".find-row").nth(40)).toBeAttached();
  const many = await box(page.locator(".find-input"));
  expect(many).toEqual(few);
  const mid = (b: { x: number; width: number }) => b.x + b.width / 2;
  const row = page.locator(".find-row").first();
  const glass = await box(page.locator(".find-input svg"));
  expect(Math.abs(mid(glass) - mid(await box(row.locator("svg"))))).toBeLessThanOrEqual(0.5);
  expect(
    Math.abs((await box(field(page))).x - (await words(row.locator(".find-name"))).x),
  ).toBeLessThanOrEqual(1);
  await expect(page.locator(".find-box")).toHaveCSS("border-radius", "14px");
  await page.keyboard.press("Escape");
  await side(page).getByRole("button", { name: "Papelera" }).click();
  const head = await words(page.locator(".find-head h2"));
  expect((await words(page.locator(".find-none"))).x).toBe(head.x);
});

test("problems 378 and 540 · a search past its limit is cut and says so; one of signs finds the title that is them", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    titled: [{ id: "s1", type: "t_agenda", collection: "Agenda", title: "'; --", updated: 1 }],
  });
  await search(page);
  await page.keyboard.type("'; --", { delay: 30 });
  await expect(page.locator(".find-row")).toHaveText([/'; --/]);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(() => navigator.clipboard.writeText("rayuela ".repeat(40)));
  await field(page).press("Control+a");
  await field(page).press("Control+v");
  await expect(page.locator(".toast")).toContainText("200");
  await expect(page.locator(".toast")).toBeInViewport({ ratio: 1 });
  expect((await field(page).inputValue()).length).toBe(200);
  await expect(page.locator(".find-row", { hasText: "Rayuela" })).toBeVisible();
  // The server refusing it all the same is not «Sin resultados» (problem 296).
  await expect(page.locator(".find-none")).toHaveCount(0);
});

test("problem 379 · two notes of one title are told apart", async ({ page }) => {
  const note = (id: string, updated: number, says?: Record<string, unknown>) => ({
    id,
    type: "t_private_documentos",
    collection: "Documentos",
    title: "Mismo título",
    updated,
    ...(says ? { says } : {}),
  });
  await openApp(page, "/?still", {
    titled: [
      note("a", Date.UTC(2024, 2, 5, 9), { words: "Lista de la compra" }),
      note("b", Date.UTC(2024, 2, 5, 9), { words: "Ideas del viaje" }),
      note("c", Date.UTC(2024, 2, 6, 9)),
      note("d", Date.UTC(2024, 10, 7, 9)),
    ],
  });
  await search(page);
  await page.keyboard.type("mismo titulo", { delay: 30 });
  await expect(page.locator(".find-row .find-path")).toHaveText([
    "Documentos · Lista de la compra",
    "Documentos · Ideas del viaje",
    /Documentos · 6 mar 2024/,
    /Documentos · 7 nov 2024/,
  ]);
});

test("problem 464 · the arrows say which result is marked, and Tab does not go through them", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: TREE });
  await search(page);
  const input = page.getByRole("combobox", { name: "Buscar páginas" }).or(field(page));
  await expect(page.locator(".find-row")).toHaveCount(3);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(input).toHaveAttribute("role", "combobox");
  const marked = await input.getAttribute("aria-activedescendant");
  const option = page.locator(`[id="${marked}"]`);
  await expect(option).toHaveAttribute("aria-selected", "true");
  await expect(option).toContainText("Nota");
  await expect(input).toHaveAttribute("aria-controls", "find-list");
  await page.keyboard.press("Tab");
  await expect(page.locator(".find-row:focus")).toHaveCount(0);
});

const TRICK = "Q9inv\u202efdp.exe";
const SHOWN = "Q9inv⟦U+202E⟧fdp.exe";
test("problem 541 · a file's name shows the character that turns it round, wherever it is read", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    archive: true,
    fileTitles: { a1: TRICK },
    treeNotes: [{ id: "a1", type: "t_archivo", title: TRICK }],
    titled: [{ id: "a1", type: "t_archivo", collection: "Archivos", title: TRICK, updated: 1 }],
    pages: [
      {
        ...doc("p", "Con archivo"),
        spec: { version: 1, blocks: [{ id: "f", type: "file", file: "a1", name: TRICK }] },
      },
    ],
  });
  await expect(page.locator(".doc-file-name")).toHaveText(SHOWN);
  await inTree(page, "Archivos").click();
  const cell = page.locator(".db-title-open", { hasText: "Q9inv" });
  await expect(cell).toHaveText(SHOWN);
  await expect(cell).toHaveAccessibleName(`Título: ${SHOWN}`);
  await list(page).getByRole("button", { name: "Mostrar subpáginas: Archivos" }).click();
  await expect(inTree(page, SHOWN)).toBeVisible();
  await inTree(page, SHOWN).click();
  await expect(docTitle(page)).toHaveValue(SHOWN);
  await expect(page).toHaveTitle(`${SHOWN} · Boni`);
  await expect(recent(page).locator(".nav-name").first()).toHaveText(SHOWN);
  // Written, it is the name it has, and left untouched it stays so.
  await docTitle(page).focus();
  await expect(docTitle(page)).toHaveValue(TRICK);
  await docTitle(page).blur();
  await expect(docTitle(page)).toHaveValue(SHOWN);
  await search(page);
  await page.keyboard.type("q9inv", { delay: 30 });
  await expect(page.locator(".find-name", { hasText: "Q9inv" })).toHaveText(SHOWN);
});

test.describe("on the phone", () => {
  const { viewport: _, defaultBrowserType: __, ...pixel } = devices["Pixel 7"];
  test.use({ ...pixel, viewport: { width: 390, height: 844 } });

  test("problems 376, 477 and 541 · the tab's name, Boni's icons and a file's name there too", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      archive: true,
      fileTitles: { a1: TRICK },
      images: { count: 0, png: pngOf(10, 10) },
      pages: [...TREE, TEMPLATE("uso-ia")],
    });
    await expect(page.locator(".m-large h1")).toHaveText("Inicio");
    await expect(page).toHaveTitle("Boni");
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await expect(page).toHaveTitle("Mis datos · Boni");
    const own = page.locator(".m-item", { hasText: "Uso de la IA" });
    await expect(own.locator("svg.lucide-bot")).toBeVisible();
    await expect(own).not.toContainText("🤖");
    await page.locator(".m-item-main", { hasText: "Archivos" }).tap();
    await expect(page.locator(".m-item-title", { hasText: "Q9inv" })).toHaveText(SHOWN);
    await expect(page).toHaveTitle("Archivos · Boni");
  });
});
