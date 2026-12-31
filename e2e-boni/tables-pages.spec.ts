import { type Browser, expect, type Locator, type Page, test } from "@playwright/test";
import { readMail } from "./automation-data.ts";
import {
  EXAMPLES,
  entered,
  type FakePage,
  type FakeRun,
  fault,
  grown,
  inFull,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";
import { F, MOV } from "./money-records.ts";

/**
 * What was left of tables and pages (task 242): the edge of a table that goes on, the frame of what has the focus in
 * it, a row's line, the rows of a whole chart, «Duplicar» on the phone, a list with more options than it shows, and
 * the mail that waits for room to ask. Each on a computer and on a phone.
 */
const SHOTS = "e2e-boni/screenshots";
const table = (id: string) => ({
  id,
  type: "database",
  source: "t_libro",
  view: { layout: "table" },
});
const pageOf = (id: string, title: string, ...blocks: object[]): FakePage =>
  ({ id, title, spec: { version: 1, blocks } }) as FakePage;
const requests = async (page: Page, start: string) =>
  (await recorded(page)).requests.filter((r) => r.startsWith(start));
const offline = (page: Page, on: boolean) =>
  page.evaluate((v) => {
    (window as unknown as { __offline: boolean }).__offline = v;
    window.dispatchEvent(new Event(v ? "offline" : "online"));
  }, on);
/** The app on a phone: `inside` runs in it, and it is closed. */
async function onPhone(browser: Browser, options: Options, inside: (page: Page) => Promise<void>) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openApp(page, "/?still", options);
  await inside(page);
  await context.close();
}
const hold = async (page: Page, el: Locator) => {
  const b = (await el.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const at = { x: b.x + b.width - 40, y: b.y + b.height / 2 };
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
  await page.waitForTimeout(700);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
};
/** «Libros» in the tab of the pages. */
const toBooks = async (page: Page) => {
  await page
    .locator(".m-tabs")
    .getByRole("button", { name: /^(Páginas|Pages)$/ })
    .tap();
  await page.locator(".m-item-main", { hasText: "Libros" }).tap();
};

test.describe("a table that goes on to the right", () => {
  for (const theme of ["light", "dark"] as const)
    test(`task 242 · its edge says so while there are columns that way, and no more at its end (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await openApp(page, "/?still", {
        pages: [pageOf("p1", "Notas", table("d1"))],
      });
      // The theme as «Ajustes» sets it (theme.ts).
      await page.evaluate((v) => document.documentElement.setAttribute("data-theme", v), theme);
      await openInTree(page, "Notas");
      await entered(page);
      const block = page.locator('[data-block="d1"]');
      const wrap = block.locator(".db-table-wrap");
      const more = block.locator(".db-more-right");
      const over = () => wrap.evaluate((e) => e.scrollWidth - e.clientWidth);
      // Narrow, it goes on: the mark is on the very edge where it is cut, as tall as the table.
      await page.setViewportSize({ width: 700, height: 720 });
      await expect.poll(over).toBeGreaterThan(10);
      await expect(more).toBeVisible();
      // Both read in one go: the page still moves for a frame after its window changes, and they move together.
      const edge = await block.evaluate((e) => {
        const m = e.querySelector(".db-more-right")!.getBoundingClientRect();
        const w = e.querySelector(".db-table-wrap")!.getBoundingClientRect();
        return { apart: m.right - w.right, shorter: w.height - m.height };
      });
      expect(edge.apart).toBeCloseTo(0, 0);
      expect(edge.shorter).toBeLessThanOrEqual(1);
      await page.screenshot({ path: `${SHOTS}/table-more-${theme}.png` });
      // At its end there is no more; back, there is. The bar below follows a frame later, as with a hand.
      const slide = async (to: number) => {
        await wrap.evaluate((e, x) => {
          e.scrollLeft = x;
        }, to);
        await page.waitForTimeout(100);
      };
      await slide(9999);
      await expect(more).toHaveCount(0);
      await slide(0);
      await expect(more).toBeVisible();
      // It takes no click: what is under it is reached.
      const under = await more.evaluate((e) => {
        const m = e.getBoundingClientRect();
        return document.elementFromPoint(m.x + m.width / 2, m.y + m.height / 2)?.className ?? "";
      });
      expect(under).not.toContain("db-more-right");
      // The collection itself in a window wide enough for it all: nothing.
      await page.setViewportSize({ width: 2200, height: 720 });
      await openInTree(page, "Libros");
      await expect(page.locator(".db-table-wrap")).toHaveCount(1);
      await expect
        .poll(() => page.locator(".db-table-wrap").evaluate((e) => e.scrollWidth - e.clientWidth))
        .toBeLessThanOrEqual(1);
      await expect(page.locator(".db-more-right")).toHaveCount(0);
    });
});

/**
 * What in `scope` has the focus's frame cut by a box around it, each focused as the keyboard does, once scrolled into
 * sight: its class, its name and the box's class.
 */
const cutFrames = (page: Page, scope: string) =>
  page.evaluate(async (scope) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(`${scope} :is(button, input)`)) {
      if (!el.getClientRects().length) continue;
      el.focus({ focusVisible: true } as FocusOptions);
      if (document.activeElement !== el) continue;
      // A browser leaves what is half in sight where it is: here only the frame counts, not where the table was left.
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      // The table and the bar below it follow each other for a frame or two.
      for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(() => r(0)));
      const style = getComputedStyle(el);
      if (style.outlineStyle === "none") continue;
      const grow = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const b = el.getBoundingClientRect();
      const cut = (box: DOMRect) =>
        b.left - grow < box.left - 0.5 ||
        b.right + grow > box.right + 0.5 ||
        b.top - grow < box.top - 0.5 ||
        b.bottom + grow > box.bottom + 0.5;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (s.overflowX === "visible" && s.overflowY === "visible") continue;
        // Wider than its box: no scroll shows it whole.
        if (b.width > p.clientWidth - 8) continue;
        if (cut(p.getBoundingClientRect()))
          out.push(
            `${el.className} «${el.getAttribute("aria-label") ?? el.textContent}» in .${p.className}`,
          );
      }
    }
    return out;
  }, scope);

test("task 242 · nothing in a table or its bar has its focus frame cut, wide or narrow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page, "/?still", { pages: [pageOf("p1", "Notas", table("d1"))] });
  await openInTree(page, "Notas");
  await entered(page);
  const block = '[data-block="d1"]';
  await expect(page.locator(`${block} .db-table tbody tr`).first()).toBeVisible();
  for (const width of [1280, 700]) {
    await page.setViewportSize({ width, height: 720 });
    await expect(page.locator(block)).toBeVisible();
    expect(await cutFrames(page, block), `${width} px`).toEqual([]);
  }
  // The room for the frame moves no name: a number's stays over its numbers, on the right.
  const right = (l: Locator) =>
    l.evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getBoundingClientRect().right;
    });
  const pages = page.locator(block).getByRole("button", { name: "Páginas", exact: true });
  const value = page.locator(block).getByRole("button", { name: "Páginas: 600", exact: true });
  expect(Math.abs((await right(pages)) - (await right(value)))).toBeLessThan(1);
  await page.locator(`${block} .th-button`).first().focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await page.screenshot({ path: `${SHOTS}/table-focus.png` });
});

test("task 242 · a whole row names its collection once, on a computer and on a phone, in both languages", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [language, history] of [
    ["es", "Historial"],
    ["en", "History"],
  ] as const) {
    await openApp(page, "/?still", { language });
    await openInTree(page, "Libros");
    await page
      .getByRole("button", { name: /: Rayuela$/ })
      .first()
      .click();
    await inFull(page);
    await expect(page.locator(".topbar").getByText("Libros", { exact: true })).toHaveCount(1);
    await expect(page.locator(".main .row-doc").getByText("Libros", { exact: true })).toHaveCount(
      0,
    );
    // Its line is still there, with the row's history.
    await expect(page.locator(".row-kind").getByRole("button", { name: history })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/row-line-${language}.png` });
  }
  await onPhone(browser, {}, async (phone) => {
    await toBooks(phone);
    await phone.locator(".m-item-main", { hasText: "Rayuela" }).tap();
    await expect(phone.locator(".row-doc")).toBeVisible();
    await expect(phone.getByText("Libros", { exact: true }).filter({ visible: true })).toHaveCount(
      1,
    );
    await phone.screenshot({ path: `${SHOTS}/row-line-phone.png` });
  });
});

