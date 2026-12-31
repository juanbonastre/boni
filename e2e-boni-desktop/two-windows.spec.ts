import { expect, type Page, test } from "@playwright/test";
import {
  Agent,
  coreTools,
  ensureSystemTypes,
  fakePlanner,
  leaf,
  rec,
} from "../packages/agent/src/index.ts";
import { FORMAT } from "../packages/automations/src/format.ts";
import { label } from "../packages/entities/src/index.ts";
import type { UserStore } from "../packages/store/src/index.ts";
import {
  cell,
  goTo,
  lines,
  lookAt,
  notice,
  reload,
  row,
  toast,
  tree,
  type World,
  world,
  writeAfter,
  writeCell,
} from "./windows-kit.ts";

/**
 * Two windows of Boni open on the same thing, over the real server (D-150, task 398): both change it, at once or one
 * behind the other, and nothing of either is lost nor written over in silence. The stand-in server of `e2e-boni` has
 * each case's words and corners; here the server, its answers and the news it sends to the other window are the real ones.
 */
let w: World;

test.beforeAll(async () => {
  const book = (title: string, pages: number) =>
    `---\npaginas: ${pages}\nlugar: Casa\n---\n# ${title}\n`;
  w = await world(
    [
      {
        key: "libro",
        name: "Libros",
        folder: "libros/",
        fields: {
          paginas: "number",
          estado: { type: "select", options: ["Pendiente", "Leído"] },
          lugar: "text",
        },
      },
      { key: "apunte", name: "Apuntes", folder: "apuntes/", fields: { lugar: "text" } },
    ],
    {
      "libros/a.md": book("Rayuela", 600),
      "libros/b.md": book("Ficciones", 200),
      "libros/c.md": book("Bestiario", 150),
      "libros/d.md": book("Platero", 90),
      "apuntes/a.md": "# Reunión\n\nPrimera línea.\n\nSegunda línea.\n",
    },
    proposed,
  );
});
test.afterAll(() => w?.close());
test.afterEach(async () => {
  await w.ctx.setOffline(false);
  const info = test.info();
  if (info.status !== info.expectedStatus)
    for (const [i, p] of [w.one, w.two].entries())
      await p.screenshot({ path: info.outputPath(`window-${i + 1}.png`) }).catch(() => undefined);
});

/** A new book that a mail proposes, waiting in the Bandeja as a read in the background leaves it. */
function proposed(store: UserStore) {
  ensureSystemTypes(store);
  const agent = new Agent({
    store,
    registry: coreTools().freeze(),
    planner: fakePlanner([]),
    reader: fakePlanner([]),
  });
  const l = label("external", "personal", [{ kind: "mail", id: "ejemplo@example.edu" }], true);
  agent.propose({
    tool: "entities.create",
    args: { type: leaf("libro", l), values: rec({ title: leaf("Niebla", l) }, l) },
    origin: "background",
  });
}

const both = (f: (p: Page) => Promise<unknown>) => Promise.all([f(w.one), f(w.two)]);
/** Gone to one and then the other, both show the same: what the server has. */
const seenInBoth = (f: (p: Page) => Promise<unknown>) =>
  both(async (p) => {
    await lookAt(p);
    await f(p);
  });
const linesInBoth = (all: string[]) => seenInBoth((p) => expect(lines(p)).toHaveText(all));
/** A page of his with those lines, open in the two windows. */
async function pageInBoth(title: string, ...texts: string[]) {
  const { page } = await w.api("POST", "pages", { title });
  await w.api("PUT", `pages/${page.id}`, {
    spec: { version: 1, blocks: texts.map((text, i) => ({ id: `b_${i}`, type: "text", text })) },
  });
  await both(async (p) => {
    await lookAt(p);
    await goTo(p, title);
    await expect(lines(p)).toHaveText(texts);
  });
  return page.id as string;
}
const textsOf = async (id: string): Promise<string[]> =>
  (await w.api("GET", `pages/${id}`)).page.spec.blocks
    .map((b: { text?: string }) => b.text ?? "")
    .filter(Boolean);
const valuesOf = async (note: string) =>
  (await w.api("GET", `data/rows/${w.ids.get(note)}`)).row.values as Record<string, unknown>;
const booksInBoth = () =>
  both(async (p) => {
    await lookAt(p);
    await goTo(p, "Libros");
    await expect(row(p, "Rayuela")).toBeVisible();
  });
