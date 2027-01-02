import { mkdirSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  LONG_SENDER,
  MAIL,
  MAP,
  MODELS,
  PROPOSALS,
  ROW_HISTORY,
  ROW_HISTORY_AUTOMATION,
} from "./agent-scenarios.ts";
import { audit } from "./audit.ts";
import { LEER_CORREO } from "./automation-data.ts";
import { EXAMPLES, emit, iconsWhole, openApp, recorded, touch } from "./fixtures.ts";

/**
 * The phone (narrower than 640 px; the Android app), made for the phone (docs/design-guide.md, «El móvil»): four
 * places below, a + button for capturing and creating, large titles, lists for a thumb, sheets from below. A
 * phone-sized touch screen; taps and swipes are real touches (Chromium turns them into pointer events with
 * pointerType "touch", as the Android WebView does).
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });
test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

const body = (request: string) => JSON.parse(request.split(" ").slice(2).join(" "));
const sent = async (page: Page, prefix: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(prefix));
/** The sheet a form or an editor opens in. */
const sheet = (page: Page) => page.locator(".m-sheet");
/** A sheet from below: «Crear», a row's menu, a note's properties. */
const below = (page: Page) => page.locator(".m-bottom-sheet");
const title = (page: Page) => page.locator(".m-large h1");
const tab = (page: Page, name: string) =>
  page
    .locator(".m-tabs")
    .getByRole("button", { name: new RegExp(`^${name}`) })
    .tap();
const create = async (page: Page) => {
  await page.locator(".m-fab").tap();
  await expect(below(page).locator(".m-sheet-head h2")).toHaveText("Crear");
};
const height = async (el: Locator) => (await el.boundingBox())!.height;
const PERSON = JSON.parse(EXAMPLES["options-people.json"]!).options[0];

const TODAY = [
  {
    id: "r2",
    type: "t_libro",
    collection: "Libros",
    title: "Ficciones",
    start: null,
    task: false,
    done: false,
    doneField: null,
  },
  {
    id: "r1",
    type: "t_libro",
    collection: "Libros",
    title: "Rayuela",
    start: "10:00",
    task: true,
    done: false,
    doneField: "f_fav",
  },
];

test("the Bandeja's tab counts what Inicio counts, also what it says of a step's answers (task 249)", async ({
  page,
}) => {
  const suggested = {
    kind: "suggested",
    automation: "a_01jx8x0t2v4x6z8b0d2f4h6r09",
    name: "Ordenar libros",
    step: "s_01janalista",
    stepName: "Analista",
    collection: "libro",
    collectionName: "Libros",
    action: "create",
    why: null,
    decided: 20,
    right: 19,
    at: Date.now() - 3_600_000,
    mayDecide: true,
  };
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/proposals": [PROPOSALS],
      "GET api/agent/requests": [{ requests: [], learning: [suggested] }],
    },
  });
  await expect(page.locator(".m-banner")).toHaveText("3 esperan en la Bandeja");
  await expect(page.locator(".m-tabs").getByRole("button", { name: "Bandeja (3)" })).toBeVisible();
});

test("D-194 · the Bandeja's tab says how many wait on any screen the phone opens at, not only on Inicio", async ({
  page,
}) => {
  await openApp(page, "/?still", { agent: { "GET api/agent/proposals": [PROPOSALS] } });
  await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).click();
  await expect(title(page)).toHaveText("Páginas");
  await page.reload();
  await expect(title(page)).toHaveText("Páginas");
  await expect(page.locator(".m-tabs").getByRole("button", { name: "Bandeja (2)" })).toBeVisible();
});

test("the phone opens on Inicio: the day, what waits, today and the charts; four places and a + button", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    today: TODAY,
    agent: { "GET api/agent/proposals": [PROPOSALS] },
  });
  await expect(page.locator(".m-app")).toBeVisible();
  await expect(page.locator(".sidebar, .dashboard")).toHaveCount(0);
  await expect(title(page)).toHaveText("Inicio");
  await expect(page.locator(".m-large-sub")).not.toBeEmpty();
  await expect(page.locator(".m-tab-label")).toHaveText(["Inicio", "Páginas", "Boni", "Bandeja"]);
  // What waits: on Inicio, and counted on its tab.
  await expect(page.locator(".m-banner")).toHaveText("2 esperan en la Bandeja");
  await expect(page.locator(".m-tabs").getByRole("button", { name: "Bandeja (2)" })).toBeVisible();
  // Today in the calendars: all day first, then by the hour, a task with its box.
  const today = page.locator("section", { hasText: "Hoy" }).locator(".m-item");
  await expect(today).toHaveCount(2);
  await expect(today.nth(0)).toContainText("Todo el día · Libros");
  await expect(today.nth(1)).toContainText("10:00 · Libros");
  await expect(today.nth(0).locator(".m-tick")).toHaveCount(0);
  await expect(page.locator(".m-chart-row")).toHaveCount(3);
  await expect(page.locator(".m-chart-row").first()).toContainText("€");
  // Thumb-sized: the tabs, the + button and each row are at least 48 px high.
  for (const el of [page.locator(".m-tab").first(), page.locator(".m-fab"), today.first()])
    expect(await height(el)).toBeGreaterThanOrEqual(48);
  await page.screenshot({ path: `${SHOTS}/phone-home.png` });
  // A task of today ticked: at once, on the server, and Undo takes it back.
  await today.nth(1).getByRole("button", { name: "Hecha" }).tap();
  await expect(today.nth(1).locator(".m-tick")).toHaveAttribute("aria-pressed", "true");
  expect(body((await sent(page, "PUT api/data/rows/r1"))[0]!)).toMatchObject({
    values: { f_fav: true },
  });
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await expect(today.nth(1).locator(".m-tick")).toHaveAttribute("aria-pressed", "false");
});

test("a server older than «Hoy»: Inicio without it", async ({ page }) => {
  await openApp(page, "/?still", { today: null });
  await expect(title(page)).toHaveText("Inicio");
  await expect(page.locator(".m-chart-row")).toHaveCount(3);
  await expect(page.locator("section", { hasText: "Hoy" })).toHaveCount(0);
});