test.describe("every row of a list of bars and of a chart", () => {
  const at = { collection: MOV, measure: "count", period: "all" };
  const BLOCKS = [
    { ...at, id: "b_bars", type: "bars", title: "Por cuenta", groupBy: F.account },
    { ...at, id: "b_graph", type: "graph", shape: "bar", title: "Por mes", groupBy: "@month" },
  ];
  test("task 242 · its title opens them with the keyboard as a click on the block does, Esc goes back to it, and a failure is said", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 860 });
    for (const language of ["es", "en"] as const) {
      await openApp(page, "/?still", {
        money: true,
        language,
        pages: [pageOf("p", "Cuentas", ...BLOCKS)],
      });
      await openInTree(page, "Cuentas");
      const panel = page.locator(".side-panel");
      const rows = language === "es" ? /Movimientos · [\d.]+ filas/ : /Movimientos · [\d,]+ rows/;
      for (const [id, name] of [
        ["b_bars", "Por cuenta"],
        ["b_graph", "Por mes"],
      ] as const) {
        const title = page
          .locator(`[data-block="${id}"]`)
          .getByRole("button", { name, exact: true });
        await expect(title).toHaveAttribute(
          "title",
          `${name}\n${language === "es" ? "Ver todas las filas" : "See all the rows"}`,
        );
        await title.focus();
        await page.keyboard.press("Enter");
        await expect(panel).toContainText(rows);
        // All of them: the same as the block's own click.
        const byKey = (await panel.innerText()).match(rows)?.[0];
        await page.keyboard.press("Escape");
        await expect(panel).toHaveCount(0);
        await expect(title).toBeFocused();
        await title.click();
        await expect(panel).toContainText(byKey ?? "none");
        await page.keyboard.press("Escape");
        await fault(page, { on: "POST api/data/blocks/rows", status: 500, error: "disk" });
        await title.press("Enter");
        await expect(panel).toContainText(
          language === "es" ? "el servidor de Boni ha fallado" : "the Boni server failed",
        );
        await fault(page, null);
        await page.keyboard.press("Escape");
        await expect(title).toBeFocused();
      }
    }
    await page.screenshot({ path: `${SHOTS}/blocks-title.png` });
  });

  test("task 242 · on a phone its title opens them with a finger", async ({ browser }) => {
    await onPhone(
      browser,
      { money: true, pages: [pageOf("p", "Cuentas", ...BLOCKS)] },
      async (page) => {
        await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
        await page.locator(".m-item-main", { hasText: "Cuentas" }).tap();
        for (const name of ["Por cuenta", "Por mes"]) {
          await page.getByRole("button", { name, exact: true }).tap();
          await expect(page.getByRole("dialog")).toContainText(/Movimientos · [\d.]+ filas/);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("dialog")).toHaveCount(0);
        }
        await page.screenshot({ path: `${SHOTS}/blocks-title-phone.png` });
      },
    );
  });
});