const typeOf = async (id: string) =>
  (await w.api("GET", "data/types")).types.find((t: { id: string }) => t.id === id);
const columnMenu = async (p: Page, name: string) => {
  await p.locator(".db-table thead").getByRole("button", { name, exact: true }).click();
  return p.getByRole("dialog", { name: `Columna «${name}»` });
};

test("D-150 · a page written in both at once has what each wrote, in both", async () => {
  const id = await pageInBoth("Compra", "Uno.", "Dos.", "Tres.");
  await Promise.all([
    writeAfter(w.one, "Uno.", " De la primera."),
    writeAfter(w.two, "Tres.", " De la segunda."),
  ]);
  const all = ["Uno. De la primera.", "Dos.", "Tres. De la segunda."];
  await expect.poll(() => textsOf(id)).toEqual(all);
  await linesInBoth(all);
});

test("D-150 · the same line of a page written in both at once: neither text is lost", async () => {
  const id = await pageInBoth("Receta", "Harina.", "Huevos.");
  await Promise.all([
    writeAfter(w.one, "Harina.", " Medio kilo."),
    writeAfter(w.two, "Harina.", " De trigo."),
  ]);
  const said = async () => (await textsOf(id)).join("\n");
  await expect.poll(said).toContain("Medio kilo.");
  await expect.poll(said).toContain("De trigo.");
  // Each window joins what the other sent: they end the same, and the same as the server.
  await expect(async () => {
    await linesInBoth(await textsOf(id));
  }).toPass();
});

test("D-150 · a page written in both with no network has both texts once it is back", async () => {
  const id = await pageInBoth("Maleta", "Ropa.", "Libros.");
  await w.ctx.setOffline(true);
  await writeAfter(w.one, "Ropa.", " De abrigo.");
  await writeAfter(w.two, "Libros.", " Dos.");
  await both((p) => expect(p.locator("body")).toContainText("Sin conexión"));
  await w.ctx.setOffline(false);
  const all = ["Ropa. De abrigo.", "Libros. Dos."];
  await expect.poll(() => textsOf(id), { timeout: 30_000 }).toEqual(all);
  await linesInBoth(all);
});

test("D-150 · a note written in both at once has both texts, once each", async () => {
  await both(async (p) => {
    await goTo(p, "Apuntes");
    await row(p, "Reunión").locator(".db-title-open").click();
    await expect(p.locator(".row-doc .blk-input").first()).toHaveText("Primera línea.");
  });
  const write = async (p: Page, text: string, more: string) => {
    await p.locator(".row-doc .blk-input").filter({ hasText: text }).first().click();
    await p.keyboard.press("End");
    await p.keyboard.type(more);
  };
  await Promise.all([
    write(w.one, "Primera", " Desde una."),
    write(w.two, "Segunda", " Desde otra."),
  ]);
  const all = ["Primera línea. Desde una.", "Segunda línea. Desde otra."];
  const id = w.ids.get("apuntes/a.md");
  await expect
    .poll(async () => JSON.stringify(await w.api("GET", `data/rows/${id}`)))
    .toContain(all.join("\\n\\n"));
  await seenInBoth((p) => expect(p.locator(".row-doc .blk-input")).toHaveText(all));
});

test("D-150 · two cells of a row, one from each at once, are both saved and seen in both", async () => {
  await booksInBoth();
  await Promise.all([
    writeCell(w.one, cell(row(w.one, "Rayuela"), "paginas"), "612"),
    writeCell(w.two, cell(row(w.two, "Rayuela"), "lugar"), "Salón"),
  ]);
  const saved = async () => {
    const { f_paginas, f_lugar } = await valuesOf("libros/a.md");
    return [f_paginas, f_lugar];
  };
  await expect.poll(saved).toEqual([612, "Salón"]);
  await seenInBoth(async (p) => {
    await expect(cell(row(p, "Rayuela"), "paginas")).toHaveText("612");
    await expect(cell(row(p, "Rayuela"), "lugar")).toHaveText("Salón");
  });
});