test("a session the server no longer takes says so on Inicio, and a tap goes to sign in", async ({
  page,
}) => {
  await openApp(page, "/?still", { legacy: true });
  const banner = page.locator(".m-banner.warn");
  await expect(banner).toHaveText("Entra con tu usuario");
  await banner.tap();
  await expect(page.locator(".modal")).toBeVisible();
});

test("«Páginas» on the phone: the search, the pages and the collections; a collection as a list; Back a step at a time", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await expect(title(page)).toHaveText("Páginas");
  await expect(page.locator(".m-searchbar")).toHaveText("Buscar");
  const libros = page.locator(".m-item-main", { hasText: "Libros" });
  await expect(libros).toContainText("3");
  await page.screenshot({ path: `${SHOTS}/phone-pages.png` });
  // A collection: its records one under another, two lines each (its title; its date and its state).
  await libros.tap();
  await expect(title(page)).toHaveText("Libros");
  const rows = page.locator(".m-swipe-row");
  await expect(rows).toHaveCount(3);
  expect(await height(rows.first())).toBeGreaterThanOrEqual(48);
  await expect(rows.filter({ hasText: "Ficciones" }).locator(".m-item-sub")).toContainText("Leído");
  // A collection that keeps no tasks has no boxes to tick nor what to see.
  await expect(page.locator(".m-tick, .m-chips")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/phone-collection.png` });
  // A record to read; Back to the list, Back to «Páginas».
  await rows.filter({ hasText: "Rayuela" }).locator(".m-item-main").tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("Libros");
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("Páginas");
  // The search opens the same finder as Ctrl+K.
  await page.locator(".m-searchbar").tap();
  await expect(page.locator(".find-box")).toBeVisible();
});

test("a page's collection on the phone shows the rows its advanced filter keeps (task 75), its chip «2 reglas» within the screen", async ({
  page,
}) => {
  const view = {
    layout: "table",
    filter: [
      {
        join: "or",
        rules: [
          { field: "f_titulo", op: "contains", value: "ray" },
          { field: "f_estado", op: "is", value: "o_leido" },
        ],
      },
    ],
  };
  await openApp(page, "/?still", {
    pages: [
      {
        id: "lecturas",
        title: "Lecturas",
        spec: { version: 1, blocks: [{ id: "db1", type: "database", source: "t_libro", view }] },
      },
    ],
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Lecturas" }).tap();
  const titles = page.locator(".db .m-swipe-row .m-item-title");
  await expect(titles).toHaveCount(2);
  await expect(titles.filter({ hasText: "Rayuela" })).toHaveCount(1);
  await expect(titles.filter({ hasText: "Ficciones" })).toHaveCount(1);
  const chip = page.locator(".db-bar .db-chip.on");
  await expect(chip).toHaveText("2 reglas");
  const box = await chip.boundingBox();
  expect(box && box.x + box.width).toBeLessThanOrEqual(412);
  // Its editor opens within the screen, the join chosen on its second rule.
  await chip.tap();
  const group = page.locator(".db-filter-group");
  await expect(group.getByRole("combobox", { name: "Unión" })).toHaveValue("or");
  const editor = await group.boundingBox();
  expect(editor && editor.x >= 0 && editor.x + editor.width <= 412).toBe(true);
  // The join reads whole in its narrow column.
  const join = group.getByRole("combobox", { name: "Unión" });
  expect(await join.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))),
  );
  await page.screenshot({ path: `${SHOTS}/phone-advanced-filter.png` });
});

test("a list for a thumb: a swipe shows delete (with Undo), a long press its menu", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  const row = page.locator(".m-swipe", { hasText: "Pedro Páramo" });
  await touch(page, row.locator(".m-swipe-row"), { dx: -160 });
  await expect(row.getByRole("button", { name: "Eliminar" })).toBeInViewport();
  await page.screenshot({ path: `${SHOTS}/phone-swipe.png` });
  // A person's finger reaches the button a moment later (Chrome takes no tap while a swipe's fling settles).
  await page.waitForTimeout(500);
  await row.getByRole("button", { name: "Eliminar" }).tap();
  await expect(page.locator(".m-swipe-row")).toHaveCount(2);
  expect(await sent(page, "DELETE api/data/rows/r3")).toHaveLength(1);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await expect(page.locator(".m-swipe-row")).toHaveCount(3);
  // Held down: its menu from below, and the touch opens nothing else.
  await touch(page, page.locator(".m-swipe-row", { hasText: "Rayuela" }), { holdMs: 700 });
  await expect(below(page).locator(".m-sheet-head h2")).toHaveText("Rayuela");
  await expect(below(page).locator(".m-item-title")).toHaveText(["Abrir", "Duplicar", "Eliminar"]);
  await expect(page.locator(".row-doc")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(below(page)).toHaveCount(0);
});

test("task 228 · without a swipe or a long press, a record is deleted from its own «Más», with the keyboard alone", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Pedro Páramo" }).locator(".m-item-main").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".row-doc")).toBeVisible();
  await page.getByRole("button", { name: "Más", exact: true }).focus();
  await page.keyboard.press("Enter");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(page.getByRole("menuitem", { name: "Mover a la papelera" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-swipe-row")).toHaveCount(2);
  expect(await sent(page, "DELETE api/data/rows/r3")).toHaveLength(1);
});

test("task 234 · in the phone's «Más» the arrows go from one option to the next, round at the ends, Inicio and Fin to its ends, and Intro chooses", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Pedro Páramo" }).locator(".m-item-main").tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  await page.getByRole("button", { name: "Más", exact: true }).focus();
  await page.keyboard.press("Enter");
  const option = (name: string) => page.locator(".m-action-sheet").getByText(name, { exact: true });
  // As it opens, with no option chosen yet; Esc puts it away and the focus is on its button again.
  await page.keyboard.press("End");
  await expect(option("Cancelar")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".m-action-sheet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Más", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  for (const [key, on] of [
    ["ArrowDown", "Historial"],
    ["ArrowDown", "Duplicar"],
    ["ArrowDown", "Mover a la papelera"],
    ["ArrowDown", "Cancelar"],
    ["ArrowDown", "Historial"],
    ["ArrowUp", "Cancelar"],
    ["Home", "Historial"],
    ["End", "Cancelar"],
    ["ArrowUp", "Mover a la papelera"],
  ] as const) {
    await page.keyboard.press(key);
    await expect(option(on)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page.locator(".m-swipe-row")).toHaveCount(2);
  expect(await sent(page, "DELETE api/data/rows/r3")).toHaveLength(1);
});

test("a note on the phone: its properties as chips, all in a sheet; «…»; a bar over the keyboard", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  // What it holds, as chips under its title; «Propiedades» opens them all, the empty ones too.
  const chips = page.locator(".m-row-chips .m-chip");
  await expect(chips).toHaveText([
    "Estado Leyendo",
    "Páginas 600",
    "Relacionado Ficciones",
    "Propiedades",
  ]);
  await chips.last().tap();
  await expect(below(page).locator(".row-prop-name")).toHaveText([
    "Estado",
    "Páginas",
    "Terminado",
    "Favorito",
    "Relacionado",
  ]);
  await page.screenshot({ path: `${SHOTS}/phone-note-props.png` });
  await page.keyboard.press("Escape");
  await expect(below(page)).toHaveCount(0);
  // «…»: what the desktop has around it.
  await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Historial",
    "Duplicar",
    "Mover a la papelera",
  ]);
  await page.keyboard.press("Escape");
  // Writing: a bar over the keyboard, and the tab bar and the + button step aside.
  const first = page.locator(".row-doc .blk-input").first();
  await first.tap();
  await expect(page.locator(".m-keybar")).toBeVisible();
  await expect(page.locator(".m-tabs")).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/phone-note-writing.png` });
  await page.locator(".m-keybar").getByRole("button", { name: "Lista" }).tap();
  await expect(page.locator(".row-doc .blk").first()).toHaveClass(/blk-bullet/);
  await page.locator(".m-keybar").getByRole("button", { name: "Listo" }).tap();
  await expect(page.locator(".m-keybar")).toHaveCount(0);
  await expect(page.locator(".m-tabs")).toBeVisible();
});

