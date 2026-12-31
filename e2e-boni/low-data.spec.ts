import { expect, type Locator, type Page, test } from "@playwright/test";
import { budgetNotice, LEER_CORREO } from "./automation-data.ts";
import { fault, inFull, type Options, openApp, openInTree, setLayout } from "./fixtures.ts";

/**
 * «Mis datos», its diagram, the sidebar's collections and a row's page (task 223; the numbers are the test campaign's
 * problems). The diagram's layout itself is held by `core/diagram.test.ts`.
 */
const text = (id: string, name: string, type = "text") => ({ id, name, type });
const rel = (id: string, name: string, target: string, many = false) => ({
  id,
  name,
  type: "relation",
  relation: { target, many },
});
const col = (id: string, name: string, fields: unknown[]) => ({
  type: {
    id,
    name,
    icon: "",
    titleField: "f_t",
    fields: [text("f_t", "Título"), ...fields],
    count: 1,
    level: "visible",
    rules: [],
    rowUi: { open: false, hidden: [], related: false, folded: [], widths: {}, views: [] },
  },
  rows: [{ id: `${id}_1`, values: { f_t: `${name}: uno` } }],
});
/** Tasks of a project and of a person, the project of a person too: the arrow that went behind a card. */
const RELATED: Options = {
  collections: [
    col("t_personas", "Personas", [text("f_correo", "Correo", "email")]),
    col("t_proyectos", "Proyectos", [rel("f_resp", "Responsable", "t_personas")]),
    col("t_tareas", "Tareas", [
      text("f_est", "Estimación", "duration"),
      rel("f_proy", "Proyecto", "t_proyectos"),
      rel("f_quien", "Asignada a", "t_personas", true),
    ]),
    col("t_lecturas", "Lecturas", [text("f_ses", "Sesiones", "dates")]),
    col("t_viajes", "Viajes", [rel("f_con", "Con", "t_personas", true)]),
    col("t_facturas", "Facturas", [rel("f_p", "Proyecto", "t_proyectos")]),
  ],
};

const toast = (page: Page) => page.locator(".toast");
const undo = (page: Page) => toast(page).getByRole("button", { name: /^(Deshacer|Undo)$/ });
const sidebar = (page: Page) => page.locator(".sidebar");
const mine = (page: Page) => page.locator(".my-data");
const line = (page: Page, name: string) =>
  mine(page).locator("tbody tr").filter({ hasText: name }).first();
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};