test("D-150 · the same cell: the second window is told what the first wrote before its own goes over it", async () => {
  await booksInBoth();
  const mine = cell(row(w.two, "Ficciones"), "paginas");
  await mine.click();
  await w.two.locator("input.db-input").fill("222");
  await writeCell(w.one, cell(row(w.one, "Ficciones"), "paginas"), "211");
  await expect.poll(async () => (await valuesOf("libros/b.md")).f_paginas).toBe(211);
  await w.two.locator("input.db-input").press("Enter");
  const told = notice(w.two, "paginas: 222");
  await expect(told).toContainText("Cambiado en otro sitio");
  expect((await valuesOf("libros/b.md")).f_paginas).toBe(211);
  await told.getByRole("button", { name: "Sobrescribir" }).click();
  await expect.poll(async () => (await valuesOf("libros/b.md")).f_paginas).toBe(222);
  await seenInBoth((p) => expect(cell(row(p, "Ficciones"), "paginas")).toHaveText("222"));
  await expect(told).toHaveCount(0);
});

test("D-150 · Ctrl+Z in one does not take back what the other wrote after", async () => {
  await booksInBoth();
  await writeCell(w.one, cell(row(w.one, "Bestiario"), "lugar"), "Estante");
  await expect.poll(async () => (await valuesOf("libros/c.md")).f_lugar).toBe("Estante");
  await lookAt(w.two);
  await expect(cell(row(w.two, "Bestiario"), "lugar")).toHaveText("Estante");
  await writeCell(w.two, cell(row(w.two, "Bestiario"), "lugar"), "Mesilla");
  await expect.poll(async () => (await valuesOf("libros/c.md")).f_lugar).toBe("Mesilla");
  await w.one.keyboard.press("Control+z");
  await expect(notice(w.one, "Cambiado en otro sitio")).toBeVisible();
  expect((await valuesOf("libros/c.md")).f_lugar).toBe("Mesilla");
});

test("D-150 · a view added from each at once: the two are there, in both, and on a phone that had no network", async () => {
  await both((p) => goTo(p, "Apuntes"));
  const add = async (p: Page, tile: string) => {
    await p.locator(".db-head").getByRole("button", { name: "Añadir vista" }).click();
    await p.locator(".db-layout-tile", { hasText: tile }).click();
  };
  await Promise.all([add(w.one, "Lista"), add(w.two, "Tablero")]);
  const saved = async () =>
    (await typeOf("t_apunte")).rowUi.views.map((v: { name: string }) => v.name).sort();
  await expect.poll(saved).toEqual(expect.arrayContaining(["Lista", "Tablero"]));
  await both(async (p) => {
    await lookAt(p);
    const tabs = p.locator(".db-head").getByRole("tab");
    await expect(tabs.filter({ hasText: "Lista" })).toHaveCount(1);
    await expect(tabs.filter({ hasText: "Tablero" })).toHaveCount(1);
  });
  // At a phone's size: what another window adds is not there with no network, and it is once it is back.
  const size = w.two.viewportSize();
  await w.two.setViewportSize({ width: 390, height: 844 });
  await reload(w.two);
  const third = w.two.getByRole("tab", { name: "Desde otro sitio" });
  await expect(w.two.getByRole("tab", { name: "Lista" })).toBeVisible();
  await w.ctx.setOffline(true);
  const { views } = (await typeOf("t_apunte")).rowUi;
  await w.api("PUT", "data/types/t_apunte/row-ui", {
    views: [...views, { id: "v_otra", name: "Desde otro sitio", layout: "list" }],
    was: views,
  });
  await lookAt(w.two);
  await expect(w.two.locator("body")).toContainText("Sin conexión");
  await expect(third).toHaveCount(0);
  await w.ctx.setOffline(false);
  await lookAt(w.two);
  await expect(third).toBeVisible();
  await w.two.setViewportSize(size ?? { width: 1440, height: 900 });
  await reload(w.two);
});

test("D-150 · a column deleted in one while it is written in the other: said, and «Restaurar» saves it", async () => {
  await booksInBoth();
  await w.api("POST", "data/types/t_libro/fields", { name: "Prestado a", type: "text" });
  await both(lookAt);
  const mine = cell(row(w.two, "Platero"), "Prestado a");
  await mine.click();
  await w.two.locator("input.db-input").fill("Ejemplo");
  const menu = await columnMenu(w.one, "Prestado a");
  await menu.getByRole("menuitem", { name: /^(Eliminar|Borrar)/ }).click();
  await expect(w.one.locator(".db-table thead")).not.toContainText("Prestado a");
  await w.two.locator("input.db-input").press("Enter");
  await notice(w.two, "Columna borrada").getByRole("button", { name: "Restaurar" }).click();
  await expect(cell(row(w.two, "Platero"), "Prestado a")).toHaveText("Ejemplo");
  await seenInBoth((p) => expect(cell(row(p, "Platero"), "Prestado a")).toHaveText("Ejemplo"));
});