test("task 242 · each line of a page's menu in the sidebar has its icon, and so has a collection's", async ({
  page,
}) => {
  await openApp(page, "/?still", { pages: [pageOf("p1", "Notas", table("d1"))] });
  // The app is where it opens: a menu asked for before that goes with the page it was asked over.
  await openInTree(page, "Notas");
  await entered(page);
  for (const name of ["Notas", "Libros"]) {
    await page
      .getByRole("list", { name: "Páginas" })
      .locator(":is(.page-row, .tree-row)", { hasText: name })
      .first()
      .click({ button: "right" });
    const lines = page.getByRole("menuitem");
    await expect(lines.first()).toBeVisible();
    const bare = await lines.evaluateAll((all) =>
      all.filter((e) => !e.querySelector("svg")).map((e) => e.textContent),
    );
    expect(bare, name).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(lines).toHaveCount(0);
  }
});

test.describe("«Duplicar» a row on the phone", () => {
  const rows = (page: Page) => page.locator(".m-swipe-row");
  const sheet = (page: Page) => page.locator(".m-bottom-sheet");
  test("task 242 · held down, its menu has it: the copy is there and «Deshacer» takes it away; refused or with no connection, it says so and there is no copy", async ({
    browser,
  }) => {
    await onPhone(browser, {}, async (page) => {
      await toBooks(page);
      await expect(rows(page)).toHaveCount(3);
      const duplicate = async () => {
        await hold(page, page.locator(".m-swipe-row", { hasText: "Rayuela" }).first());
        const line = page.getByRole("button", { name: "Duplicar", exact: true });
        await grown(line);
        await page.screenshot({ path: `${SHOTS}/phone-duplicate-held.png` });
        await line.tap();
        await expect(sheet(page)).toHaveCount(0);
      };
      await duplicate();
      await expect(rows(page)).toHaveCount(4);
      await expect(rows(page).filter({ hasText: "Rayuela" })).toHaveCount(2);
      await page.locator(".toast").getByRole("button", { name: "Deshacer" }).tap();
      await expect(rows(page)).toHaveCount(3);
      await fault(page, { on: "POST api/data/types/t_libro/rows", status: 500, error: "disk" });
      await duplicate();
      await expect(page.locator(".toast")).toContainText("No se pudo guardar");
      await fault(page, null);
      await offline(page, true);
      await duplicate();
      await expect(page.locator(".toast")).toContainText(/conexión/i);
      await expect(rows(page)).toHaveCount(3);
    });
  });

  test("task 242 · a row open has it in «Más», also in English", async ({ browser }) => {
    for (const [language, more, duplicate, undo] of [
      ["es", "Más", "Duplicar", "Deshacer"],
      ["en", "More", "Duplicate", "Undo"],
    ] as const)
      await onPhone(browser, { language }, async (page) => {
        await toBooks(page);
        await page.locator(".m-item-main", { hasText: "Rayuela" }).tap();
        await page.locator(".m-top").getByRole("button", { name: more, exact: true }).tap();
        const line = page.getByRole("menuitem", { name: duplicate, exact: true });
        await expect(line).toBeVisible();
        await grown(page.locator(".m-action-sheet"));
        await page.screenshot({ path: `${SHOTS}/phone-duplicate-${language}.png` });
        await line.tap();
        await expect(page.locator(".toast").getByRole("button", { name: undo })).toBeVisible();
        await page.locator(".m-top").getByRole("button").first().tap();
        await expect(rows(page)).toHaveCount(4);
      });
  });
});