test("a note's «Historial» on the phone is a sheet over the whole screen: it scrolls to its end, Back and Esc put it away, and the note behind keeps its shape", async ({
  page,
}) => {
  // As long as a note much edited: many more changes than a screen holds.
  const changes = Array.from({ length: 24 }, (_, i) => ({
    ...ROW_HISTORY.changes[i % ROW_HISTORY.changes.length],
    seq: i + 1,
  }));
  await openApp(page, "/?still", {
    agent: { "GET api/data/audit/rows/:id": [{ ...ROW_HISTORY, changes }] },
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  const note = page.locator(".row-doc");
  await expect(note).toBeVisible();
  const shape = async () => {
    const b = await note.boundingBox();
    return b && [Math.round(b.width), Math.round(b.height)];
  };
  const before = await shape();
  const history = page.getByRole("dialog", { name: "Historial" });
  const open = async () => {
    await page.locator(".m-row").waitFor();
    await page.locator(".m-top").getByRole("button", { name: "Más" }).tap();
    await page.getByRole("menuitem", { name: "Historial" }).tap();
    await expect(history.locator(".history-cols")).toBeVisible();
  };
  await open();
  await expect.poll(() => history.boundingBox()).toEqual({ x: 0, y: 0, width: 412, height: 860 });
  expect(await shape()).toEqual(before);
  // Nothing of the page is lit behind it, so nobody in the legend is a button.
  await expect(history.locator(".who-chip")).toHaveCount(3);
  await expect(history.locator("button.who-chip")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/phone-history.png` });
  // Its own scroll reaches the last thing in it, whole.
  const last = history.getByRole("button", { name: "Ver la auditoría de la colección" });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await audit(page, "history")).toEqual([]);
  // The keyboard is in the sheet; Esc (Android's Back) closes it alone, and so does its own Back.
  const back = history.getByRole("button", { name: "Atrás" });
  await expect(back).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(history).toHaveCount(0);
  await expect(note).toBeVisible();
  await open();
  await back.tap();
  await expect(history).toHaveCount(0);
  expect(await shape()).toEqual(before);
  // «Auditoría» is in Boni's place: it opens there, on the note's collection.
  await open();
  await last.tap();
  await expect(history).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Auditoría" })).toBeVisible();
});

test("task 313 · on a small phone, in English, a note's history names the automation that wrote in it, whole", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page, "/?still", {
    language: "en",
    agent: { "GET api/data/audit/rows/:id": [ROW_HISTORY_AUTOMATION] },
  });
  await tab(page, "Pages");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  await page.locator(".m-top").getByRole("button", { name: "More" }).tap();
  await page.getByRole("menuitem", { name: "History" }).tap();
  const history = page.getByRole("dialog", { name: "History" });
  const who = "Automation · Apuntar cada mañana lo que cambió en el plan y avisar a quien lo lleva";
  await expect(history.locator(".who-chip").first()).toContainText(who);
  await expect(history.locator(".history-cols")).toContainText(`Created by${who}`);
  await expect(history).not.toContainText("You ·");
  const name = history.locator(".who-chip-name").first();
  expect(await name.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await audit(page, "history")).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/phone-history-automation.png` });
});

test("a note's history in English on a small phone, and one the server does not give: the sheet fits and closes the same", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page, "/?still", {
    language: "en",
    agent: { "GET api/data/audit/rows/:id": [ROW_HISTORY, { __status: 403, error: "forbidden" }] },
  });
  await tab(page, "Pages");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  const history = page.getByRole("dialog", { name: "History" });
  for (const shows of ["Who did what", "The history is only shown on a personal device."]) {
    await page.locator(".m-top").getByRole("button", { name: "More" }).tap();
    await page.getByRole("menuitem", { name: "History" }).tap();
    await expect(history).toContainText(shows);
    expect(await audit(page, "history")).toEqual([]);
    await history.getByRole("button", { name: "Back" }).tap();
    await expect(history).toHaveCount(0);
  }
});