test("D-150 · a page put in the trash in one while the other writes in it comes back with all of it", async () => {
  const id = await pageInBoth("Viaje", "Billetes.");
  await tree(w.one).getByRole("button", { name: "Viaje", exact: true }).click({ button: "right" });
  await w.one.getByRole("menuitem", { name: "Borrar página" }).click();
  await expect(toast(w.one)).toContainText("Viaje");
  await writeAfter(w.two, "Billetes.", " Comprados.");
  await notice(w.two, "Página en la papelera").getByRole("button", { name: "Restaurar" }).click();
  await expect.poll(() => textsOf(id)).toEqual(["Billetes. Comprados."]);
  await lookAt(w.one);
  await expect(tree(w.one).getByRole("button", { name: "Viaje", exact: true })).toBeVisible();
});

test("D-150 · an automation changed in both: the second one is not saved over the first, and he decides", async () => {
  const steps = [
    { id: "s_inicio", name: "Inicio", type: "manual", params: { fields: [], startFrom: [] } },
  ];
  const { id } = await w.api("POST", "agent/automations", {
    automation: {
      ...{ format: FORMAT, id: "", version: 0, name: "Repaso", steps, arrows: [], settings: {} },
    },
  });
  await both(async (p) => {
    await p
      .locator(".sidebar")
      .getByRole("button", { name: "Automatizaciones", exact: true })
      .click();
    await p.locator(".db-table tbody tr").getByText("Repaso", { exact: true }).click();
    await expect(p.locator(".auto-card")).toHaveCount(1);
  });
  const name = (p: Page) => p.locator(".auto-head").getByRole("textbox").first();
  const named = async () => (await w.api("GET", `agent/automations/${id}`)).automation.name;
  await name(w.one).fill("Repaso de la primera");
  await expect.poll(named).toBe("Repaso de la primera");
  await name(w.two).fill("Repaso de la segunda");
  await expect(w.two.locator(".auto-head")).toContainText("Cambiada en otro sitio");
  expect(await named()).toBe("Repaso de la primera");
  await expect(name(w.two)).toHaveValue("Repaso de la segunda");
  await w.two.locator(".auto-head").getByRole("button", { name: "Sobrescribir" }).click();
  await expect.poll(named).toBe("Repaso de la segunda");
});

test("D-150 · one page put inside the other from each at once: no page is lost from the list", async () => {
  const a = await w.api("POST", "pages", { title: "Casa" });
  const b = await w.api("POST", "pages", { title: "Obra" });
  await both(lookAt);
  await both((p) =>
    expect(tree(p).getByRole("button", { name: "Obra", exact: true })).toBeVisible(),
  );
  const move = async (p: Page, what: string, into: string) => {
    await tree(p).getByRole("button", { name: what, exact: true }).click({ button: "right" });
    await p.getByRole("menuitem", { name: "Mover a…" }).click();
    const box = p.locator('[role="dialog"][aria-modal="true"]');
    await box
      .getByRole("option", { name: into })
      .or(box.getByRole("button", { name: into, exact: true }))
      .first()
      .click();
  };
  await Promise.all([move(w.one, "Casa", "Obra"), move(w.two, "Obra", "Casa")]);
  const parents = async () => {
    const { pages } = await w.api("GET", "pages");
    return [a, b].map((x) => pages.find((p: { id: string }) => p.id === x.page.id)?.parent ?? null);
  };
  await expect.poll(async () => (await parents()).filter(Boolean)).toHaveLength(1);
  const top = (await parents())[0] ? "Obra" : "Casa";
  await both(async (p) => {
    await reload(p);
    const inside = tree(p).getByRole("button", { name: `Mostrar subpáginas: ${top}` });
    await expect(tree(p).getByRole("button", { name: top, exact: true })).toBeVisible();
    // The window that moved it has it open already.
    await inside.or(tree(p).getByRole("button", { name: `Ocultar subpáginas: ${top}` })).waitFor();
    if (await inside.count()) await inside.click();
    await expect(tree(p).getByRole("button", { name: /^(Casa|Obra)$/ })).toHaveCount(2);
  });
});

