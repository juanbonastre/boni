import { expect, type Locator, type Page, test } from "@playwright/test";
import { FLOWS, MAP, MODELS, RUN_MAIL } from "./agent-scenarios.ts";
import { ALL_DONE, books, step, TESTED, testOf } from "./automation-data.ts";
import {
  BEFORE,
  card,
  cards,
  exprOf,
  FIVE_MIN,
  head,
  KINDS,
  lastName,
  list,
  logLine,
  nameBox,
  openCanvas,
  openStep,
  param,
  press,
  SI_FAILS,
  saved,
  testBar,
  VIEWED,
  view,
} from "./automations-kit.ts";
import {
  addFilter,
  elsewhere,
  entered,
  fault,
  grown,
  openApp,
  openInTree,
  TEMPLATE,
} from "./fixtures.ts";

/**
 * The small faults of «Automatizaciones», its editor and its canvas, and of Boni's own «Actividad», «Ejecuciones» and
 * «Uso de la IA» (task 225): each test is one of them, by its number in the report.
 */

const NAME = TESTED.name;
const CONVERTED_AT = Date.now() - 10 * 86_400_000;
const open = (page: Page, automations: unknown[], more: Record<string, unknown> = {}) =>
  openApp(page, "/?still", { automations, agent: BEFORE(), ...more } as Parameters<
    typeof openApp
  >[2]);
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return b;
};
const more = async (page: Page, item: string) => {
  await head(page).getByRole("button", { name: "Más" }).click();
  await page.getByRole("menuitem", { name: item, exact: true }).click();
};
const published = (page: Page) => head(page).locator(".auto-published");
const why = (page: Page) => view(page).locator(".auto-view-why");
/** «Revisar pendientes» up to a «Código» that could not run. */
const CODE = {
  id: "a_01jx8x0t2v4x6z8b0d2f4h6c01",
  name: "Calcular con código",
  updated: 1761990000000,
  steps: [
    TESTED.steps[0],
    TESTED.steps[1],
    step("s_01jcodigo", "Código", "code", {
      source: `const filas = $input.all().filter((f) => f.json.titulo.includes("${"largo ".repeat(20)}"));\nreturn filas;`,
    }),
  ],
  arrows: [
    { from: { step: "s_inicio", output: "main" }, to: { step: "s_01jbuscar", input: "main" } },
    { from: { step: "s_01jbuscar", output: "main" }, to: { step: "s_01jcodigo", input: "main" } },
  ],
  places: [
    { step: "s_inicio", x: 0, y: 0 },
    { step: "s_01jbuscar", x: 300, y: 0 },
    { step: "s_01jcodigo", x: 600, y: 0 },
  ],
};
const CODE_FAILS = testOf(
  {
    s_inicio: ALL_DONE.s_inicio,
    s_01jbuscar: ALL_DONE.s_01jbuscar,
    s_01jcodigo: {
      state: "failed",
      rows: { "in:main": books(3) },
      out: { main: 0 },
      error: {
        message: "x",
        failure: { code: "other" },
        why: { code: "code.unavailable", detail: { reason: "unavailable" } },
      },
    },
  },
  { kept: FIVE_MIN },
  CODE as never,
);
/** A «Fecha» no arrow reaches, whole but for that. */
const LOOSE = {
  ...VIEWED,
  id: "a_01jx8x0t2v4x6z8b0d2f4h6c02",
  name: "Con un paso suelto",
  steps: [
    ...VIEWED.steps.slice(0, 2),
    step("s_01jsuelto", "Fecha", "date", {
      action: "startOf",
      date: "2026-12-25",
      unit: "month",
      to: "mes",
    }),
  ],
  arrows: VIEWED.arrows.slice(0, 1),
  places: [...VIEWED.places.slice(0, 2), { step: "s_01jsuelto", x: 300, y: 220 }],
};