/** Where the caret's line ends and where the bar over the keyboard begins, in px; the page's scroll. */
const writing = (page: Page) =>
  page.evaluate(() => {
    const sel = window.getSelection();
    const at = sel?.rangeCount ? sel.getRangeAt(0).getClientRects()[0] : undefined;
    const line = at ?? document.querySelector(".blk.caret .blk-input")?.getBoundingClientRect();
    const bar = document.querySelector(".m-keybar")?.getBoundingClientRect();
    let scroll = 0;
    for (let p = document.querySelector(".doc-run"); p; p = p.parentElement) scroll += p.scrollTop;
    return { line: line?.bottom ?? Number.NaN, bar: bar?.top ?? Number.NaN, scroll };
  });
/** The line being written is over the bar, whole. */
const lineOverBar = (page: Page) =>
  expect
    .poll(async () => {
      const w = await writing(page);
      return w.line <= w.bar;
    })
    .toBe(true);

for (const height of [844, 544])
  test(`the line being written stays above the bar over the keyboard (213, 52), 390×${height}: typing, Enter, a long paragraph and the arrows; one in view moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height });
    // Lines that nearly fill the screen; the ones typed go past its end.
    const seeded = Math.floor(height / 24) - 12;
    await openApp(page, "/?still", {
      pages: [
        {
          id: "p1",
          title: "Apuntes",
          spec: {
            version: 1,
            blocks: Array.from({ length: seeded }, (_, i) => ({
              id: `b${i}`,
              type: "text",
              text: `Antes ${i}`,
            })),
          },
        },
      ],
    });
    await tab(page, "Páginas");
    await page.locator(".m-item-main", { hasText: "Apuntes" }).tap();
    await page.locator(".blk-input").last().tap();
    await page.keyboard.press("End");
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Enter");
      await lineOverBar(page);
      await page.keyboard.type(`Línea ${i}`);
      await lineOverBar(page);
    }
    const end = await writing(page);
    expect(end.scroll).toBeGreaterThan(0);
    // Up and down among the lines in view: the page stays still.
    for (const key of ["ArrowUp", "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown"]) {
      await page.keyboard.press(key);
      await lineOverBar(page);
    }
    await page.keyboard.type(" más");
    expect((await writing(page)).scroll).toBe(end.scroll);
    // One long paragraph that wraps past the bottom.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    for (let i = 0; i < 12; i++) {
      await page.keyboard.type("palabras seguidas de ejemplo ");
      await lineOverBar(page);
    }
    // The arrows, down from the top: each line comes up from behind the bar.
    await page.locator(".content.page-doc").evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.locator(".blk-input").first().tap();
    for (let i = 0; i < seeded + 14; i++) {
      await page.keyboard.press("ArrowDown");
      await lineOverBar(page);
    }
    expect((await writing(page)).scroll).toBeGreaterThan(0);
  });

test("the keyboard comes up over the line tapped (213, 52), covering the page or shrinking it: that line above the bar", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    pages: [
      {
        id: "p1",
        title: "Apuntes",
        spec: {
          version: 1,
          blocks: Array.from({ length: 40 }, (_, i) => ({
            id: `b${i}`,
            type: "text",
            text: `Línea ${i}`,
          })),
        },
      },
    ],
  });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Apuntes" }).tap();
  // The lowest one whole over the tab bar.
  await expect(page.locator(".blk-input")).toHaveCount(40);
  const low = await page.evaluate(() => {
    const top = document.querySelector(".m-tabs")!.getBoundingClientRect().top;
    const over = [...document.querySelectorAll(".blk-input")].filter(
      (el) => el.getBoundingClientRect().bottom < top - 24,
    );
    return over.length - 1;
  });
  await page.locator(".blk-input").nth(low).tap();
  // The browser here brings a line tapped to the middle; where it does not, it stays as low as it was.
  await expect(page.locator(".m-keybar")).toBeVisible();
  await page.locator(".content.page-doc").evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect.poll(async () => (await writing(page)).line).toBeGreaterThan(544);
  // A keyboard that covers the page instead of shrinking it: the bar goes up over it, and the line with it.
  await page.evaluate(() => {
    const vv = window.visualViewport!;
    const height = vv.height - 300;
    Object.defineProperty(vv, "height", { configurable: true, get: () => height });
    vv.dispatchEvent(new Event("resize"));
  });
  await expect.poll(async () => (await writing(page)).bar).toBeLessThan(544);
  await lineOverBar(page);
  // One that shrinks the screen.
  await page.evaluate(() => Reflect.deleteProperty(window.visualViewport!, "height"));
  await page.setViewportSize({ width: 390, height: 544 });
  await expect.poll(async () => (await writing(page)).bar).toBe(544 - 48);
  await lineOverBar(page);
  await expect(page.locator(".blk.caret")).toHaveText(`Línea ${low}`);
});

test("a list's value on the phone (task 213, 49): its values first, the keyboard down; a new one typed and added with a tap", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  await page.locator(".m-row-chips .m-chip").last().tap();
  const estado = below(page).getByRole("button", { name: /^Estado: / });
  await estado.tap();
  const box = page.getByRole("dialog", { name: "Estado" });
  const find = box.getByRole("textbox", { name: "Buscar o añadir" });
  await expect(box.getByRole("menuitemradio", { name: "Leyendo" })).toBeInViewport();
  await expect(find).not.toBeFocused();
  await find.tap();
  await page.keyboard.type("Abandonado", { delay: 15 });
  const add = box.getByRole("menuitem", { name: "Añadir «Abandonado»" });
  await expect(add).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: `${SHOTS}/phone-list-value.png` });
  await add.tap();
  await expect(estado).toHaveText("Abandonado");
});

test("formats on the phone (task 2f): the menu over selected words comes below them, its buttons for a finger", async ({
  page,
}) => {
  await openApp(page, "/?still", { rayuelaBody: "Una idea suelta\n" });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  const line = page.locator(".row-doc .blk-input").first();
  await line.tap();
  // «idea» selected as a finger selects it: the window's selection, which the editor reads.
  await line.evaluate((el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const node = walk.nextNode() as Text;
    const at = (node.textContent ?? "").indexOf("idea");
    document.getSelection()?.setBaseAndExtent(node, at, node, at + 4);
  });
  const bar = page.getByRole("toolbar", { name: "Formato" });
  await expect(bar).toBeVisible();
  // Below the line (the phone's own bar for copying is above it), inside the screen: where it settles, read once
  // the menu is placed, not while it is still being drawn (task 143).
  await expect
    .poll(async () => {
      const words = await line.boundingBox();
      const box = await bar.boundingBox();
      if (!words || !box) return "not drawn";
      return {
        below: box.y > words.y,
        inside: box.x >= 0 && box.x + box.width <= 412,
      };
    })
    .toEqual({ below: true, inside: true });
  const bold = bar.getByRole("button", { name: "Negrita" });
  expect((await bold.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  await page.screenshot({ path: `${SHOTS}/phone-format.png` });
  expect(await page.evaluate(() => String(document.getSelection()))).toBe("idea");
  await bold.tap();
  await expect(line).toHaveText("Una **idea** suelta");
  await expect(line.locator(".md-strong")).toHaveText("idea");
});

test("a mention on the phone (task 110): tapped, the menu shows its title and «Abrir», for a finger; «Abrir» opens what it names", async ({
  page,
}) => {
  await openApp(page, "/?still", { rayuelaBody: "Leer después [[Ficciones]] entero\n" });
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.locator(".m-swipe-row", { hasText: "Rayuela" }).locator(".m-item-main").tap();
  const line = page.locator(".row-doc .blk-input").first();
  await line.locator(".md-mention").tap();
  const bar = page.getByRole("toolbar", { name: "Formato" });
  await expect(bar.locator(".fmt-url")).toHaveText("Ficciones");
  const open = bar.getByRole("button", { name: "Abrir" });
  expect((await open.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(40);
  const box = await bar.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 412).toBe(true);
  await page.screenshot({ path: `${SHOTS}/phone-mention.png` });
  await open.tap();
  await expect(page.locator(".row-title, .doc-title").first()).toHaveValue("Ficciones");
});

test("the + button: «Crear» with capturing first (the server's buttons, the shortcuts), then something new", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await create(page);
  const s = below(page);
  await expect(s.locator(".m-capture")).toHaveText("Apuntar gasto");
  const shortcuts = s.locator(".m-shortcut");
  await expect(shortcuts).toHaveCount(2);
  await expect(shortcuts.first()).toContainText("Café");
  await expect(shortcuts.first().locator(".m-shortcut-sub")).toHaveText(
    "1,60 € · Cafe · bebida/cafe",
  );
  await expect(s.locator(".m-group .m-item-title")).toHaveText([
    "Página",
    "En una colección…",
    "Una tabla de ejemplo…",
    "Subir un archivo",
  ]);
  for (const el of [s.locator(".m-capture"), shortcuts.first()])
    expect(await height(el)).toBeGreaterThanOrEqual(48);
  await page.screenshot({ path: `${SHOTS}/phone-create.png` });
  await page.keyboard.press("Escape");
  await expect(s).toHaveCount(0);
  // Inside a collection the + makes a record there and opens it.
  await tab(page, "Páginas");
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
  await page.getByRole("button", { name: "Nuevo aquí" }).tap();
  await expect(page.locator(".row-doc")).toBeVisible();
  expect(await sent(page, "POST api/data/types/t_libro/rows")).toHaveLength(1);
});

test("a capture in a sheet: required fields first, the rest folded; sent once; its toast makes it a shortcut", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await create(page);
  await below(page).locator(".m-capture").tap();
  const s = sheet(page);
  await expect(s.locator(".m-title")).toHaveText("Apuntar gasto");
  await expect(s.getByLabel("Concepto")).toHaveCount(0); // folded
  await s.getByRole("button", { name: "Más detalles (4)" }).tap();
  await expect(s.getByLabel("Concepto")).toBeVisible();
  await s.getByLabel("Importe").tap();
  await page.keyboard.type("12,5", { delay: 60 });
  const category = s.locator(".field", { hasText: "Categor" }).locator("input");
  await category.tap();
  await page.keyboard.type(PERSON.label.slice(0, 3), { delay: 60 });
  await s.getByRole("option").first().tap();
  await s.getByLabel("Concepto").tap();
  await page.keyboard.type("Menú del día", { delay: 30 });
  // the buttons stay at the bottom of the screen
  const foot = (await s.locator(".form-foot").boundingBox())!;
  expect(foot.y + foot.height).toBeGreaterThan(860 - 4);
  await page.screenshot({ path: `${SHOTS}/phone-form.png` });
  await s.getByRole("button", { name: "Guardar", exact: true }).tap();
  await expect(s).toHaveCount(0);
  const actions = await sent(page, "POST api/v1/actions");
  expect(actions).toHaveLength(1);
  expect(body(actions[0]!).values).toMatchObject({ amount: 12.5, concept: "Menú del día" });

  // "Save as shortcut" from the toast: the editor starts from what was captured, without the date
  await page.locator(".toast").getByRole("button", { name: "Guardar como atajo" }).tap();
  await expect(s.locator(".m-title")).toHaveText("Nuevo atajo");
  await expect(s.getByLabel("Nombre")).toHaveValue("Menú del día");
  await expect(s.getByLabel("Importe")).toHaveValue("12,5");
  await s.getByRole("button", { name: "Guardar", exact: true }).tap();
  await s.getByRole("button", { name: "Crear atajo" }).tap();
  await expect(s).toHaveCount(0);
  const created = body((await sent(page, "POST api/v1/shortcuts"))[0]!);
  expect(created).toMatchObject({
    label: "Menú del día",
    screen: "capture-expense",
    mode: "save",
    values: { amount: 12.5, concept: "Menú del día", category: PERSON.value },
  });
  expect(created.values).not.toHaveProperty("date");
  await expect(page.locator(".toast")).toHaveText("Atajo creado");
});

test("a shortcut that saves at once is counted at once and its Undo takes it out", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await create(page);
  await page.locator(".m-shortcut-main", { hasText: "Café" }).tap();
  await expect(page.locator(".toast")).toContainText("«Café» apuntado");
  const posted = await sent(page, "POST api/v1/actions");
  expect(posted).toHaveLength(1);
  const id = body(posted[0]!).client_id as string;
  const values = body(posted[0]!).values;
  expect(values).toMatchObject({
    kind: "gasto",
    amount: 1.6,
    account: "efectivo",
    category: "bebida/cafe",
  });
  expect(values.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await expect(page.locator(".toast")).toContainText("Deshecho: ya no cuenta");
  expect(await sent(page, `DELETE api/v1/actions/${id}`)).toHaveLength(1);
});

test("without a connection a shortcut that saves at once waits for its Undo; one that opens fills the form", async ({
  page,
}) => {
  // The page's clock is Playwright's, moved by hand over the 6 s Undo has: no test waits them for real (task 206).
  await page.clock.install();
  await openApp(page, "/?still", { action: "offline" });
  await create(page);
  await page.locator(".m-shortcut-main", { hasText: "Café" }).tap();
  await expect(page.locator(".toast")).toContainText("Apuntando «Café»…");
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await page.clock.fastForward(6500);
  // Only the first attempt reached the network; undone, nothing waits to be sent.
  expect(await sent(page, "POST api/v1/actions")).toHaveLength(1);
  await expect(page.locator(".m-status")).toHaveCount(0);

  // "open": the form with the shortcut's values; what it fills in is not folded
  await create(page);
  await page.locator(".m-shortcut-main", { hasText: "Comida con Pablo" }).tap();
  const s = sheet(page);
  await expect(s.locator(".m-title")).toHaveText("Comida con Pablo");
  await expect(s.locator(".picked-chip")).toHaveText("Pablo Soler Gil");
  await expect(s.getByRole("checkbox")).toBeChecked();
  await expect(s.getByLabel("Concepto")).toHaveCount(0);
});

test("a shortcut that cannot be saved as it is opens the form instead", async ({ page }) => {
  await openApp(page, "/?still", {
    files: {
      "shortcuts.json": JSON.stringify({
        shortcuts: [
          { id: "x", label: "Taxi", screen: "capture-expense", mode: "save", values: {} },
        ],
      }),
      "screens.json": JSON.stringify({
        "capture-expense": JSON.parse(EXAMPLES["screen-capture-expense.json"]!),
      }),
    },
    offline: true,
  });
  await create(page);
  await page.locator(".m-shortcut-main", { hasText: "Taxi" }).tap();
  await expect(sheet(page).locator(".m-title")).toHaveText("Taxi");
  await expect(page.locator(".toast")).toContainText("faltan datos");
});

test("shortcuts: edit from their menu (or a long press); deleting waits for Undo", async ({
  page,
}) => {
  // The page's clock is Playwright's, moved by hand over the 6 s Undo has: no test waits them for real (task 206).
  await page.clock.install();
  await openApp(page, "/?still");
  await create(page);
  const coffee = page.locator(".m-shortcut", { hasText: "Café" });
  await coffee.getByRole("button", { name: "Opciones de Café" }).tap();
  await expect(page.locator(".m-action-sheet")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/phone-shortcut-menu.png` });
  await page.getByRole("menuitem", { name: "Editar" }).tap();
  const s = sheet(page);
  await expect(s.getByLabel("Nombre")).toHaveValue("Café");
  await expect(s.getByRole("button", { name: "Guardar", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await s.getByLabel("Nombre").fill("Café con leche");
  await s.getByRole("button", { name: "Azul" }).tap();
  await page.screenshot({ path: `${SHOTS}/phone-shortcut-editor.png` });
  await s.getByRole("button", { name: "Guardar atajo" }).tap();
  await expect(s).toHaveCount(0);
  const put = body((await sent(page, "PUT api/v1/shortcuts/cafe"))[0]!);
  expect(put).toMatchObject({ label: "Café con leche", color: "#60a5fa", mode: "save" });
  expect(put.values).toMatchObject({ amount: 1.6, category: "bebida/cafe" });

  // a long press opens the same menu; Delete hides it at once and Undo brings it back
  await create(page);
  await page
    .locator(".m-shortcut-main", { hasText: "Comida con Pablo" })
    .dispatchEvent("contextmenu");
  await page.getByRole("menuitem", { name: "Borrar" }).tap();
  await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
  await create(page);
  await expect(page.locator(".m-shortcut")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.clock.fastForward(6500);
  expect(await sent(page, "DELETE api/v1/shortcuts")).toHaveLength(0);
});

test("charts on Inicio with their totals; one on its own with periods; taps show values and open details", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await expect(page.locator(".m-chart-row")).toHaveCount(3);
  await page.locator(".m-chart-row", { hasText: "Gasto por mes" }).tap();
  await expect(page.locator(".m-title")).toHaveText("Gasto por mes");
  await expect(page.locator(".m-tabs")).toHaveCount(0);
  const chosen = page.locator(".m-chip.on");
  await expect(chosen).toHaveText("Últimos 12 meses");
  await expect(chosen).toBeInViewport();
  const chart = (await page.locator(".m-chart-body .chart").boundingBox())!;
  await page.touchscreen.tap(chart.x + chart.width - 40, chart.y + chart.height / 2);
  await expect(page.locator(".chart-tip-value")).toContainText("€");
  await page.screenshot({ path: `${SHOTS}/phone-chart.png` });
  await page.getByRole("radio", { name: "Últimos 6 meses" }).tap();
  expect(body((await sent(page, "PUT api/v1/charts/monthly-spending"))[0]!).period).toEqual({
    kind: "last_months",
    months: 6,
  });

  // a ranking already shows its values: a tap on a bar opens its detail at once
  await page.keyboard.press("Escape");
  await page.locator(".m-chart-row", { hasText: "Gasto del mes" }).tap();
  await page.locator(".m-chart-body .chart svg").waitFor();
  await page.waitForTimeout(300);
  const ranking = (await page.locator(".m-chart-body .chart").boundingBox())!;
  await page.touchscreen.tap(ranking.x + ranking.width / 2, ranking.y + 20);
  const detail = page.locator(".m-chart-body .card-sub", { hasText: "Comida" });
  await expect(detail).toBeVisible();
  expect((await recorded(page)).requests.some((q) => q.includes("drill="))).toBe(true);
  await page.getByRole("button", { name: "Volver" }).tap();
  await expect(detail).toHaveCount(0);

  // Back closes one thing at a time: the chart, and Inicio is there
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveText("Inicio");
});

test("the chart editor in a sheet, with its preview; a chart's menu takes it off Inicio", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page.getByRole("button", { name: "Nueva gráfica" }).tap();
  const s = sheet(page);
  await expect(s.locator(".m-title")).toHaveText("Nueva gráfica");
  // Of which collection is asked first (D-178): until then there is nothing to draw.
  await expect(s.locator(".m-preview")).toContainText("Elige una colección");
  await s.getByLabel("Colección").selectOption({ label: "Libros" });
  await expect(s.locator(".m-preview .chart svg")).toBeVisible();
  await expect(s.getByRole("button", { name: "Crear" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/phone-editor.png` });
  await page.keyboard.press("Escape");
  // A collection chosen is something to lose: it is asked.
  await page.getByRole("menuitem", { name: "Descartar" }).tap();
  await expect(s).toHaveCount(0);

  await page.locator(".m-chart-row", { hasText: "Comida fuera" }).tap();
  await page.getByRole("button", { name: "Opciones de la gráfica" }).tap();
  await page.getByRole("menuitem", { name: "Editar" }).tap();
  await expect(s.locator(".m-title")).toHaveText("Editar gráfica");
  await expect(s.getByLabel("Título")).toHaveValue("Comida fuera");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Opciones de la gráfica" }).tap();
  await page.getByRole("menuitem", { name: "Quitar de Inicio" }).tap();
  expect(body((await sent(page, "PUT api/v1/charts/eating-out"))[0]!).home).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".m-chart-row")).toHaveCount(2);
});

test("Boni on the phone: a greeting with things to try; its conversations in a drawer, Back closes it", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Boni");
  await expect(page.locator(".chat-hello-title")).toHaveText("¿En qué te ayudo?");
  await expect(page.locator(".chat-hello .m-chip")).toHaveText([
    "¿Qué tengo hoy?",
    "Apunta algo para mañana",
    "¿Cuántos hay en Libros?",
  ]);
  // The conversation is the screen: no buttons over it, no + button.
  await expect(page.locator(".chat-tools")).toHaveCount(0);
  await expect(page.locator(".m-fab")).toHaveCount(0);
  await page.locator(".m-top").getByRole("button", { name: "Conversaciones" }).tap();
  const drawer = page.getByRole("dialog", { name: "Conversaciones" });
  await expect(drawer.getByRole("button", { name: "Nueva conversación" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Registro" })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Auditoría" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/phone-chats.png` });
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
});

test("Boni on the phone stays the conversation when the app comes back and reads everything again (task 115)", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await tab(page, "Boni");
  const top = page.locator(".m-top");
  await expect(top.locator(".m-title")).toHaveText("Boni");
  const before = (await recorded(page)).requests.length;
  const since = async () => (await recorded(page)).requests.slice(before);
  // Back in front (or floated as Android's bubble), the phone's live connection opens again and says «all»
  // (`Live.kt`): everything is read again. On the owner's phone (2026-11-13) that put the start page under the
  // conversation, with a page's Back and «…» over it.
  await emit(page, { type: "changed", what: "all" });
  await expect
    .poll(async () => (await since()).filter((r) => r === "GET api/pages").length)
    .toBe(1);
  // A page that reload opened would be asked for a moment after the list (each answer here takes 20 ms).
  await page.waitForTimeout(500);
  await expect(top.locator(".m-title")).toHaveText("Boni");
  await expect(top.getByRole("button", { name: "Atrás" })).toHaveCount(0);
  await expect(top.getByRole("button", { name: "Más" })).toHaveCount(0);
  expect((await since()).filter((r) => /^GET api\/pages\/\S/.test(r))).toEqual([]);
});