async function openMine(page: Page, opts: Options = {}, name = "Mis datos") {
  await openApp(page, "/?still", opts);
  await sidebar(page).getByRole("button", { name }).click();
  await expect(mine(page).locator("tbody tr").first()).toBeVisible();
}
/** A collection made from the sidebar's menu inside another. */
async function newInside(page: Page, of: string, name: string) {
  const tree = sidebar(page).getByRole("list", { name: "Páginas" });
  await tree.getByRole("button", { name: of, exact: true }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Nueva colección dentro" }).click();
  await page.getByRole("textbox", { name: "Nombre de la colección" }).fill(name);
  await page.keyboard.press("Enter");
  await expect(tree.getByRole("button", { name, exact: true })).toBeVisible();
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("problems 347, 400 and 402 · the diagram opens to be read, every relation with its name in sight, a dot that can be pressed, and the view is there on coming back", async ({
    page,
  }) => {
    await openMine(page, RELATED);
    await setLayout(page, page.locator(".db"), "Diagrama");
    const canvas = page.locator(".data-diagram");
    const cards = canvas.locator(".dg-card-node");
    const card = (name: string) =>
      cards.filter({ has: page.locator(".dg-name", { hasText: new RegExp(`^${name}$`) }) });
    await expect(card("Tareas")).toBeVisible();
    // Its letters as they are written, not a card shrunk to fit them all.
    const fname = card("Tareas").locator(".dg-fname").first();
    expect((await box(fname)).height).toBeGreaterThanOrEqual(13);
    // Every relation says its name, and no card covers it.
    const labels = canvas.locator(".dg-edge-label");
    await expect(labels).toHaveCount(await canvas.locator(".dg-field.rel").count());
    const over = await labels.evaluateAll((all) => {
      const at = all.map((x) => x.getBoundingClientRect());
      const cards = [...document.querySelectorAll(".dg-card")].map((x) =>
        x.getBoundingClientRect(),
      );
      return at.filter((l) =>
        cards.some(
          (c) => l.left < c.right && l.right > c.left && l.top < c.bottom && l.bottom > c.top,
        ),
      ).length;
    });
    expect(over).toBe(0);
    await expect(card("Tareas").locator(".dg-field").nth(1)).toHaveText(/Estimación\s*Duración/);
    await expect(card("Lecturas").locator(".dg-field").nth(1)).toHaveText(/Sesiones\s*Fechas/);
    // The dot takes the pointer 12 px round its middle.
    const dot = await box(card("Tareas").locator(".react-flow__handle.source"));
    expect(Math.min(dot.width, dot.height)).toBeGreaterThanOrEqual(24);
    // Left closer and elsewhere, it is so on coming back from another place.
    const view = canvas.locator(".react-flow__viewport");
    const first = await view.getAttribute("style");
    await canvas.getByRole("button", { name: /Acercar|Zoom In/i }).click();
    await expect(view).not.toHaveAttribute("style", first ?? "");
    await settled(view);
    const left = await view.getAttribute("style");
    await openInTree(page, "Libros");
    await expect(page.locator(".topbar h1")).toHaveText("Libros");
    await sidebar(page).getByRole("button", { name: "Mis datos" }).click();
    await expect(view).toHaveAttribute("style", left ?? "");
  });

  test("problem 401 · in the diagram one button arranges its cards, with its own name; the order of rows is the table's", async ({
    page,
  }) => {
    await openMine(page);
    const head = page.locator(".db-head");
    const db = page.locator(".db");
    // A table with an order: its chip stays with the table.
    await head.getByRole("button", { name: "Ordenar" }).click();
    await page
      .getByRole("dialog", { name: "Ordenar" })
      .getByRole("menuitem", { name: "Nombre" })
      .click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".db-bar-sorts .db-chip")).toHaveCount(1);
    await setLayout(page, db, "Diagrama");
    await expect(page.locator(".data-diagram")).toBeVisible();
    await expect(page.getByRole("button", { name: "Ordenar" })).toHaveCount(0);
    await expect(page.locator(".db-bar-sorts .db-chip")).toHaveCount(0);
    await expect(
      page.locator(".data-tools").getByRole("button", { name: "Recolocar" }),
    ).toHaveCount(1);
    await head.getByRole("button", { name: "Ajustes de la vista" }).click();
    const options = page.getByRole("dialog", { name: "Ajustes de la vista" });
    await expect(options.getByRole("menuitem", { name: /^Filtrar/ })).toBeVisible();
    await expect(options.getByRole("menuitem", { name: /^Ordenar/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await setLayout(page, db, "Tabla");
    await expect(page.locator(".db-bar-sorts .db-chip")).toHaveCount(1);
  });

  test("problem 346 · a collection moved with «Padre» says where it is, and «Deshacer» or Ctrl+Z puts it back", async ({
    page,
  }) => {
    await openMine(page);
    const mother = line(page, "Libros").getByRole("button", { name: /^Padre/ });
    const move = async (to: RegExp) => {
      // By its pencil: over the middle of the cell is the name, which opens it (task 344).
      const pencil = mother.locator("> svg");
      await ((await pencil.count()) ? pencil : mother).click();
      await page
        .locator(".pop-box")
        .getByRole("menuitem")
        .or(page.locator(".pop-box").getByRole("menuitemradio"))
        .filter({ hasText: to })
        .click();
    };
    await move(/Documentos/);
    await expect(toast(page)).toContainText("Libros está ahora dentro de Documentos");
    await expect(mother).toHaveAccessibleName("Padre: Documentos");
    await undo(page).click();
    await expect(mother).toHaveAccessibleName(/vac/i);
    await move(/Documentos/);
    await expect(mother).toHaveAccessibleName("Padre: Documentos");
    await move(/Ninguno/);
    await expect(toast(page)).toContainText("Libros ya no está dentro de Documentos");
    await page.keyboard.press("Control+z");
    await expect(mother).toHaveAccessibleName("Padre: Documentos");
    // Refused, it goes back and says so, with no notice of a move.
    await fault(page, { on: "PUT api/data/rows/sys_data_t_libro", status: 400, error: "bad-body" });
    await move(/Ninguno/);
    await expect(toast(page)).toContainText("No se pudo");
    await expect(mother).toHaveAccessibleName("Padre: Documentos");
    // One that does not fit says which column, and what to do (D-12).
    await fault(page, {
      on: "PUT api/data/rows/sys_data_t_libro",
      status: 409,
      error: "columns-differ",
      with: { why: "taken", column: "Estado", at: "Libros", other: "Estado", into: "Documentos" },
    });
    await move(/Ninguno/);
    await expect(toast(page)).toContainText("allí ya hay otra columna «Estado»");
  });

  test("problem 396 · D-145 · a collection that counts none but has another inside is not deleted: its bin and the sidebar's menu are off and say why, and the key's notice names it", async ({
    page,
  }) => {
    await openMine(page);
    await newInside(page, "Libros", "Fuera");
    await newInside(page, "Fuera", "Dentro");
    await sidebar(page).getByRole("button", { name: "Mis datos" }).click();
    await expect(line(page, "Fuera").locator("td.num")).toHaveText("0");
    await expect(
      line(page, "Fuera").getByRole("button", { name: "Borrar: Fuera · 1 colección dentro" }),
    ).toBeDisabled();
    await expect(
      line(page, "Dentro").getByRole("button", { name: "Borrar: Dentro" }),
    ).toBeEnabled();
    // Chosen and deleted with the key, the server refuses it and it is named.
    await line(page, "Fuera").locator("td.sel-col input").check({ force: true });
    await page.keyboard.press("Delete");
    await expect(toast(page)).toHaveText(/Tiene dentro «Dentro»: mueve o borra antes/);
    await expect(line(page, "Fuera")).toBeVisible();
    // The sidebar's menu says the same.
    await sidebar(page).getByRole("button", { name: "Más opciones: Fuera" }).click();
    await expect(
      page.getByRole("menuitem", { name: "Borrar colección 1 colección dentro" }),
    ).toBeDisabled();
  });

  test("problem 397 · Boni's own rows have no box: choosing them all, the margin and the right button leave them out", async ({
    page,
  }) => {
    await openMine(page);
    const own = line(page, "De Boni");
    await expect(own).toBeVisible();
    await expect(own.locator("td.sel-col input")).toHaveCount(0);
    await expect(line(page, "Libros").locator("td.sel-col input")).toHaveCount(1);
    await own.locator("td.sel-col").click();
    await expect(mine(page).locator("tr.selected")).toHaveCount(0);
    await page.getByRole("checkbox", { name: "Seleccionar todas" }).first().check();
    await expect(page.getByRole("checkbox", { name: "Seleccionar todas" }).first()).toBeChecked();
    await expect(line(page, "Libros")).toHaveClass(/selected/);
    await expect(own).not.toHaveClass(/selected/);
    await page.keyboard.press("Escape");
    await own.click({ button: "right" });
    const menu = page.getByRole("dialog", { name: "Opciones de la fila" });
    await expect(menu.getByRole("menuitem", { name: "Abrir" })).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: /Borrar/ })).toHaveCount(0);
  });

  test("problem 398 · a collection's menu in the sidebar has an icon in each row, and «Borrar» as in «Mis datos»", async ({
    page,
  }) => {
    await openMine(page);
    await sidebar(page).getByRole("button", { name: "Más opciones: Libros" }).click();
    const rows = page.getByRole("dialog", { name: "Más opciones: Libros" }).getByRole("menuitem");
    await expect(rows.last()).toHaveText(/^Borrar colección/);
    await expect(rows.locator(".menu-icon svg")).toHaveCount(await rows.count());
  });

  test("problem 486 · «Nivel» is a pill in every row, who reads it is said by name, and a column's name is read whole", async ({
    page,
  }) => {
    await openMine(page, {
      usage: {
        days: 30,
        types: {
          t_libro: {
            writes: [{ id: "user", name: "Tú", kind: "user", n: 2 }],
            reads: [{ id: "resumen", name: "Resumen diario", kind: "flow", n: 3, on: true }],
          },
        },
      },
    } as Options);
    // Boni's records, private and only read: the same drawing.
    const boni = mine(page).locator("tbody tr").filter({ hasText: "De Boni" });
    const withLevel = boni.filter({ hasText: "Privada" });
    await expect(withLevel.first()).toBeVisible();
    await expect(withLevel.locator(".db-pill", { hasText: "Privada" })).toHaveCount(
      await withLevel.count(),
    );
    await expect(line(page, "Libros")).toContainText("Resumen diario");
    const cut = await mine(page)
      .locator(".db-table thead .th-name")
      .evaluateAll((all) =>
        all.filter((x) => x.scrollWidth > x.clientWidth).map((x) => x.textContent),
      );
    expect(cut).toEqual([]);
  });

  test("problem 486 · an option only read is cut inside its cell when it does not fit, never by the cell's edge", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      automations: [
        LEER_CORREO,
        { ...budgetNotice("aviso-presupuesto"), published: { versions: 1 } },
      ],
    });
    await sidebar(page).getByRole("button", { name: "Automatizaciones" }).click();
    const pills = page.locator(".db-table td .db-ro .db-pill");
    await expect(pills.first()).toBeVisible();
    const over = await pills.evaluateAll((all) =>
      all
        .filter((x) => {
          const cell = (x.closest("td") as HTMLElement).getBoundingClientRect();
          return x.getBoundingClientRect().right > cell.right;
        })
        .map((x) => x.textContent),
    );
    expect(over).toEqual([]);
    // One is longer than its column: it is the case that is looked at.
    expect(await pills.evaluateAll((all) => all.some((x) => x.scrollWidth > x.clientWidth))).toBe(
      true,
    );
  });

  test("problem 532 · Esc over the «Papelera» closes only it: «Mis datos» stays", async ({
    page,
  }) => {
    await openMine(page);
    const bin = page.getByRole("dialog", { name: "Papelera" });
    const open = () => sidebar(page).getByRole("button", { name: "Papelera" }).click();
    await open();
    await expect(bin).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bin).toHaveCount(0);
    await expect(mine(page)).toBeVisible();
    await expect(page.locator(".topbar h1")).toHaveText("Mis datos");
    await expect(sidebar(page).getByRole("button", { name: "Papelera" })).toBeFocused();
  });

  test("problems 467 and 484 · a row's page: its title says what it is, and its lines start at one edge, name and value of one size", async ({
    page,
  }) => {
    await openApp(page, "/?still");
    await openInTree(page, "Libros");
    await page.getByRole("button", { name: "Título: Rayuela", exact: true }).click();
    await inFull(page);
    const doc = page.locator(".row-doc");
    const title = page.getByRole("textbox", { name: "Nombre de la página" });
    await expect(title).toHaveValue("Rayuela");
    const toggle = doc.locator(".row-props-toggle").first();
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
    await expect(doc.locator(".row-prop").first()).toBeVisible();
    const edges = await doc.evaluate((el) => {
      // Where the first letter of each is painted.
      const start = (node: Element) => {
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        const n = walk.nextNode();
        if (!n) throw new Error(`no text in ${node.className}`);
        r.selectNodeContents(n);
        return r.getBoundingClientRect().left;
      };
      const field = el.querySelector(".doc-title") as HTMLElement;
      return [
        field.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(field).paddingLeft),
        ...[...el.querySelectorAll(".row-props-toggle, .row-prop-name")].map(start),
        start(el.querySelector(".doc-blocks .blk-input") as Element),
      ];
    });
    for (const x of edges) expect(Math.abs(x - (edges[0] ?? 0))).toBeLessThanOrEqual(1);
    const kind = await box(doc.locator(".row-kind"));
    expect(Math.abs(kind.x + 2 - (edges[0] ?? 0))).toBeLessThanOrEqual(1);
    const sizes = await doc
      .locator(".row-prop-name, .row-prop-value .db-cell, .row-prop-value .db-pill")
      .evaluateAll((all) => [...new Set(all.map((x) => getComputedStyle(x).fontSize))]);
    expect(sizes).toEqual(["14px"]);
  });

  test("in English · a move with «Parent» and the diagram's buttons are said in English", async ({
    page,
  }) => {
    await openMine(page, { language: "en" }, "My data");
    const mother = line(page, "Libros").getByRole("button", { name: /^Parent/ });
    await mother.click();
    await page.getByRole("menuitemradio", { name: /Documentos/ }).click();
    await expect(toast(page)).toContainText("Libros is now inside Documentos");
    await undo(page).click();
    await setLayoutIn(page);
    await expect(page.locator(".data-tools").getByRole("button", { name: "Arrange" })).toHaveCount(
      1,
    );
    await expect(page.locator(".db-head").getByRole("button", { name: "Sort" })).toHaveCount(0);
  });

  test("in English, wide and narrow · a collection's panel says each automation's state and its runs, whole", async ({
    page,
  }) => {
    const flow = { kind: "flow", id: "a_1", name: "Weekly reading summary", n: 1234, on: true };
    await openMine(
      page,
      {
        language: "en",
        usage: {
          days: 30,
          types: { t_libro: { writes: [flow], reads: [{ ...flow, id: "a_2", n: 1, on: false }] } },
        },
      } as Options,
      "My data",
    );
    await setLayoutIn(page);
    await page.locator(".react-flow__node").filter({ hasText: "Libros" }).last().click();
    const how = page.locator(".data-panel .data-who-flow");
    for (const width of [1280, 900]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(how.first().locator("span")).toHaveText(["automation on", "1,234 runs"]);
      await expect(how.last().locator("span")).toHaveText(["automation off", "1 run"]);
      const cut = await page
        .locator(".data-who-list")
        .evaluateAll((all) => all.filter((x) => x.scrollWidth > x.clientWidth).length);
      expect(cut).toBe(0);
    }
  });

  test("when who reads and writes cannot be read, refused, without network or with no answer, the diagram and its panel open without it", async ({
    page,
  }) => {
    await openMine(page);
    await fault(page, { on: "GET api/data/usage", status: 500 });
    await setLayout(page, page.locator(".db"), "Diagrama");
    const card = page.locator(".react-flow__node").filter({ hasText: "Libros" }).last();
    await card.click();
    const panel = page.locator(".data-panel");
    await expect(panel.getByRole("button", { name: "Abrir" })).toBeVisible();
    await expect(page.locator(".dg-who")).toHaveCount(0);
    await page.keyboard.press("Escape");
    for (const broken of [{}, { cutAfter: 300 }]) {
      await fault(page, { on: "GET api/data/usage", ...broken });
      await setLayout(page, page.locator(".db"), "Tabla");
      await setLayout(page, page.locator(".db"), "Diagrama");
      await card.click();
      await expect(panel.getByRole("button", { name: "Abrir" })).toBeVisible();
      await page.keyboard.press("Escape");
    }
  });
});