test.describe("a list with more options than it is given", () => {
  /** «Apuntar gasto» with a «Proyecto», and `n` projects of invented names: the server gives 500 at once. */
  const projects = (n: number): Options => {
    const s = JSON.parse(EXAMPLES["screen-capture-expense.json"]!);
    s.components[0].fields.splice(-1, 0, {
      ...{ id: "f_proyecto", label: "Proyecto", required: false, help: null, visible_when: null },
      ...{ type: "choice", options: null, source: "link-f_proyecto", searchable: true },
      ...{ style: "dropdown", default: null },
    });
    const options = Array.from({ length: n }, (_, i) => ({
      value: `e_${String(i + 1).padStart(4, "0")}`,
      label: `Proyecto ${String(i + 1).padStart(4, "0")}`,
      group: null,
    }));
    return {
      examples: {
        "screen-capture-expense.json": JSON.stringify(s),
        "options-link-f_proyecto.json": JSON.stringify({ options }),
      },
    };
  };
  const note = (l: Locator | Page) => l.locator(".options-note");
  const asked = (page: Page) => requests(page, "GET api/v1/options/link-f_proyecto");

  test("task 242 · it says there are more, what is typed is looked for in all of them, and one out of the first 500 is chosen and sent by its name", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, "/?still", projects(730));
    await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
    const field = page.locator(".side-panel .field", { hasText: "Proyecto" });
    const input = field.locator("input");
    await input.click();
    await expect(note(field)).toHaveText("Hay más de 200: escribe para buscar");
    await expect(note(field)).toBeInViewport({ ratio: 1 });
    // The option the arrows are on stays over it.
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
    const active = field.locator(".option.active");
    await expect(active).toHaveText("Proyecto 0013");
    const [a, n] = [(await active.boundingBox())!, (await note(field).boundingBox())!];
    expect(a.y + a.height).toBeLessThanOrEqual(n.y + 0.5);
    await expect(field.getByRole("status")).toHaveText("Hay más de 200: escribe para buscar");
    await page.screenshot({ path: `${SHOTS}/options-more.png` });
    // Enter before the answer comes sends nothing: what he typed would be lost without a word.
    await page.locator(".side-panel").getByLabel("Importe").fill("12,50");
    const category = page.locator(".side-panel .field", { hasText: "Categor" }).locator("input");
    await category.click();
    await page.keyboard.press("Enter");
    await input.fill("0712");
    await page.keyboard.press("Enter");
    expect(await requests(page, "POST api/v1/actions")).toEqual([]);
    await expect(field.getByRole("option")).toHaveText(["Proyecto 0712"]);
    await expect(note(field)).toHaveCount(0);
    await page.keyboard.press("Enter");
    await expect(field).toContainText("Proyecto 0712");
    await page.locator(".side-panel").getByRole("button", { name: "Guardar" }).click();
    await expect
      .poll(async () => (await requests(page, "POST api/v1/actions"))[0] ?? "")
      .toContain('"f_proyecto":"e_0712"');
  });

  test("task 242 · typed at a person's pace it asks once it rests; if the search fails, it shows what it has and says so", async ({
    page,
  }) => {
    await openApp(page, "/?still", projects(730));
    await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
    const field = page.locator(".side-panel .field", { hasText: "Proyecto" });
    await field.locator("input").click();
    await expect(field.getByRole("option").first()).toBeVisible();
    const before = (await asked(page)).length;
    await field.locator("input").pressSequentially("proyecto 07", { delay: 60 });
    // Every one with «07» in its number, and not only those of the first 500.
    await expect(field.getByRole("option")).toHaveCount(48);
    await expect(field.getByRole("option").last()).toHaveText("Proyecto 0730");
    expect((await asked(page)).length - before).toBeLessThanOrEqual(3);
    await offline(page, true);
    await field.locator("input").fill("proyecto 04");
    await expect(note(field)).toHaveText("Solo se ha buscado en las 500 primeras");
    await expect(field.getByRole("option")).toHaveCount(114);
  });

  test("task 242 · one that fits says nothing and asks nothing more", async ({ page }) => {
    await openApp(page, "/?still", projects(40));
    await page.locator(".doc-actions").getByRole("button", { name: "Apuntar gasto" }).click();
    const field = page.locator(".side-panel .field", { hasText: "Proyecto" });
    await field.locator("input").click();
    await expect(field.getByRole("option")).toHaveCount(40);
    await expect(note(field)).toHaveCount(0);
    const before = (await asked(page)).length;
    await field.locator("input").fill("0012");
    await expect(field.getByRole("option")).toHaveCount(1);
    await page.waitForTimeout(400);
    expect(await asked(page)).toHaveLength(before);
  });

  test("task 242 · on a phone, in English, the note is in sight over the list", async ({
    browser,
  }) => {
    await onPhone(browser, { ...projects(730), language: "en" }, async (page) => {
      await page.locator(".m-fab").tap();
      await page.locator(".m-capture").tap();
      await page.getByRole("button", { name: /^More details/ }).tap();
      const field = page.locator(".field", { hasText: "Proyecto" });
      await field.locator("input").tap();
      await expect(note(field)).toHaveText("More than 200: type to search");
      await note(field).scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${SHOTS}/options-more-phone.png` });
      await field.locator("input").fill("0712");
      await field.getByRole("option", { name: "Proyecto 0712" }).tap();
      await expect(field).toContainText("Proyecto 0712");
      // Folded and unfolded, the one chosen still says its name.
      await page.getByRole("button", { name: /^More details/ }).tap();
      await expect(field).toHaveCount(0);
      await page.getByRole("button", { name: /^More details/ }).tap();
      await expect(field.locator(".picked-chip")).toHaveText("Proyecto 0712");
    });
  });
});

test.describe("mail that waits because 20 questions wait for an answer", () => {
  const ID = "a_01jx8x0t2v4x6z8b0d2f4m0c01";
  const HOUR = 3_600_000;
  const TEXT = "Leer correo tiene correo en espera: ya hay 20 preguntas sin contestar.";
  const failed = (id: string, ago: number, more: Partial<FakeRun> = {}): FakeRun => ({
    id,
    at: Date.now() - HOUR * ago,
    version: 1,
    startedBy: "schedule",
    state: "failed",
    trigger: "trigger",
    step: "p-ask",
    error: {
      step: "p-ask",
      failure: { code: "other" },
      people: { code: "ask.waiting", detail: { max: 20 } },
    },
    steps: {
      trigger: { state: "done", in: {}, out: { main: 1 }, ms: 5, retries: 0, failed: 0, asked: 0 },
      "p-ask": {
        ...{ state: "failed", in: { main: 1 }, out: {}, ms: 5, retries: 0, failed: 1, asked: 0 },
        error: { failure: { code: "other" }, people: { code: "ask.waiting", detail: { max: 20 } } },
      },
    },
    ...more,
  });
  const mail = (runs: FakeRun[]) => {
    const a = readMail(ID);
    // Its doubts are asked (AU-252): the step that found no room.
    a.steps.push({
      id: "p-ask",
      name: "Preguntar",
      type: "ask",
      params: { question: "¿Dónde va?" },
    } as never);
    return { ...a, published: { versions: 1 }, runs } as never;
  };
  const RUNS = () => [
    failed("r_01jespera", 1, { held: "waiting", notice: { kind: "held", text: TEXT } }),
    failed("r_01jpasado", 5, { held: "past" }),
    failed("r_01jfallo", 9, {
      error: { step: "p-ask", failure: { code: "row.missing" } } as never,
    }),
  ];
  const items = (page: Page) => page.locator(".auto-runs-item");
  const how = (page: Page) => page.locator(".auto-runs-how");

  test("task 242 · «Ejecuciones» says it waits and that it is read by itself, never that it failed; «Fallos» leaves it out", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const language of ["es", "en"] as const) {
      const es = language === "es";
      await openApp(page, "/?still", { language, automations: [mail(RUNS())], agenda: true });
      await page
        .locator(".sidebar")
        .getByRole("button", { name: es ? "Automatizaciones" : "Automations", exact: true })
        .click();
      if (!es) await page.getByRole("tab", { name: "Table" }).click();
      await page.locator(".db-table tbody tr").first().getByText("Leer correo").click();
      await page
        .locator(".auto-head")
        .getByRole("tab", { name: es ? "Ejecuciones" : "Runs" })
        .click();
      await expect(how(page)).toHaveText(
        es
          ? ["En espera", "Esperó y se volvió a leer", /^Falló/]
          : ["On hold", "Waited, then read again", /^Failed/],
      );
      await expect(page.locator(".auto-runs-how.bad")).toHaveCount(1);
      await items(page).first().click();
      const bar = page.locator(".auto-run-bar");
      await expect(bar.locator(".auto-run-why")).toHaveText(
        es
          ? "Ya había 20 preguntas sin contestar. Boni leerá este correo por su cuenta cuando contestes alguna."
          : "20 questions were already unanswered. Boni will read this email automatically once you answer one.",
      );
      // What it told says the same: once is enough.
      await expect(bar).not.toContainText(TEXT);
      await expect(bar).not.toContainText(es ? /falló/i : /failed/i);
      await expect(page.locator(".auto-run-canvas .auto-card")).toHaveCount(6);
      await expect(page.locator(".auto-run-canvas")).not.toContainText(es ? /falló/i : /failed/i);
      await expect(page.locator(".auto-run-canvas .auto-card.failed")).toHaveCount(0);
      await page.screenshot({ path: `${SHOTS}/mail-waits-${language}.png` });
      // Nor each step, one by one.
      await bar.getByRole("button", { name: es ? "Ver cada paso" : "Show each step" }).click();
      const steps = page.locator(".auto-tree");
      await expect(steps).toContainText(es ? "En espera" : "On hold");
      await expect(steps).not.toContainText(es ? /falló/i : /failed/i);
      await page.keyboard.press("Escape");
      await page.getByRole("radio", { name: es ? "Fallos" : "Failures", exact: true }).click();
      await expect(items(page)).toHaveCount(1);
    }
  });

  test("task 242 · on a phone the list and the run say it waits, whole within the screen", async ({
    browser,
  }) => {
    await onPhone(browser, { automations: [mail(RUNS())], agenda: true }, async (page) => {
      await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
      await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
      await page.getByText("Leer correo", { exact: true }).first().tap();
      await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).tap();
      await expect(how(page)).toHaveText(["En espera", "Esperó y se volvió a leer", /^Falló/]);
      await page.screenshot({ path: `${SHOTS}/mail-waits-phone-list.png` });
      await items(page).first().tap();
      await expect(page.locator(".auto-run-why")).toContainText("cuando contestes alguna");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: `${SHOTS}/mail-waits-phone.png` });
    });
  });

  test("task 242 · a server of before does not say it waits: it is said as before", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", {
      automations: [mail([failed("r_01jantes", 1)])],
      agenda: true,
    });
    await page
      .locator(".sidebar")
      .getByRole("button", { name: "Automatizaciones", exact: true })
      .click();
    await page.locator(".db-table tbody tr").first().getByText("Leer correo").click();
    await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).click();
    await expect(how(page)).toHaveText([/^Falló en «Preguntar»/]);
  });
});

test.describe("a mail of which something could not be used (task 345)", () => {
  const ID = "a_01jx8x0t2v4x6z8b0d2f4m0c02";
  const LOST =
    "Leer correo dejó un correo sin leer: lo intentó varias veces y ninguna salió bien. Ábrelo desde aquí o prueba otra vez con «Reintentar».";
  const step = (state: string, more: object = {}) => ({
    ...{ state, in: { main: 1 }, out: {}, ms: 5, retries: 0, failed: 0, asked: 0 },
    ...more,
  });
  const run = (id: string, ago: number, more: Partial<FakeRun>): FakeRun => ({
    id,
    at: Date.now() - 3_600_000 * ago,
    version: 1,
    startedBy: "schedule",
    trigger: "trigger",
    fields: { id: "m1" },
    steps: { trigger: step("done", { out: { main: 1 } }), "p-reader": step("done") },
    ...more,
  });
  const bad = {
    message: "boni: model-bad-answer",
    failure: { code: "other", detail: { why: "link,due" } },
  };
  const RUNS = (mail = "m1") => [
    run("r_01jfuera", 1, {
      state: "done",
      fields: { id: mail },
      line: {
        writes: [],
        asked: [{ collection: "tareas", name: "Tareas", action: "create", n: 1 }],
        outside: true,
        left: { link: 1, time: 1 },
      },
    }),
    run("r_01jperdido", 5, {
      state: "failed",
      step: "p-reader",
      error: { step: "p-reader", ...bad } as never,
      notice: { kind: "failed", text: LOST },
      steps: { trigger: step("done"), "p-reader": step("failed", { failed: 1, error: bad }) },
    }),
  ];
  const options = (mail?: string): Options => ({
    automations: [{ ...readMail(ID), published: { versions: 1 }, runs: RUNS(mail) } as never],
    agenda: true,
    mail: true,
  });
  const bar = (page: Page) => page.locator(".auto-run-bar");
  const toRuns = async (page: Page, es = true) => {
    await page
      .locator(".sidebar")
      .getByRole("button", { name: es ? "Automatizaciones" : "Automations", exact: true })
      .click();
    if (!es) await page.getByRole("tab", { name: "Table" }).click();
    await page.locator(".db-table tbody tr").first().getByText("Leer correo").click();
    await page
      .locator(".auto-head")
      .getByRole("tab", { name: es ? "Ejecuciones" : "Runs" })
      .click();
  };

  test("task 345 · its run says how many things were left out and why, and one left unread why, with the mail to open from there", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const language of ["es", "en"] as const) {
      const es = language === "es";
      await openApp(page, "/?still", { ...options(), language });
      await toRuns(page, es);
      await page.locator(".auto-runs-item").first().click();
      await expect(bar(page)).toContainText(
        es
          ? "dejó fuera 2 cosas que no valían: un título llevaba un enlace, una hora que no existe"
          : "left out 2 things of no use: a title had a link, a time that does not exist",
      );
      await page.screenshot({ path: `${SHOTS}/mail-left-out-${language}.png` });
      await page.locator(".auto-runs-item").nth(1).click();
      await expect(bar(page).locator(".auto-run-why")).toHaveText(
        es
          ? "La respuesta del modelo no valía: un título llevaba un enlace, una fecha que no existe"
          : "The model's answer was of no use: a title had a link, a date that does not exist",
      );
      await expect(bar(page)).toContainText(LOST);
      await expect(
        bar(page).getByRole("button", { name: es ? "Reintentar" : "Retry" }),
      ).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/mail-lost-${language}.png` });
      // By the keyboard, as any other: the mail itself, read in its page.
      await bar(page)
        .getByRole("button", { name: es ? "Abrir el correo" : "Open the mail" })
        .focus();
      await page.keyboard.press("Enter");
      await expect(bar(page)).toHaveCount(0);
      await expect(page.locator(".mail-view").first()).toBeVisible();
    }
  });

  test("task 345 · a mail that is gone, or no network, is said, and the run stays where it was", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page, "/?still", options("m_ya_no_esta"));
    await toRuns(page);
    const open = bar(page).getByRole("button", { name: "Abrir el correo" });
    await open.click();
    await expect(page.locator(".toast")).toContainText(/no|encuentra/i);
    await expect(open).toBeVisible();
    await offline(page, true);
    await open.click();
    await expect(page.locator(".toast").last()).toContainText(/conexión|dispositivo/i);
    await expect(open).toBeVisible();
  });

  test("task 345 · on a phone both are read whole within the screen, and the mail opens", async ({
    browser,
  }) => {
    await onPhone(browser, options(), async (page) => {
      await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
      await page.locator(".m-item-main", { hasText: "Automatizaciones" }).tap();
      await page.getByText("Leer correo", { exact: true }).first().tap();
      await page.locator(".auto-head").getByRole("tab", { name: "Ejecuciones" }).tap();
      await page.locator(".auto-runs-item").nth(1).tap();
      await expect(page.locator(".auto-run-why")).toContainText("una fecha que no existe");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: `${SHOTS}/mail-lost-phone.png` });
      await bar(page).getByRole("button", { name: "Abrir el correo" }).tap();
      await expect(page.locator(".mail-view").first()).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/mail-opened-phone.png` });
    });
  });
});
