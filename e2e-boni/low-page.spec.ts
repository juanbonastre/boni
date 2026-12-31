import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  elsewhere,
  entered,
  type FakePage,
  fault,
  grown,
  type Options,
  openApp,
  openInTree,
} from "./fixtures.ts";

/**
 * The page editor's small problems (task 223; the numbers are the test campaign's): the keys at a line's edges, a
 * closed toggle, the menus of the blocks, the icon picker, the hint of an empty line and what a page shows as it opens.
 */
type Blk = Record<string, unknown> & { id: string };
const TEXT = (id: string, text: string, more: object = {}): Blk => ({
  id,
  type: "text",
  text,
  ...more,
});
const PAGE = (blocks: Blk[], title = "Notas"): Options => ({
  pages: [{ id: "p1", title, spec: { version: 1, blocks } }] as FakePage[],
});
const TOGGLE: Blk[] = [
  TEXT("a", "Uno"),
  { id: "t", type: "toggle", text: "Lista", open: false },
  { id: "t1", type: "bullet", text: "Dentro", indent: 1 },
  { id: "t2", type: "bullet", text: "Más dentro", indent: 2 },
  TEXT("z", "Fuera"),
];
const blk = (page: Page, id: string) => page.locator(`.doc-blocks [data-block="${id}"]`);
const line = (page: Page, id: string) => blk(page, id).locator(".blk-input");
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const slash = (page: Page) => page.locator(".slash-menu");
const title = (page: Page) => page.locator(".doc-title");
const toast = (page: Page) => page.locator(".toast");
const handle = (page: Page, id: string) =>
  blk(page, id).getByRole("button", { name: /^Mover o modificar/ });
const row = (page: Page, name: string) =>
  page.locator(".pop-box").getByRole("menuitem", { name, exact: true });
const kind = (page: Page, name: string) =>
  page.locator(".pop-box").getByRole("menuitemradio", { name, exact: true });