test("D-150 · a card of the Bandeja accepted from both at once makes one row", async () => {
  await both(async (p) => {
    await p.keyboard.press("Escape");
    if (!(await p.locator(".inbox-panel").isVisible()))
      await p
        .locator(".topbar")
        .getByRole("button", { name: /^Bandeja/ })
        .click();
    await lookAt(p);
    await expect(p.locator(".inbox-panel")).toContainText("Niebla");
  });
  await both((p) =>
    p
      .locator(".inbox-panel")
      .getByRole("button", { name: /^Aceptar/ })
      .first()
      .click(),
  );
  // Whoever came second is told that it was decided.
  await both((p) => expect(p.locator(".inbox-panel")).toContainText(/Decidida|Sin propuestas/));
  const { rows } = await w.api("GET", "data/types/t_libro/rows");
  expect(
    rows.filter((r: { values: { f_title: string } }) => r.values.f_title === "Niebla"),
  ).toHaveLength(1);
});

test("D-150 · a row deleted in one while the other writes in it: said, and «Restaurar» saves it", async () => {
  await booksInBoth();
  await cell(row(w.two, "Platero"), "paginas").click();
  await w.two.locator("input.db-input").fill("99");
  await row(w.one, "Platero").hover();
  await row(w.one, "Platero").getByRole("button", { name: "Borrar: Platero" }).click();
  await expect(row(w.one, "Platero")).toHaveCount(0);
  await w.two.locator("input.db-input").press("Enter");
  await notice(w.two, "Fila borrada").getByRole("button", { name: "Restaurar" }).click();
  await expect.poll(async () => (await valuesOf("libros/d.md")).f_paginas).toBe(99);
  await seenInBoth((p) => expect(cell(row(p, "Platero"), "paginas")).toHaveText("99"));
});

test("D-150 · a value added to a list from each at once: the two are there, and an Undo leaves what the other added", async () => {
  await booksInBoth();
  const add = async (p: Page, title: string, value: string) => {
    await cell(row(p, title), "estado").click();
    await p.getByRole("textbox", { name: "Buscar o añadir" }).fill(value);
    await p.keyboard.press("Enter");
    await expect(cell(row(p, title), "estado")).toHaveText(value);
  };
  await Promise.all([add(w.one, "Rayuela", "Prestado"), add(w.two, "Ficciones", "A medias")]);
  await both(async (p) => {
    await lookAt(p);
    await expect(cell(row(p, "Rayuela"), "estado")).toHaveText("Prestado");
    await expect(cell(row(p, "Ficciones"), "estado")).toHaveText("A medias");
  });
  // One takes a value out and the other adds one: the first's Undo brings back its own, and no more.
  const menu = await columnMenu(w.one, "estado");
  await menu.getByRole("menuitem", { name: "Editar propiedad" }).click();
  await w.one.getByRole("menuitem", { name: /^Valores/ }).click();
  await w.one.getByRole("button", { name: /^Quitar.*Leído/ }).click();
  await expect(toast(w.one)).toContainText("Leído");
  await lookAt(w.two);
  await add(w.two, "Bestiario", "Regalado");
  await toast(w.one).getByRole("button", { name: "Deshacer" }).click();
  const values = async () =>
    (await typeOf("t_libro")).fields
      .find((f: { name: string }) => f.name === "estado")
      .options.map((o: { name: string }) => o.name);
  await expect.poll(values).toContain("Leído");
  expect(await values()).toEqual(expect.arrayContaining(["Prestado", "A medias", "Regalado"]));
  await seenInBoth((p) => expect(cell(row(p, "Bestiario"), "estado")).toHaveText("Regalado"));
});