test.describe("on the computer", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("problem 357 · the rows a step gave are beside its «+», not under it", async ({ page }) => {
    await open(page, [testOf(ALL_DONE, { kept: FIVE_MIN })]);
    await openCanvas(page, NAME, 7);
    const out = page.locator(".auto-flow .auto-out", { has: page.locator(".auto-out-count") });
    await expect(out.first()).toBeVisible();
    const apart = await out.evaluateAll((all) =>
      all.map((o) => {
        const [n, plus] = [".auto-out-count", ".auto-out-add"].map((s) =>
          (o.querySelector(s) as Element).getBoundingClientRect(),
        ) as [DOMRect, DOMRect];
        const edge = (o.closest(".auto-card") as Element).getBoundingClientRect().right;
        return (
          n.left >= edge &&
          (n.left >= plus.right ||
            n.right <= plus.left ||
            n.bottom <= plus.top ||
            n.top >= plus.bottom)
        );
      }),
    );
    expect(apart.length).toBeGreaterThan(0);
    expect(apart).toEqual(apart.map(() => true));
  });

  test("problem 389 · Ctrl+Z and Ctrl+Y in a step's text leave the caret by what came back, in an expression and in a plain field", async ({
    page,
  }) => {
    await open(page, [VIEWED, KINDS]);
    await openCanvas(page, VIEWED.name, 5);
    await openStep(page, "s_01jfiltrar");
    const expr = param(page, "where").locator(".auto-expr");
    await expr.click();
    await press(page, "End");
    await page.keyboard.type(" y algo más");
    await press(page, "Home");
    await page.keyboard.type("antes ");
    await expect.poll(() => exprOf(expr)).toBe("antes {{ $json.minimo }} y algo más");
    await press(page, "Control+z");
    await expect.poll(() => exprOf(expr)).toBe("{{ $json.minimo }}");
    await press(page, "Control+y");
    await expect.poll(() => exprOf(expr)).toBe("antes {{ $json.minimo }} y algo más");
    await press(page, "Escape");
    await press(page, "Escape");
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    // A field with no chip: the word is cut from its start, comes back, and what is typed next goes beside it.
    await openCanvas(page, KINDS.name, 2);
    await openStep(page, "s_01jmarcar");
    const text = view(page).locator('.auto-value-fixed input[type="text"]');
    await expect(text).toHaveValue("Leído entero");
    await text.focus();
    await press(page, "Home");
    await press(page, "Control+Delete");
    await expect(text).not.toHaveValue("Leído entero");
    await press(page, "Control+z");
    await expect(text).toHaveValue("Leído entero");
    const at = await text.evaluate((el) => (el as HTMLInputElement).selectionStart ?? -1);
    expect(at).toBeLessThan("Leído entero".length);
  });

  test("problem 453 · in «Buscar un paso» Enter adds the first found and the arrows go through the list, all of it said to a reader", async ({
    page,
  }) => {
    await open(page, [VIEWED]);
    await openCanvas(page, VIEWED.name, 5);
    const find = page.getByRole("textbox", { name: "Buscar un paso" });
    const on = page.locator(".auto-panel .auto-start-row.on");
    await page.locator(".auto-add-top").click();
    await expect(find).toBeFocused();
    // Nothing looked for: Enter adds nothing until an arrow marks one.
    await press(page, "Enter");
    await expect(cards(page)).toHaveCount(5);
    await press(page, "ArrowDown");
    await expect(on).toHaveCount(1);
    const first = await on.innerText();
    await press(page, "ArrowDown");
    await expect(on).not.toHaveText(first);
    await press(page, "ArrowUp");
    await expect(on).toHaveText(first);
    expect(await find.getAttribute("aria-activedescendant")).toBe(await on.getAttribute("id"));
    // Esc leaves it with nothing added.
    await press(page, "Escape");
    await expect(page.locator(".auto-panel")).toHaveCount(0);
    await page.locator(".auto-add-top").click();
    await page.keyboard.type("orden");
    await expect(on).toHaveText("Ordenar filas");
    await press(page, "Enter");
    await expect(view(page).getByRole("textbox", { name: "Nombre del paso" })).toHaveValue(
      "Ordenar filas",
    );
    await expect(cards(page)).toHaveCount(6);
  });

  test("problem 454 · the step that failed, deleted, keeps its name in «Registro» and is no longer a link; Undo makes it one again", async ({
    page,
  }) => {
    await open(page, [testOf(SI_FAILS, { state: "failed", failedAt: "s_01jsi", kept: FIVE_MIN })]);
    await openCanvas(page, NAME, 7);
    await expect(logLine(page)).toContainText("«Si»");
    const link = testBar(page).locator("button.auto-log-line");
    await expect(link).toHaveCount(1);
    await card(page, "s_01jsi").click();
    await press(page, "Delete");
    await expect(cards(page)).toHaveCount(6);
    await expect(logLine(page)).toContainText("«Si»");
    await expect(logLine(page)).not.toContainText("s_01jsi");
    await expect(link).toHaveCount(0);
    await press(page, "Control+z");
    await expect(cards(page)).toHaveCount(7);
    await expect(link).toHaveCount(1);
  });

  test("problem 455 · Ctrl+A on the canvas selects every step and no text of the screen; in a field, its text", async ({
    page,
  }) => {
    await open(page, [VIEWED]);
    await openCanvas(page, VIEWED.name, 5);
    const flow = await box(page.locator(".auto-flow"));
    await page.mouse.click(flow.x + flow.width / 2, flow.y + 20);
    await press(page, "Control+a");
    await expect(page.locator(".react-flow__node.selected")).toHaveCount(5);
    expect(await page.evaluate(() => String(window.getSelection()))).toBe("");
    await nameBox(page).focus();
    await press(page, "Control+a");
    expect(
      await nameBox(page).evaluate((el) => {
        const i = el as HTMLInputElement;
        return [i.selectionStart, i.selectionEnd];
      }),
    ).toEqual([0, VIEWED.name.length]);
  });

  for (const language of ["es", "en"] as const)
    test(`problem 496 497 · a long name is cut with an ellipsis in its cell, and the notice of the conversion is a title with no sentence and no «flujo» (${language})`, async ({
      page,
    }) => {
      const long = `Una automatización con un nombre ${"muy ".repeat(30)}largo`;
      const conversion = { state: "converted", at: CONVERTED_AT, changes: [], skipped: 0 };
      await open(page, [{ ...VIEWED, name: long, conversion }], { language });
      await page
        .locator(".sidebar")
        .getByRole("button", { name: language === "es" ? "Automatizaciones" : "Automations" })
        .click();
      const band = page.getByRole("region", {
        name: language === "es" ? "Convertidas en automatizaciones" : "Converted to automations",
      });
      await expect(band).toBeVisible();
      expect(await band.innerText()).not.toMatch(/flujo|flow/i);
      const name = page.locator(".db-table tbody .db-title-open").first();
      expect(
        await name.evaluate((el) => {
          const cell = (el.closest("td") as Element).getBoundingClientRect();
          const s = getComputedStyle(el);
          return {
            cut: el.scrollWidth > el.clientWidth,
            // The dots are drawn by a block's own overflow, never by a flex box's.
            dots: [s.display, s.textOverflow, s.overflowX],
            inside: el.getBoundingClientRect().right <= cell.right + 0.5,
          };
        }),
      ).toEqual({ cut: true, dots: ["block", "ellipsis", "hidden"], inside: true });
    });

  test("problem 498 · the header says one state and «Registro» one, with the rest in the tooltip and in the unfolded test", async ({
    page,
  }) => {
    await open(page, [
      { ...testOf(ALL_DONE, { kept: FIVE_MIN }), published: { versions: 2, enabled: true } },
    ]);
    await openCanvas(page, NAME, 7);
    await expect(published(page)).toHaveText("Versión 2");
    await expect(published(page)).toHaveAttribute("title", /^Guardado · /);
    // «Guardado» is still said to a reader, and takes no room beside it.
    await expect(saved(page)).toHaveText("Guardado");
    expect((await box(saved(page))).width).toBeLessThanOrEqual(1);
    await expect(logLine(page)).toHaveText("Completada");
    await expect(logLine(page)).toHaveAttribute("title", /Última prueba .*7 pasos/);
    // A change: one word too.
    await nameBox(page).fill("Revisar lo pendiente");
    await press(page, "Tab");
    await expect(published(page)).toHaveText("Con cambios");
  });

  test("problem 499 · the first step's name is read whole on its card, its summary with it, inside the card", async ({
    page,
  }) => {
    await open(page, [VIEWED]);
    await openCanvas(page, VIEWED.name, 5);
    const first = card(page, "s_inicio");
    await expect(first.locator(".auto-card-name")).toHaveText("Disparado por el usuario");
    for (const id of ["s_inicio", "s_01jbuscar"])
      expect(
        await card(page, id)
          .locator(".auto-card-name")
          .evaluate((el) => {
            const c = (el.closest(".auto-card") as Element).getBoundingClientRect();
            const last = (el.parentElement as Element).lastElementChild as Element;
            return [
              el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
              last.getBoundingClientRect().bottom <= c.bottom,
            ];
          }),
      ).toEqual([true, true]);
  });

  test("problem 500 · a «Código»'s «Lo que llega» is a control like the rest, its failure says «Falló» before why, and its box starts at its first letter", async ({
    page,
  }) => {
    await open(page, [CODE_FAILS]);
    await openCanvas(page, CODE.name, 3);
    await openStep(page, "s_01jcodigo");
    const failed = view(page).locator('[data-out="failed"]');
    await expect(failed.locator(".auto-out-state")).toHaveText("Falló");
    await expect(failed.locator(".auto-out-failure")).not.toBeEmpty();
    await expect(view(page)).not.toContainText("Sin conexiones: ");
    const editor = param(page, "source").locator(".cm-scroller");
    await expect(editor).toBeVisible();
    expect(await editor.evaluate((el) => el.scrollLeft)).toBe(0);
    const selects = view(page).locator("select");
    for (const s of await selects.all()) await expect(s).toHaveClass(/\binput\b/);
  });

  test("problem 501 · in a step's view the three columns' heads are on one line, the fields start where their tab does, and every box is 16 px", async ({
    page,
  }) => {
    await open(page, [testOf(ALL_DONE, { kept: FIVE_MIN }), KINDS]);
    await openCanvas(page, NAME, 7);
    await openStep(page, "s_01jbuscar");
    const foot = async (l: Locator) => {
      const b = await box(l);
      return b.y + b.height;
    };
    const heads = view(page).locator(".auto-view-col-head");
    await expect(heads).toHaveText(["Entrada", "Salida"]);
    const tabs = view(page).locator(".auto-tabs").first();
    const line = await foot(tabs);
    for (const h of await heads.all()) expect(Math.abs((await foot(h)) - line)).toBeLessThan(1.5);
    const start = (l: Locator) =>
      l.evaluate((el) => {
        const r = document.createRange();
        r.selectNodeContents(el);
        return r.getBoundingClientRect().left;
      });
    const tab = await start(view(page).getByRole("tab", { name: "Parámetros" }));
    const field = (await box(view(page).locator(".auto-param").first())).x;
    expect(Math.abs(tab - field)).toBeLessThan(1.5);
    await press(page, "Escape");
    await head(page).getByRole("button", { name: "Volver a Automatizaciones" }).click();
    await openCanvas(page, KINDS.name, 2);
    await openStep(page, "s_01jmarcar");
    const size = await box(view(page).locator('.auto-value-fixed input[type="checkbox"]'));
    expect([size.width, size.height]).toEqual([16, 16]);
  });

  test("problem 502 · the canvas has the margins of its list, «⋯» those of every menu, and «Ejecuciones» says once there are none", async ({
    page,
  }) => {
    await open(page, [{ ...VIEWED, published: { versions: 1, enabled: true } }]);
    await list(page);
    const sideways = async (l: Locator) => {
      const b = await box(l);
      return [Math.round(b.x), Math.round(b.x + b.width)];
    };
    const table = (await sideways(page.locator(".flows-page").first()))[0];
    await openCanvas(page, VIEWED.name, 5);
    const canvas = page.locator(".auto-canvas");
    await entered(page);
    const main = await box(page.locator(".content.page-doc"));
    const b = await box(canvas);
    expect([Math.round(b.x - main.x), Math.round(main.x + main.width - b.x - b.width)]).toEqual([
      48, 48,
    ]);
    expect(table).toBeLessThanOrEqual(Math.round(b.x));
    expect(900 - b.y - b.height).toBeGreaterThanOrEqual(16);
    await head(page).getByRole("button", { name: "Más" }).click();
    const menu = page.locator(".pop-box");
    await grown(menu);
    const [m, row] = [await box(menu), await box(menu.getByRole("menuitem").first())];
    expect(row.x - m.x).toBeGreaterThanOrEqual(4);
    expect(row.y - m.y).toBeGreaterThanOrEqual(4);
    await press(page, "Escape");
    await expect(menu).toHaveCount(0);
    await head(page).getByRole("tab", { name: "Ejecuciones" }).click();
    await expect(page.getByText("Sin ejecuciones")).toHaveCount(1);
  });

  test("problem 523 · deleted in another tab, the editor says so and offers «Restaurar», which brings it back with the change it owed; with no network it stays said", async ({
    page,
  }) => {
    await open(page, [VIEWED]);
    await openCanvas(page, VIEWED.name, 5);
    await elsewhere(page, "DELETE", `api/data/rows/sys_auto_${VIEWED.id}`);
    await nameBox(page).fill("Revisar más libros");
    await press(page, "Tab");
    await expect(saved(page)).toContainText("Eliminada en otro sitio");
    await expect(head(page).getByRole("button", { name: "Reintentar" })).toHaveCount(0);
    const back = head(page).getByRole("button", { name: "Restaurar", exact: true });
    // The connection down: it is not restored, and nothing says it was.
    await fault(page, { on: "POST api/" });
    await back.click();
    await expect(page.locator(".toast")).toBeVisible();
    await expect(page.locator(".toast")).not.toContainText("restaurada");
    await expect(saved(page)).toContainText("Eliminada en otro sitio");
    await fault(page, null);
    await back.click();
    await expect(page.locator(".toast")).toContainText("«Revisar más libros» restaurada y apagada");
    await expect(saved(page)).toHaveText("Guardado");
    expect(await lastName(page, `PUT api/agent/automations/${VIEWED.id}/draft `)).toBe(
      "Revisar más libros",
    );
    // «Eliminadas» says the same word for the same thing.
    await more(page, "Eliminar");
    const rows = page.locator(".db-table tbody tr");
    await expect(rows.filter({ hasText: "Revisar más libros" })).toHaveCount(0);
    await page.locator(".flows-head").getByRole("button", { name: "Más" }).click();
    await page.getByRole("menuitem", { name: "Eliminadas", exact: true }).click();
    await expect(
      page.getByRole("dialog", { name: "Eliminadas" }).getByRole("button", { name: "Restaurar" }),
    ).toHaveCount(1);
  });

  for (const language of ["es", "en"] as const)
    test(`problem 526 · a step no trigger reaches says so instead of being tested in silence, its date in words, and a new step opens with nothing in red (${language})`, async ({
      page,
    }) => {
      const es = language === "es";
      const says = es ? "Ningún disparador llega a este paso" : "No trigger reaches this step";
      await open(page, [LOOSE], { language });
      await page
        .locator(".sidebar")
        .getByRole("button", { name: es ? "Automatizaciones" : "Automations", exact: true })
        .click();
      await page.locator(".db-table tbody").getByText(LOOSE.name, { exact: true }).click();
      await expect(cards(page)).toHaveCount(3);
      const summary = card(page, "s_01jsuelto").locator(".auto-card-summary");
      await expect(summary).toContainText(es ? "25 dic 2026" : "25 Dec 2026");
      await expect(summary).not.toContainText("2026-12-25");
      // Its bar on the canvas answers with why.
      await card(page, "s_01jsuelto").click();
      const test = es ? "Probar paso" : "Test step";
      await page.locator(".auto-bar").getByRole("button", { name: test }).click();
      await expect(page.locator(".toast")).toContainText(says);
      await openStep(page, "s_01jsuelto");
      await expect(why(page)).toHaveText(says);
      await expect(view(page).getByRole("button", { name: test }).first()).toBeDisabled();
      await press(page, "Escape");
      // One just added is not told off before anything is written in it.
      await page.locator(".auto-add-top").click();
      await page.keyboard.type(es ? "diferencia" : "difference");
      await press(page, "Enter");
      await expect(view(page)).toBeVisible();
      await expect(param(page, "date")).toBeVisible();
      await expect(view(page).locator('[aria-invalid="true"]')).toHaveCount(0);
    });

  test("problem 450 · «Actividad» says «Tú» where the device is not known and «Borró» for what was deleted", async ({
    page,
  }) => {
    await openApp(page, "/?still", { pages: [TEMPLATE("actividad")] });
    await openInTree(page, "Actividad");
    const table = page.locator(".db-table").last();
    const row = table.locator("tbody tr").filter({ hasText: "Tú · borró Libros" });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("Borró");
    await expect(page.locator(".page-doc")).not.toContainText("?");
  });

  test("problem 451 · a run of «Ejecuciones» says what it was about, its hour and how it ended, and a click opens it: an automation's in its editor, any other on the map", async ({
    page,
  }) => {
    await open(page, [{ ...TESTED, published: { versions: 1, enabled: true } }], {
      pages: [TEMPLATE("registro")],
      agent: {
        ...BEFORE(),
        "GET api/agent/runs/:id": [RUN_MAIL],
        "GET api/agent/map": [MAP],
        "GET api/agent/models": [MODELS],
        "GET api/agent/flows": [FLOWS],
      },
    });
    await openInTree(page, "Registro");
    const rows = page.locator(".db-table tbody tr");
    const accepted = rows.filter({ hasText: "Propuesta aceptada: Un libro de ejemplo" });
    await expect(accepted).toHaveCount(1);
    await expect(accepted).toContainText(/\d{1,2}:\d{2}/);
    await expect(rows.filter({ hasText: "Deshecha" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Falló" }).first()).toBeVisible();
    // With the keyboard: the name is a button.
    await accepted.getByRole("button").focus();
    await press(page, "Enter");
    await expect(page.locator(".mp-run-chip")).toBeVisible();
    await openInTree(page, "Registro");
    await rows.filter({ hasText: "Propuesta: Un libro de ejemplo" }).getByRole("button").click();
    await expect(nameBox(page)).toHaveValue(NAME);
    await expect(head(page).getByRole("tab", { name: "Ejecuciones" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  for (const language of ["es", "en"] as const)
    test(`problem 339 · a call that failed is in «Llamadas a modelos» as failed, and an empty table says why (${language})`, async ({
      page,
    }) => {
      const es = language === "es";
      const calls = es ? "Llamadas a modelos" : "Model calls";
      await openApp(page, "/?still", { pages: [TEMPLATE("uso-ia")], language });
      await openInTree(page, calls);
      const table = page.locator(".db");
      await expect(table.locator("tbody tr").first()).toContainText(es ? "Hecha" : "Done");
      if (es) {
        await addFilter(page, table, "Estado", "Falló");
        await expect(table.locator("tbody tr")).toHaveCount(1);
        await expect(table.locator("tbody tr")).toContainText("Falló");
        await addFilter(page, table, "Uso", "Lector");
        await expect(table.locator(".db-hint")).toHaveText("Nada con estos filtros");
      }
      await openApp(page, "/?still", { pages: [TEMPLATE("uso-ia")], boniNone: true, language });
      await openInTree(page, calls);
      await expect(table.locator(".db-hint")).toHaveText(
        es ? "Ningún modelo llamado aún" : "No model called yet",
      );
    });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("problem 451 496 · a run is opened with a tap, and a long name of the list stays in the screen", async ({
    page,
  }) => {
    const long = `Una automatización con un nombre ${"muy ".repeat(30)}largo`;
    await open(page, [{ ...VIEWED, name: long }], {
      pages: [TEMPLATE("registro")],
      agent: {
        ...BEFORE(),
        "GET api/agent/runs/:id": [RUN_MAIL],
        "GET api/agent/map": [MAP],
      },
    });
    await page.locator(".m-tabs").getByRole("button", { name: "Páginas" }).tap();
    await page
      .getByRole("main")
      .getByRole("button", { name: /Registro/ })
      .tap();
    const run = page.getByRole("button", { name: /Propuesta aceptada: Un libro de ejemplo/ });
    await run.scrollIntoViewIfNeeded();
    await run.tap();
    await expect(page.locator(".mp-run-chip")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
});