test("on a phone, in English · a page with a collection's diagram says in its panel each automation's state and its runs, whole", async ({
  page,
}) => {
  const block = { id: "b1", type: "database", source: "t_libro", view: { layout: "diagram" } };
  await page.setViewportSize({ width: 390, height: 844 });
  await openApp(page, "/?still", {
    language: "en",
    pages: [{ id: "lecturas", title: "Lecturas", spec: { version: 1, blocks: [block] } }],
    usage: {
      days: 30,
      types: {
        t_libro: {
          writes: [
            {
              id: "a_1",
              kind: "flow",
              name: "Weekly reading summary",
              n: 1234,
              on: false,
              gone: true,
            },
          ],
          reads: [],
        },
      },
    },
  } as Options);
  await page.locator(".m-tabs").getByRole("button", { name: "Pages" }).click();
  await page.locator("main").getByRole("button", { name: "Lecturas" }).click();
  await page.locator(".react-flow__node").filter({ hasText: "Libros" }).last().click();
  const lines = page.locator(".data-panel .data-who-flow span");
  await expect(lines).toHaveText(["automation deleted", "1,234 runs"]);
  await lines.last().scrollIntoViewIfNeeded();
  for (const l of await lines.all()) await expect(l).toBeInViewport({ ratio: 1 });
});

/** The canvas still: its zoom button moves it over a moment. */
async function settled(l: Locator) {
  let was = "";
  await expect
    .poll(async () => {
      const now = (await l.getAttribute("style")) ?? "";
      const same = now === was;
      was = now;
      return same;
    })
    .toBe(true);
}

/** The diagram's layout, with the app in English. */
async function setLayoutIn(page: Page) {
  await page.locator(".db-head").getByRole("button", { name: "View settings" }).click();
  const box = page.getByRole("dialog", { name: "View settings" });
  await box.getByRole("menuitem", { name: /^Layout/ }).click();
  await box.getByRole("radio", { name: "Diagram" }).click();
  await page.keyboard.press("Escape");
}