test("D-177 · a form switched on in the computer is in the phone's «+» at once: filled there it is a row here, and its Undo takes it out", async () => {
  await booksInBoth();
  // An account that has no money: nothing in the «+» until something is put there.
  expect(
    (await w.api("GET", "v1/screens/home")).components.map((c: { type: string }) => c.type),
  ).not.toContain("button");
  await w.one.getByRole("button", { name: "Formulario rápido" }).click();
  await w.one.getByRole("menuitemcheckbox", { name: /^Mostrar en el/ }).click();
  await w.one.getByRole("textbox", { name: "Cómo se llama" }).fill("Apuntar libro");
  await w.one.getByRole("menuitemcheckbox", { name: /^lugar/ }).click();
  const quick = async () => (await typeOf("t_libro")).quick;
  await expect.poll(async () => (await quick()).asks).not.toContain("f_lugar");
  expect(await quick()).toMatchObject({ on: true, name: "Apuntar libro" });
  const size = w.two.viewportSize();
  await w.two.setViewportSize({ width: 412, height: 860 });
  await lookAt(w.two);
  await w.two
    .locator(".m-tabs")
    .getByRole("button", { name: /^Inicio/ })
    .click();
  await w.two.locator(".m-fab").click();
  await w.two.locator(".m-capture", { hasText: "Apuntar libro" }).click();
  const form = w.two.locator(".m-sheet");
  await expect(form.getByLabel("lugar")).toHaveCount(0);
  await form.locator(".field input").first().fill("Pedro Páramo");
  await form.getByLabel("paginas").fill("124");
  await form.getByRole("radio", { name: "Pendiente" }).click();
  await form.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(toast(w.two)).toContainText("Pedro Páramo");
  await lookAt(w.one);
  await expect(cell(row(w.one, "Pedro Páramo"), "paginas")).toHaveText("124");
  await expect(cell(row(w.one, "Pedro Páramo"), "estado")).toHaveText("Pendiente");
  await toast(w.two).getByRole("button", { name: "Deshacer" }).click();
  await lookAt(w.one);
  await expect(row(w.one, "Pedro Páramo")).toHaveCount(0);
  if (size) await w.two.setViewportSize(size);
});

test("D-178 · a chart of a collection made in the computer is on the phone's Inicio; a row written elsewhere moves both, and with its column gone both say so until it is back", async () => {
  await pageInBoth("Estantería", "Mis libros.");
  const count = async (): Promise<number> =>
    (await w.api("GET", "data/types")).types.find((t: { id: string }) => t.id === "t_libro").count;
  await w.one.locator(".doc-tail").click();
  await w.one.keyboard.type("/gráfica para", { delay: 20 });
  await expect(w.one.locator(".slash-menu")).toBeVisible();
  await w.one.keyboard.press("Enter");
  const panel = w.one.locator(".side-panel");
  await panel.getByLabel("Colección").selectOption({ label: "Libros" });
  await panel.getByLabel("Título").fill("Libros por estado");
  await panel.getByRole("radio", { name: "Barras horizontales" }).click();
  // It has no day: neither a period to choose nor one that leaves a row out.
  await expect(panel.getByText("Periodo", { exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "Crear gráfica" }).click();
  await expect(toast(w.one)).toContainText("Gráfica guardada");
  const card = (p: Page) => p.locator(".chart-card", { hasText: "Libros por estado" });
  const total = (n: number) => expect(card(w.one).locator(".card-total-value")).toHaveText(`${n}`);
  const before = await count();
  await total(before);

  const size = w.two.viewportSize();
  await w.two.setViewportSize({ width: 412, height: 860 });
  // A plain browser reads which charts there are as it opens; the apps hear of a new one.
  await reload(w.two);
  const inicio = w.two.locator(".m-tabs").getByRole("button", { name: /^Inicio/ });
  await inicio.click();
  const line = w.two.locator(".m-chart-row", { hasText: "Libros por estado" });
  await expect(line.locator(".m-chart-row-value")).toHaveText(`${before}`);

  const estado = (await typeOf("t_libro")).fields.find(
    (f: { name: string }) => f.name === "estado",
  );
  await w.api("POST", "data/types/t_libro/rows", {
    values: {
      [(await typeOf("t_libro")).titleField]: "Pedro Páramo",
      [estado.id]: estado.options[0].id,
    },
  });
  await lookAt(w.one);
  await total(before + 1);
  await lookAt(w.two);
  await expect(line.locator(".m-chart-row-value")).toHaveText(`${before + 1}`);
  // A bar opens the rows it counts, one of them the new one.
  await card(w.one).locator(".chart svg").getByText("Pendiente").click();
  await expect(panel.locator(".rows-panel-row", { hasText: "Pedro Páramo" })).toBeVisible();

  await w.api("DELETE", `data/types/t_libro/fields/${estado.id}`);
  await lookAt(w.one);
  await expect(card(w.one).locator(".card-empty")).toContainText("Falta una columna");
  await w.api("POST", `data/types/t_libro/fields/${estado.id}/restore`);
  await reload(w.one);
  await total(before + 1);
  if (size) await w.two.setViewportSize(size);
});