test("«Automatizaciones» on the phone (F8): the map to look at, a flow to try or run, never changed", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    agent: {
      "GET api/agent/models": [MODELS],
      "GET api/agent/map": [MAP],
    },
    automations: [
      LEER_CORREO,
      {
        id: "a_01jx8p3k5m7n9q2r4t6v8w0y1z",
        name: "Revisar gastos",
        trigger: "manual",
        updated: 1761900000000,
      },
    ],
  });
  await tab(page, "Páginas");
  // Under «De Boni» in «Páginas».
  await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
  // Its two views, as on the computer; no «Nueva»: an automation is made on the computer (AU-74).
  await expect(page.getByRole("tab", { name: "Mapa" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Nueva" })).toHaveCount(0);
  // Each as the list says it (AU-61), inside the phone.
  await expect(page.getByText("Revisar gastos", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Sin publicar").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  await page.screenshot({ path: `${SHOTS}/phone-automations.png` });
  await page.getByRole("tab", { name: "Mapa" }).tap();
  const map = page.locator(".mp-stage");
  await expect(map.locator(".mp-card", { hasText: "Bandeja" })).toBeVisible();
  // Nothing wider than the phone; never so small that a card cannot be read (its middle, the rest a finger away).
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
  await expect
    .poll(async () => {
      const m = await map
        .locator(".react-flow__viewport")
        .evaluate((el) => getComputedStyle(el).transform);
      return Number(/matrix\(([^,]+)/.exec(m)?.[1] ?? 0);
    })
    .toBeGreaterThanOrEqual(0.5);
  await page.screenshot({ path: `${SHOTS}/phone-flows-map.png` });
  // Its page: looked at, run or switched; never changed (AU-74).
  await page.getByRole("tab", { name: "Tabla" }).tap();
  await page.getByText("Leer correo", { exact: true }).first().tap();
  await expect(page.locator(".auto-head .auto-name")).toHaveText("Leer correo");
  await expect(page.locator(".auto-card").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Publicar", exact: true })).toHaveCount(0);
  await expect(page.locator(".auto-add-top, .auto-out-add")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/phone-flow.png` });
  // Back in the list, its rows are not renamed, deleted or changed here (§4.4: edited on the computer).
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tab", { name: "Tabla" })).toBeVisible();
  await expect(page.locator(".db-table .db-check")).toHaveCount(0);
});

test("in English, a finger on a card while the map is still fitting opens its panel, and the fit goes on after it (task 337)", async ({
  page,
}) => {
  // The page's time by hand, so the finger falls in the middle of the fit's 200 ms on any machine.
  await page.clock.install();
  await openApp(page, "/?still", {
    language: "en",
    agent: {
      "GET api/agent/models": [MODELS],
      "GET api/agent/map": [MAP],
    },
  });
  await tab(page, "Pages");
  await page.locator(".m-item-main", { hasText: "Automations" }).tap();
  const map = page.getByRole("tab", { name: "Map" });
  await map.waitFor();
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
  await map.tap();
  const card = page.locator(".mp-stage .mp-card", { hasText: "Inbox" });
  const width = async () => {
    await page.clock.runFor(16);
    // Not there yet: no waiting for it, as time only goes on here.
    if (!(await card.count())) return 0;
    return (await card.boundingBox())?.width ?? 0;
  };
  let first = 0;
  await expect
    .poll(
      async () => {
        const w = await width();
        first ||= w;
        return Math.abs(first - w);
      },
      { intervals: [0], timeout: 20_000 },
    )
    .toBeGreaterThan(3);
  const b = await card.boundingBox();
  if (!b) throw new Error("no card");
  const finger = await page.context().newCDPSession(page);
  await finger.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x: b.x + b.width / 2, y: b.y + b.height / 2 }],
  });
  // Longer than what is left of the fit: the card is still under the finger.
  await page.clock.runFor(300);
  expect(await card.boundingBox()).toEqual(b);
  await finger.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.locator(".mp-panel h3")).toHaveText("Inbox");
  await expect
    .poll(async () => Math.abs((await width()) - b.width), { intervals: [0] })
    .toBeGreaterThan(3);
});

test("the Bandeja is a place: its proposals under its large title", async ({ page }) => {
  await openApp(page, "/?still", { agent: { "GET api/agent/proposals": [PROPOSALS] } });
  await tab(page, "Bandeja");
  await expect(title(page)).toHaveText("Bandeja");
  await expect(page.getByRole("button", { name: "Aceptar" }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/phone-inbox.png` });
});

test("AU-211 · on the phone, «Ver el cambio» of «Revisar instrucciones» fits the screen and a shared phone only reads it", async ({
  page,
}) => {
  const long = `ejemplo.${"remitente".repeat(8)}@example.com`;
  await openApp(page, "/?still", {
    sharedDevice: true,
    agent: {
      "GET api/agent/proposals": [{ proposals: [] }],
      "GET api/agent/requests": [
        {
          requests: [],
          instructions: [
            {
              kind: "instructions",
              id: "r_01jx8x0t2v4x6z8b0d2f4h6r13",
              automation: "a_01jx8x0t2v4x6z8b0d2f4h6r14",
              name: "Leer correo",
              rules: {
                before: Array.from({ length: 40 }, (_, i) => ({
                  sender: `ejemplo.${i}@example.com`,
                  do: "skip",
                  collection: null,
                })),
                added: [{ sender: long, do: "skip", collection: null }],
              },
              examples: { before: [], added: [] },
              before: 12,
              after: 16,
              total: 20,
              at: 1,
              mayDecide: false,
            },
          ],
        },
      ],
    },
  });
  await tab(page, "Bandeja");
  const card = page.locator(".instructions-card");
  await expect(card).toContainText("Acertadas: 12 → 16 de 20");
  await expect(card.getByRole("button")).toHaveText(["Ver el cambio"]);
  await card.getByRole("button", { name: "Ver el cambio" }).tap();
  const dialog = page.getByRole("dialog", { name: "Ver el cambio" });
  await expect(dialog.locator("li[data-new]")).toHaveText([`Nuevo${long} · No leer`]);
  await expect(dialog.getByRole("button", { name: "Aceptar" })).toHaveCount(0);
  const box = await dialog.boundingBox();
  expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= 412).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
});

test("on the phone too, a long sender never hides a mail card's icons (task 68, I-21)", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    mail: true,
    agent: { "GET api/agent/proposals": [{ proposals: [LONG_SENDER] }], "GET api/mail": [MAIL] },
  });
  await tab(page, "Bandeja");
  const card = page.locator(".inbox-card").first();
  await iconsWhole(card, 48);
  await card.screenshot({ path: `${SHOTS}/phone-inbox-long-sender.png` });
});