const saved = async (page: Page): Promise<Blk[]> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks;
const ids = (page: Page) =>
  page
    .locator(".doc-blocks .blk")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.block));
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};
/** The hint that shows now, as it is painted in the line with the caret. */
const hints = (page: Page) =>
  lines(page).evaluateAll((els) =>
    els
      .map((e) => getComputedStyle(e, "::before").content)
      .filter((c) => c !== "none" && c !== "normal"),
  );

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 860 } });
  async function open(page: Page, blocks: Blk[], more: Options = {}) {
    await openApp(page, "/?still", { ...PAGE(blocks), ...more });
    await openInTree(page, "Notas");
    await expect(title(page)).toHaveValue("Notas");
  }

  test("problem 333 · a done task turned into a list and back comes back ticked, and is saved so", async ({
    page,
  }) => {
    await open(page, [{ id: "b", type: "todo", text: "Comprar pan", done: true }]);
    await blk(page, "b").hover();
    await handle(page, "b").click();
    await kind(page, "Lista").click();
    await expect(blk(page, "b")).toHaveClass(/blk-bullet/);
    await page.keyboard.type(" y leche");
    await expect
      .poll(async () => (await saved(page))[0])
      .toEqual({
        id: "b",
        type: "bullet",
        text: "Comprar pan y leche",
      });
    await handle(page, "b").click();
    await kind(page, "Tarea").click();
    await expect(blk(page, "b").getByRole("checkbox")).toBeChecked();
    await expect.poll(async () => (await saved(page))[0]?.done).toBe(true);
  });

  test("task 408 · a to-do done is crossed out: as the page opens, ticked here or elsewhere, and no more once unticked or undone", async ({
    page,
  }) => {
    const TODO = (id: string, text: string, done: boolean): Blk => ({
      id,
      type: "todo",
      text,
      done,
    });
    await open(page, [TODO("a", "Pan", true), TODO("b", "Leche", false), TEXT("z", "Fuera")]);
    const crossed = async (want: string[]) => {
      for (const id of ["a", "b"])
        await expect(line(page, id), id).toHaveCSS(
          "text-decoration-line",
          want.includes(id) ? "line-through" : "none",
        );
    };
    const check = (id: string) => blk(page, id).getByRole("checkbox");
    await crossed(["a"]);
    await check("b").click();
    await crossed(["a", "b"]);
    await line(page, "z").click();
    await page.keyboard.press("Control+z");
    await expect(check("b")).not.toBeChecked();
    await crossed(["a"]);
    await check("a").click();
    await crossed([]);
    await expect
      .poll(async () => (await saved(page)).map((b) => Boolean(b.done)))
      .toEqual([false, false, false]);
    const blocks = await saved(page);
    await elsewhere(page, "PUT", "api/pages/p1", {
      spec: { version: 1, blocks: blocks.map((b) => (b.id === "b" ? { ...b, done: true } : b)) },
    });
    // The window comes back to the front.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(check("b")).toBeChecked();
    await crossed(["b"]);
  });

  test("problem 335 · a name too long stays whole with its emoji, says it is not saved, and is once it fits", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "Uno")]);
    const long = `${"a".repeat(115)}👩‍👩‍👧‍👦`;
    await title(page).fill(long);
    await expect(page.locator(".doc-unsaved")).toHaveText(
      "Sin guardar: el nombre pasa de 120 caracteres",
    );
    await expect(title(page)).toHaveValue(long);
    await title(page).press("Home");
    for (let i = 0; i < 6; i++) await page.keyboard.press("Delete");
    await expect(page.locator(".doc-unsaved")).toHaveCount(0);
    await expect
      .poll(async () => (await elsewhere(page, "GET", "api/pages/p1")).body.page.title)
      .toBe(long.slice(6));
  });

  test("problem 342 · the link to a page in the trash says so and «Restaurar» brings it back; refused, it says why and stays", async ({
    page,
  }) => {
    await open(page, [], {
      pages: [
        {
          id: "p1",
          title: "Notas",
          spec: {
            version: 1,
            blocks: [
              TEXT("a", "Uno"),
              { id: "l", type: "page", page: "p2" },
              { id: "n", type: "page", page: "p9" },
            ],
          },
        },
        { id: "p2", title: "Viaje", parent: "p1", spec: { version: 1, blocks: [] } },
      ] as FakePage[],
    });
    await expect(blk(page, "l").getByRole("button", { name: "Viaje" })).toBeVisible();
    const side = page.locator(".sidebar");
    await side.getByRole("button", { name: "Viaje", exact: true }).hover();
    await side.getByRole("button", { name: "Más opciones: Viaje" }).click();
    await page.getByRole("menuitem", { name: "Borrar página" }).click();
    await expect(blk(page, "l").locator(".doc-gone")).toContainText("Página en la papelera: Viaje");
    // One that was never there, or no longer is, says that.
    await expect(blk(page, "n").locator(".doc-gone")).toHaveText("Esta página ya no existe.");
    await fault(page, { on: "POST api/pages/p2/restore", status: 500, error: "disk" });
    await blk(page, "l").getByRole("button", { name: "Restaurar" }).click();
    await expect(page.locator(".toast")).toHaveText(
      "No se pudo guardar la página. Inténtalo de nuevo.",
    );
    await expect(blk(page, "l").getByRole("button", { name: "Restaurar" })).toBeVisible();
    await fault(page, null);
    await blk(page, "l").getByRole("button", { name: "Restaurar" }).click();
    await expect(blk(page, "l").getByRole("button", { name: "Viaje" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Papelera" })).toHaveCount(0);
    await blk(page, "l").getByRole("button", { name: "Viaje" }).click();
    await expect(title(page)).toHaveValue("Viaje");
  });

  test("problem 348 · a block picked with the pointer in the «/» menu leaves no error behind", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await open(page, [TEXT("a", "")]);
    await line(page, "a").click();
    await page.keyboard.type("/Gasto por");
    const option = slash(page).getByRole("menuitem", { name: "Gasto por mes", exact: true });
    await expect(option).toBeVisible();
    // The press, its lift and the click it ends in, before any timer of theirs: the text is gone when that comes.
    await option.evaluate((el) => {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, isPrimary: true }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, isPrimary: true }));
      (el as HTMLElement).click();
    });
    await expect(page.locator(".doc-blocks .chart-card")).toBeVisible();
    await page.keyboard.type("sigue");
    await expect(lines(page).last()).toHaveText("sigue");
    expect(errors).toEqual([]);
  });

  test("task 223 · a block deleted from its menu comes back with «Deshacer», and what was written since stays", async ({
    page,
  }) => {
    await open(page, TOGGLE);
    const texts = async () => (await saved(page)).map((b) => b.text);
    const remove = async (id: string) => {
      await blk(page, id).hover();
      await handle(page, id).click();
      await row(page, "Borrar").click();
      await expect(blk(page, id)).toHaveCount(0);
    };
    await remove("t");
    // The keys go to the end of the line before it: a word more, and a line of its own.
    await page.keyboard.type(" y medio");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Nueva");
    await expect.poll(texts).toEqual(["Uno y medio", "Nueva", "Fuera"]);
    await toast(page).getByRole("button", { name: "Deshacer" }).click();
    await expect
      .poll(texts)
      .toEqual(["Uno y medio", "Lista", "Dentro", "Más dentro", "Nueva", "Fuera"]);
    // Ctrl+Z takes back that alone, and nothing written is gone with it.
    await page.keyboard.press("Control+z");
    await expect.poll(texts).toEqual(["Uno y medio", "Nueva", "Fuera"]);
  });

  test("task 223 · with nothing written since, «Deshacer» leaves the page as it was; from another page it opens the block's own, and that other one is not touched", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      pages: [
        ...(PAGE([TEXT("a", "Uno"), TEXT("b", "Dos"), TEXT("c", "Tres")]).pages as FakePage[]),
        { id: "p2", title: "Otra", spec: { version: 1, blocks: [TEXT("o", "De otra")] } },
      ] as FakePage[],
    });
    await openInTree(page, "Notas");
    const remove = async () => {
      await blk(page, "b").hover();
      await handle(page, "b").click();
      await row(page, "Borrar").click();
      await expect.poll(() => ids(page)).toEqual(["a", "c"]);
    };
    const back = toast(page).getByRole("button", { name: "Deshacer" });
    await remove();
    await back.click();
    await expect.poll(() => ids(page)).toEqual(["a", "b", "c"]);
    await remove();
    await openInTree(page, "Otra");
    await expect(title(page)).toHaveValue("Otra");
    await expect(line(page, "o")).toHaveText("De otra");
    await back.click();
    await page.waitForTimeout(800); // Past the pause a change waits before it is saved.
    const other = (await elsewhere(page, "GET", "api/pages/p2")).body.page.spec.blocks;
    expect(other.map((b: Blk) => b.text)).toEqual(["De otra"]);
    await expect(title(page)).toHaveValue("Notas");
    await expect.poll(() => ids(page)).toEqual(["a", "b", "c"]);
    await expect.poll(async () => (await saved(page)).map((b) => b.id)).toEqual(["a", "b", "c"]);
  });

  test("problem 380 · Backspace after a line across the page, and Supr before it, choose it; again, it goes and the text stays", async ({
    page,
  }) => {
    await open(page, [
      TEXT("a", "Antes"),
      { id: "d", type: "divider" },
      TEXT("z", "Después"),
      { id: "e", type: "divider" },
      TEXT("f", "Fin"),
    ]);
    await line(page, "z").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Backspace");
    await expect(blk(page, "d")).toHaveClass(/ProseMirror-selectednode/);
    await expect(blk(page, "d")).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Backspace");
    await expect.poll(() => ids(page)).toEqual(["a", "z", "e", "f"]);
    await expect(line(page, "z")).toHaveText("Después");
    await line(page, "z").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Delete");
    await expect(blk(page, "e")).toHaveClass(/ProseMirror-selectednode/);
    await page.keyboard.press("Delete");
    await expect.poll(() => ids(page)).toEqual(["a", "z", "f"]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => ids(page)).toEqual(["a", "z", "e", "f"]);
  });

  test("problem 381 · Ctrl+Backspace at a line's start and Ctrl+Supr at its end join the lines, as without Ctrl", async ({
    page,
  }) => {
    await open(page, [
      TEXT("a", "Uno"),
      { id: "h", type: "heading", level: 1, text: "Dos" },
      TEXT("c", ""),
      TEXT("z", "Tres"),
    ]);
    await line(page, "h").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Control+Backspace");
    await expect(blk(page, "h")).toHaveClass(/blk-text/);
    await page.keyboard.press("Control+Backspace");
    await expect(lines(page)).toHaveText(["UnoDos", "", "Tres"]);
    await page.keyboard.press("End");
    await page.keyboard.press("Control+Delete");
    await expect(lines(page)).toHaveText(["UnoDos", "Tres"]);
    await page.keyboard.press("Control+Delete");
    await expect(lines(page)).toHaveText(["UnoDosTres"]);
    await page.keyboard.type("·");
    await expect(lines(page)).toHaveText(["UnoDos·Tres"]);
  });

  test("problem 382 · Arabic and Hebrew go from right to left with their marker and their nesting, beside a line that does not; the arrows follow", async ({
    page,
  }) => {
    await open(page, [
      TEXT("a", "Una nota."),
      TEXT("b", "مرحبا بالعالم."),
      { id: "c", type: "bullet", text: "שלום עולם.", indent: 1 },
      { id: "n", type: "numbered", text: "12:30" },
      { id: "t", type: "toggle", text: "שלום", open: false },
      TEXT("t1", "Dentro", { indent: 1 }),
    ]);
    await expect(line(page, "a")).toHaveCSS("direction", "ltr");
    await expect(line(page, "b")).toHaveCSS("direction", "rtl");
    await expect(line(page, "n")).toHaveCSS("direction", "ltr");
    const list = await box(blk(page, "c"));
    const whole = await box(blk(page, "a"));
    expect((await box(blk(page, "c").locator(".blk-mark"))).right).toBeCloseTo(list.right, 0);
    expect(whole.right - list.right).toBeCloseTo(26, 0);
    // What is folded opens to its own side.
    await expect(blk(page, "t").locator(".blk-fold svg")).toHaveCSS(
      "transform",
      /^matrix\(-1, 0, 0, -1/,
    );
    // At its start, ← goes into the line and → to the one before.
    await line(page, "b").click();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.type("x");
    await expect(line(page, "b")).toHaveText("مxرحبا بالعالم.");
    await page.keyboard.press("Backspace");
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.type("!");
    await expect(line(page, "a")).toHaveText("Una nota.!");
    await title(page).fill("שלום");
    await expect(title(page)).toHaveCSS("direction", "rtl");
  });

  test("problem 383 · a mention of several of one title says of each something of its own, under the line, the note's name in sight", async ({
    page,
  }) => {
    const note = (id: string, start: string) => ({
      id,
      type: "t_notas",
      collection: "Notas",
      title: "Reunión",
      updated: Date.UTC(2026, 11, 21, 10),
      start,
    });
    await open(page, [TEXT("a", "Ver [[Reunión]]")], {
      titled: [note("x1", "**Presupuesto** del viaje"), note("x2", "Horarios de enero")],
    });
    await blk(page, "a")
      .locator(".md-mention")
      .click({ modifiers: ["Control"] });
    const bar = page.locator(".fmt-bar");
    const choices = bar.getByRole("listitem");
    await expect(choices).toHaveText([
      /^Notas.*Presupuesto del viaje$/,
      /^Notas.*Horarios de enero$/,
    ]);
    expect((await box(bar)).y).toBeGreaterThanOrEqual((await box(line(page, "a"))).bottom - 4);
  });

  test("problem 384 · every block of the «/» menu, of «+» and of a block's own menu has its icon, and the block is lit while its menu is open", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "Uno"), TEXT("b", "")]);
    const bare = (l: Locator) =>
      l.evaluateAll((els) =>
        els
          .filter((e) => !e.querySelector(".menu-icon")?.childNodes.length)
          .map((e) => e.textContent),
      );
    await line(page, "b").click();
    await page.keyboard.type("/");
    await expect(slash(page).getByRole("menuitem").first()).toBeVisible();
    expect(await bare(slash(page).locator(".menu-item"))).toEqual([]);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Backspace");
    const ground = () => blk(page, "a").evaluate((e) => getComputedStyle(e).backgroundColor);
    const plain = await ground();
    await blk(page, "a").hover();
    await handle(page, "a").click();
    await expect(row(page, "Duplicar")).toBeVisible();
    expect(await bare(page.locator(".pop-box .menu-item"))).toEqual([]);
    expect(await ground()).not.toBe(plain);
    await page.keyboard.press("Escape");
    await expect.poll(ground).toBe(plain);
    await blk(page, "a").getByRole("button", { name: "Añadir un bloque" }).click();
    await expect(page.locator(".add-menu .menu-item").first()).toBeVisible();
    expect(await bare(page.locator(".add-menu .menu-item"))).toEqual([]);
  });

  test("problem 385 · a closed toggle goes with what it folds: Supr, cut and pasted, moved, duplicated and from its menu; Undo brings it all", async ({
    page,
  }) => {
    await open(page, TOGGLE);
    const all = async () => (await saved(page)).map((b) => b.id);
    const every = ["a", "t", "t1", "t2", "z"];
    const choose = async () => {
      await line(page, "t").click();
      await page.keyboard.press("Escape");
      await expect(blk(page, "t")).toHaveClass(/selected/);
    };
    // Typed over, it stays with what is not seen in it: what is typed goes in a line after it.
    await choose();
    await page.keyboard.press("h");
    await expect
      .poll(async () => (await saved(page)).map((b) => b.text))
      .toEqual(["Uno", "Lista", "Dentro", "Más dentro", "h", "Fuera"]);
    await page.keyboard.press("Control+z");
    await expect.poll(all).toEqual(every);
    // At the margin, Shift+Tab takes nothing out of it.
    await choose();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Delete");
    await expect.poll(() => ids(page)).toEqual(["a", "z"]);
    await expect.poll(all).toEqual(["a", "z"]);
    await page.keyboard.press("Control+z");
    await expect.poll(all).toEqual(every);
    // Moved past the last line and back.
    await choose();
    await page.keyboard.press("Control+Shift+ArrowDown");
    await expect.poll(all).toEqual(["a", "z", "t", "t1", "t2"]);
    await page.keyboard.press("Control+Shift+ArrowUp");
    await expect.poll(all).toEqual(every);
    await page.keyboard.press("Control+d");
    await expect
      .poll(async () => (await saved(page)).map((b) => b.text))
      .toEqual(["Uno", "Lista", "Dentro", "Más dentro", "Lista", "Dentro", "Más dentro", "Fuera"]);
    await expect(page.locator(".doc-blocks .blk.selected")).toHaveCount(1);
    await page.keyboard.press("Delete");
    await expect.poll(all).toEqual(every);
    // From its menu, the same.
    await blk(page, "t").hover();
    await handle(page, "t").click();
    await row(page, "Bajar").click();
    await expect.poll(all).toEqual(["a", "z", "t", "t1", "t2"]);
    await blk(page, "t").hover();
    await handle(page, "t").click();
    await row(page, "Borrar").click();
    await expect.poll(all).toEqual(["a", "z"]);
    await page.locator(".toast").getByRole("button", { name: "Deshacer" }).click();
    await expect.poll(all).toEqual(["a", "z", "t", "t1", "t2"]);
    // Cut, and pasted in a line of its own.
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await choose();
    await page.keyboard.press("Control+x");
    await expect.poll(all).toEqual(["a", "z"]);
    await line(page, "z").click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+v");
    await expect
      .poll(async () => (await saved(page)).map((b) => [b.text, b.indent ?? 0]))
      .toEqual([
        ["Uno", 0],
        ["Fuera", 0],
        ["Lista", 0],
        ["Dentro", 1],
        ["Más dentro", 2],
      ]);
  });

  test("problem 463 · a field reached with Tab has the frame of a button; a page's name too, until something is typed", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "Uno")]);
    const frame = (l: Locator) =>
      l.evaluate((e) => {
        const s = getComputedStyle(e);
        return s.outlineStyle === "none" ? "none" : `${s.outlineStyle} ${s.outlineWidth}`;
      });
    await page.locator(".doc-head button").focus();
    await page.keyboard.press("Tab");
    await expect(title(page)).toBeFocused();
    expect(await frame(title(page))).toBe("solid 2px");
    await page.keyboard.type("Mis ");
    expect(await frame(title(page))).toBe("none");
    const side = page.locator(".sidebar").getByRole("list", { name: "Páginas" });
    await side.getByRole("button", { name: "Mis Notas", exact: true }).hover();
    await side.getByRole("button", { name: "Más opciones: Mis Notas" }).click();
    await page.getByRole("menuitem", { name: "Cambiar nombre" }).click();
    const name = side.locator(".tree-rename");
    await expect(name).toBeFocused();
    expect(await frame(name)).toBe("solid 2px");
    await page.keyboard.press("Escape");
    await blk(page, "a").hover();
    await blk(page, "a").getByRole("button", { name: "Añadir un bloque" }).click();
    const search = page.locator(".add-menu-search");
    await expect(search).toBeFocused();
    expect(await frame(search)).toBe("solid 2px");
  });

  test("problem 465 · the text says which row of the «/» menu is the chosen one as the arrows move, and nothing once it closes", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "")]);
    await line(page, "a").click();
    await page.keyboard.type("/");
    const run = page.locator(".doc-run");
    const told = () =>
      run.evaluate((e) => {
        const id = e.getAttribute("aria-activedescendant");
        const menu = document.getElementById(e.getAttribute("aria-controls") ?? "");
        return id && menu ? menu.querySelector(`[id="${id}"] .menu-text`)?.textContent : null;
      });
    await expect.poll(told).toBe("Texto");
    await page.keyboard.press("ArrowDown");
    await expect.poll(told).toBe("Título 1");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect
      .poll(told)
      .toBe(await slash(page).locator(".menu-item").last().locator(".menu-text").textContent());
    await page.keyboard.type("gráf");
    await expect.poll(told).toBe("Gráfica");
    await page.keyboard.press("Escape");
    await expect(run).not.toHaveAttribute("aria-activedescendant", /./);
    await expect(run).not.toHaveAttribute("aria-controls", /./);
  });

  test("problem 466 · «Añadir icono» with the keyboard: the arrows go through the grid, Enter picks, and the focus is on «Cambiar icono»; a callout's the same", async ({
    page,
  }) => {
    await open(page, [{ id: "c", type: "callout", text: "Ojo", icon: "💡" }]);
    const now = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await page.getByRole("button", { name: "Añadir icono" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(now).toBe("📄");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect.poll(now).toBe("☑️");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect.poll(now).toBe("📝");
    // Tab leaves the grid in one step.
    await page.keyboard.press("Tab");
    expect(await page.locator(".emoji-grid :focus").count()).toBe(0);
    await page.keyboard.press("Shift+Tab");
    await expect.poll(now).toBe("📝");
    await page.keyboard.press("Enter");
    await expect(page.locator(".emoji-grid")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cambiar icono" }).first()).toHaveText("📝");
    await expect(page.locator(".doc-icon")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect.poll(now).toBe("📝");
    await page.keyboard.press("Escape");
    await expect(page.locator(".doc-icon")).toBeFocused();
    const own = blk(page, "c").locator(".blk-callout-icon");
    await own.focus();
    await page.keyboard.press("Enter");
    await expect.poll(now).toBe("💡");
    await page.keyboard.press("Home");
    await page.keyboard.press("Enter");
    await expect(own).toHaveText("📄");
    await expect(own).toBeFocused();
  });

  test("problem 480 · the hint is one, only on the empty line with the caret; an empty page not being written shows none", async ({
    page,
  }) => {
    await open(page, []);
    await expect(page.locator(".doc-tail")).toBeVisible();
    await expect(page.locator(".doc")).not.toContainText("«/»");
    expect(await hints(page)).toEqual([]);
    await page.locator(".doc-tail").click();
    await expect.poll(() => hints(page)).toEqual(['"Escribe, o «/» para elegir un bloque"']);
    await page.keyboard.type("Hola");
    expect(await hints(page)).toEqual([]);
    await page.keyboard.press("Enter");
    await expect.poll(() => hints(page)).toHaveLength(1);
    await title(page).click();
    await expect.poll(() => hints(page)).toEqual([]);
  });

  test("problem 481 · «[ ] » typed in the second task of a list is a task without the brackets", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "")]);
    await line(page, "a").click();
    await page.keyboard.type("[ ] una tarea", { delay: 15 });
    await page.keyboard.press("Enter");
    await page.keyboard.type("[ ] otra tarea", { delay: 15 });
    await expect(lines(page)).toHaveText(["una tarea", "otra tarea"]);
    await expect(page.locator(".blk-todo")).toHaveCount(2);
  });

  test("problem 482 · a block of code has the same margin over its first line and under its last", async ({
    page,
  }) => {
    await open(page, [TEXT("a", "")]);
    await line(page, "a").click();
    await page.keyboard.type("/código");
    await page.keyboard.press("Enter");
    await page.keyboard.type("uno()");
    await page.keyboard.press("Enter");
    await page.keyboard.type("dos()");
    const code = page.locator(".blk-code");
    const gaps = await code.evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e.querySelector(".blk-input") as Element);
      const all = [...r.getClientRects()].filter((x) => x.width > 0);
      const at = (e.querySelector(".blk-body") as Element).getBoundingClientRect();
      return [
        Math.min(...all.map((x) => x.top)) - at.top,
        at.bottom - Math.max(...all.map((x) => x.bottom)),
      ];
    });
    expect(Math.abs((gaps[0] as number) - (gaps[1] as number))).toBeLessThanOrEqual(2);
    expect(gaps[1]).toBeLessThan(26);
  });

  test("problem 483 · a page on its way shows a title and lines where they will be", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      ...PAGE([TEXT("a", "Uno")]),
      slow: { path: "api/pages/p1", ms: 1500, method: "GET" },
    });
    const wait = page.locator(".page-loading");
    await expect(wait).toBeVisible();
    await expect(wait.locator("span")).toHaveCount(5);
    await entered(page);
    const shape = await box(wait.locator(".title"));
    await expect(title(page)).toBeVisible();
    await entered(page);
    const real = await box(title(page));
    expect(shape.x).toBeCloseTo(real.x, 0);
    expect(Math.abs(shape.y - real.y)).toBeLessThan(12);
  });
});

test.describe("on a phone, with a finger", () => {
  test.use({ viewport: { width: 390, height: 544 }, hasTouch: true, isMobile: true });
  async function openPhone(page: Page, blocks: Blk[]) {
    await openApp(page, "/?still", PAGE(blocks));
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Páginas/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Notas" }).tap();
    await expect(title(page)).toHaveValue("Notas");
  }

  test("problem 456 · a block's menu is a sheet from below with the usual actions first; × closes it and nothing changed", async ({
    page,
  }) => {
    await openPhone(page, [TEXT("a", "Uno"), TEXT("b", "Dos"), TEXT("c", "Tres")]);
    await line(page, "b").tap();
    await handle(page, "b").tap();
    const sheet = page.locator(".pop-box.as-sheet");
    await expect(sheet).toBeVisible();
    await grown(sheet);
    const at = await box(sheet);
    expect(at.bottom).toBe(544);
    expect(at.width).toBe(390);
    expect(at.y).toBeGreaterThan(90);
    await expect(sheet.locator(".menu-item .menu-text")).toHaveText([
      "Duplicar",
      "Subir",
      "Bajar",
      "Sangrar",
      "Borrar",
      "Texto",
      /./,
      /./,
      /./,
      /./,
      /./,
      /./,
      /./,
      /./,
      /./,
      /./,
    ]);
    for (const name of ["Duplicar", "Bajar", "Borrar"])
      await expect(row(page, name)).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: "Cerrar" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(lines(page)).toHaveText(["Uno", "Dos", "Tres"]);
    await line(page, "b").tap();
    await handle(page, "b").tap();
    await row(page, "Borrar").tap();
    await expect(lines(page)).toHaveText(["Uno", "Tres"]);
    await expect(sheet).toHaveCount(0);
  });

  test("problem 457 · on the phone a new page's hint is right under its name, in the line where what is typed goes", async ({
    page,
  }) => {
    await openApp(page, "/?still", PAGE([]));
    await page.locator(".m-fab").tap();
    await page
      .locator(".m-bottom-sheet")
      .getByRole("button", { name: /^Página/ })
      .tap();
    await expect(title(page)).toBeFocused();
    await expect(page.locator(".doc")).not.toContainText("Toca");
    await page.locator(".doc-tail").tap();
    await expect.poll(() => hints(page)).toEqual(['"Escribe, o «/» para elegir un bloque"']);
    const name = await box(title(page));
    const first = await box(lines(page).first());
    expect(first.y - name.bottom).toBeLessThan(40);
    await page.keyboard.type("Hola");
    expect((await box(lines(page).first())).y).toBeCloseTo(first.y, 0);
  });
});