test("offline on the phone: the capture waits on the device and says so", async ({ page }) => {
  await openApp(page, "/?still", { action: "offline" });
  await create(page);
  await below(page).locator(".m-capture").tap();
  const s = sheet(page);
  await s.getByLabel("Importe").tap();
  await page.keyboard.type("3", { delay: 60 });
  const category = s.locator(".field", { hasText: "Categor" }).locator("input");
  await category.tap();
  await page.keyboard.type("a");
  await s.getByRole("option").first().tap();
  await s.getByRole("button", { name: "Guardar", exact: true }).tap();
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(page.locator(".m-status").first()).toHaveText("1 sin enviar");
  await emit(page, { type: "tick", minute: 1 });
  await expect.poll(async () => (await sent(page, "POST api/v1/actions")).length).toBe(2);
});

for (const height of [844, 480])
  test(`D-194 · the form of a movement, ${height} px high: the keyboard's «Siguiente» never leaves a field under the buttons`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height });
    await openApp(page, "/?still");
    await create(page);
    await below(page).locator(".m-capture").tap();
    await page.getByRole("button", { name: /Más detalles/ }).tap();
    await page.getByLabel("Importe").tap();
    const foot = page.locator(".form-foot");
    const seen: string[] = [];
    // To the buttons, which are its end.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("Tab");
      const at = await foot.evaluate((f) => {
        const a = document.activeElement;
        if (!a || f.contains(a)) return "end";
        const name = a.closest(".field")?.querySelector(".field-label")?.textContent ?? "";
        const under = a.getBoundingClientRect().bottom > f.getBoundingClientRect().top;
        return under ? `${name} under` : name;
      });
      if (at === "end") break;
      seen.push(at);
    }
    expect(seen).toEqual(expect.arrayContaining(["Concepto", "Comercio", "Con quién"]));
    expect(seen.filter((s) => s.endsWith(" under"))).toEqual([]);
  });
