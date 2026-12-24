import { expect, type Locator, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  fault,
  grown,
  inBrowser,
  type Options,
  openApp,
  openInTree,
  pngOf,
} from "./fixtures.ts";

/**
 * The «/» menu, the phone's bar over the keyboard and the images of a page (task 220; the numbers are the test
 * campaign's problems).
 */
type Blk = Record<string, unknown>;
const TEXT = (id: string, text: string, more: Blk = {}): Blk => ({
  id,
  type: "text",
  text,
  ...more,
});
const IMG = (n: number): Blk => ({ file: `i${n}`, name: `foto-0${n}.png` });
const PAGE = (blocks: Blk[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const LINES = (n: number) => Array.from({ length: n }, (_, i) => TEXT(`b${i}`, `Línea ${i}`));

const blocks = (page: Page) => page.locator(".doc-blocks .blk");
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const menu = (page: Page) => page.locator(".slash-menu");
const options = (page: Page) => menu(page).getByRole("menuitem");
const toast = (page: Page) => page.locator(".toast");
const frames = (page: Page) => page.locator(".doc-file-image");
/** The page's blocks as the server has them. */
const saved = async (page: Page): Promise<Blk[]> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks;
const box = async (l: Locator) => {
  const b = await l.boundingBox();
  if (!b) throw new Error("not on the screen");
  return { ...b, right: b.x + b.width, bottom: b.y + b.height };
};
const file = (name: string, size = 20) => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.alloc(size, "x"),
});

// With nobody listening between one chooser and the next, Playwright lets the browser's own dialog open meanwhile.
test.beforeEach(({ page }) => void page.on("filechooser", () => undefined));

async function openNotes(page: Page, list: Blk[], more: Options = {}) {
  await openApp(page, "/?still", { ...PAGE(list), ...more });
  await openInTree(page, "Notas");
  await expect(blocks(page).first()).toBeVisible();
}
/** Two collections of files and neither chosen yet: the server asks which (`addFile`, apps/server/src/data.ts). */
/** Those two collections, each with the column its files go in. */
const TWO_PLACES: Options = {
  collections: [
    ["t_docs", "Documentos nuevos"],
    ["t_fotos", "Fotos"],
  ].map(([id, name]) => ({
    type: {
      id: id as string,
      name: name as string,
      titleField: "f_title",
      fields: [
        { id: "f_title", key: "title", name: "Título", type: "text" },
        { id: "f_boni_file", key: "file", name: "Archivo", type: "file" },
      ],
    },
    rows: [],
  })),
};
const twoPlaces = (page: Page) =>
  page.evaluate(() => {
    type Request = (m: string, p: string, b?: { into?: string }) => Promise<unknown>;
    const shell = (window as unknown as { boniDesktop: { request: Request } }).boniDesktop;
    const request = shell.request.bind(shell);
    const choices = [
      { type: "t_docs", name: "Documentos" },
      { type: "t_fotos", name: "Fotos" },
    ];
    shell.request = async (m, p, b) =>
      m === "POST" && p === "api/data/files" && !b?.into
        ? {
            ok: true,
            status: 409,
            body: JSON.stringify({ error: "choose", options: choices }),
          }
        : request(m, p, b);
  });

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("problem 95 · «/Gráfica» and Enter put a chart, the first of the menu, not the first of its group", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "")]);
    await lines(page).first().click();
    await page.keyboard.type("/Gráfica");
    await expect(options(page).first()).toHaveText("Gráfica");
    await expect(options(page).first()).toHaveClass(/active/);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await saved(page))[0]?.type).toBe("graph");
  });

  test("problem 108 · the «/» menu opens where it fits whole: over a line near the window's end, under one near its start", async ({
    page,
  }) => {
    await openNotes(page, [...LINES(24), TEXT("fin", "")]);
    const whole = async () => {
      await grown(menu(page));
      const m = await box(menu(page));
      expect(m.y).toBeGreaterThanOrEqual(0);
      expect(m.bottom).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
      return m;
    };
    const last = lines(page).last();
    await last.click();
    await page.keyboard.type("/");
    const line = await box(last);
    expect(line.y).toBeGreaterThan(700);
    const over = await whole();
    expect(over.bottom).toBeLessThanOrEqual(line.y);
    expect(over.height).toBeGreaterThan(300);
    // Filtered it stays at its line, and the arrows move nothing but the choice.
    const top = await page.locator(".content.page-doc").evaluate((el) => el.scrollTop);
    await page.keyboard.type("tít");
    await expect(options(page)).toHaveCount(3);
    expect((await box(menu(page))).bottom).toBeCloseTo(over.bottom, 0);
    await page.keyboard.press("ArrowUp");
    expect(await page.locator(".content.page-doc").evaluate((el) => el.scrollTop)).toBe(top);
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    for (let i = 0; i < 4; i++) await page.keyboard.press("Backspace");
    // A low window: whichever side has more room, and no taller than it.
    await page.setViewportSize({ width: 1440, height: 480 });
    await page.keyboard.type("/");
    await expect(menu(page)).toBeVisible();
    await whole();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1440, height: 900 });
    const first = lines(page).first();
    await first.click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await page.keyboard.type("/");
    expect((await whole()).y).toBeGreaterThanOrEqual((await box(first)).bottom);
  });

  test("problem 158 · «/imag» and «/archivo» open the system's chooser; what is chosen goes where they were typed, as pasted files do; closed, nothing is left", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Acta"), TEXT("b2", "")]);
    await lines(page).nth(1).click();
    await page.keyboard.type("/imag");
    await expect(options(page)).toHaveText(["Imagen"]);
    let chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    let open = await chooser;
    expect(open.isMultiple()).toBe(true);
    expect(await open.element().evaluate((el) => (el as HTMLInputElement).accept)).toBe("image/*");
    // Closed without choosing: the line empty, the caret still in it.
    await expect(menu(page)).toHaveCount(0);
    await expect(lines(page)).toHaveText(["Acta", ""]);
    await page.keyboard.type("/archivo");
    await expect(options(page).first()).toHaveText("Archivo");
    chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    open = await chooser;
    await fault(page, { on: "POST api/data/files", cutAfter: 0 });
    // Three that cannot be kept, each with why; what the connection stopped is tried again from the notice.
    await open.setFiles([file("vacío.txt", 0), file("nota.txt"), file("enorme.pdf", 5_300_000)]);
    await expect(toast(page)).toContainText("«vacío.txt» (está vacío)");
    await expect(toast(page)).toContainText("«nota.txt» (sin conexión)");
    await expect(toast(page)).toContainText("«enorme.pdf» (pasa de 5 MB");
    await expect(blocks(page)).toHaveCount(2);
    await fault(page, null);
    await toast(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(blocks(page)).toHaveCount(2);
    await expect(blocks(page).nth(1)).toHaveAttribute("data-boni-title", "Archivo: nota.txt");
    await expect.poll(async () => (await saved(page))[1]?.name).toBe("nota.txt");
    // One step of Undo.
    await lines(page).first().click();
    await page.keyboard.press("Control+z");
    await expect(lines(page)).toHaveText(["Acta", ""]);
    // From «+»: after its block, and closed without choosing no line is left.
    const add = async () => {
      await blocks(page).first().hover();
      await blocks(page).first().getByRole("button", { name: "Añadir un bloque" }).click();
      const search = page.getByPlaceholder("Buscar un bloque");
      await expect(search).toBeFocused();
      await search.fill("imagen");
      const chosen = page.waitForEvent("filechooser");
      await search.press("Enter");
      return chosen;
    };
    await add();
    await expect(blocks(page)).toHaveCount(2);
    await (await add()).setFiles([file("a.png"), file("b.png")]);
    await expect(blocks(page)).toHaveCount(4);
    await expect(blocks(page).nth(1)).toHaveAttribute("data-boni-title", "Archivo: a.png");
    await expect(blocks(page).nth(2)).toHaveAttribute("data-boni-title", "Archivo: b.png");
  });

  test("problem 158 · in a column, a file chosen with «/» stays in it; in English, «/image»", async ({
    page,
  }) => {
    await openApp(page, "/?still", {
      language: "en",
      ...PAGE([
        TEXT("b1", "Izquierda", { at: { row: "r1", col: 0, w: 6 } }),
        TEXT("b2", "", { at: { row: "r1", col: 1, w: 6 } }),
      ]),
    });
    await openInTree(page, "Notas");
    await lines(page).nth(1).click();
    await page.keyboard.type("/image");
    await expect(options(page).first()).toHaveText("Image");
    const chooser = page.waitForEvent("filechooser");
    await page.keyboard.press("Enter");
    await (await chooser).setFiles([file("a.png")]);
    await expect(page.locator(".grid-col").nth(1).locator(".blk")).toHaveAttribute(
      "data-boni-title",
      "File: a.png",
    );
  });

  test("problem 163 · the question of where a file goes takes the keys: Tab stays in it, Esc says that it was not kept, and it can be asked again", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Acta"), TEXT("b2", "Debajo")], TWO_PLACES);
    await twoPlaces(page);
    await lines(page).nth(1).click();
    await page.keyboard.press("End");
    const paste = () =>
      page.evaluate(() => {
        const data = new DataTransfer();
        data.items.add(new File(["x"], "nota.txt"));
        const e = new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        });
        document.activeElement?.dispatchEvent(e);
      });
    await paste();
    const question = page.getByRole("dialog", { name: /Dónde guardo los ficheros/ });
    const place = (name: string) => question.getByRole("button", { name });
    await expect(place("Documentos")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(place("Fotos")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(place("Cancelar")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(place("Fotos")).toBeFocused();
    expect((await saved(page))[1]).not.toHaveProperty("indent");
    // Its buttons have room around them.
    const b = await box(question);
    const first = await box(place("Documentos"));
    expect(first.x - b.x).toBeGreaterThanOrEqual(12);
    expect(b.bottom - first.bottom).toBeGreaterThanOrEqual(12);
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(toast(page)).toContainText("No se guardó «nota.txt» (sin colección elegida)");
    // The keys are back in the text.
    await page.keyboard.type(" sigue");
    await expect(lines(page).nth(1)).toHaveText("Debajo sigue");
    await toast(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(place("Documentos")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(blocks(page).nth(2)).toHaveAttribute("data-boni-title", "Archivo: nota.txt");
  });

  test("problem 160 · a file that is no image for all its name says shows as a file with «Abrir»: no crop, and not among the images", async ({
    page,
  }) => {
    const words = Buffer.from("esto no es una imagen").toString("base64");
    await openNotes(
      page,
      [
        TEXT("b1", "Acta"),
        { id: "f1", type: "file", ...IMG(1) },
        { id: "f2", type: "file", ...IMG(2) },
        { id: "f3", type: "file", ...IMG(3) },
      ],
      { images: { count: 3, width: 320, height: 240, bytes: ["", words] } },
    );
    const card = page.locator(".doc-file");
    await expect(card).toHaveText(/foto-02\.png\s*Abrir/);
    await expect(frames(page)).toHaveCount(2);
    // Its menu offers what a file has.
    await blocks(page).nth(2).hover();
    await blocks(page).nth(2).locator(".blk-handle button").click();
    await expect(page.getByRole("menuitem", { name: "Borrar" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Recortar" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    // Shown large, the note's images are two.
    await frames(page).first().locator("img").click();
    const viewer = page.getByRole("dialog", { name: "Imágenes de la nota" });
    await expect(viewer).toContainText("1 de 2");
    await page.keyboard.press("ArrowRight");
    await expect(viewer).toContainText("foto-03.png");
  });

  test("problem 160 · Space on a row whose first file is no image opens its first image", async ({
    page,
  }) => {
    const items = [{ file: "i1", name: "informe.pdf" }, IMG(2)];
    await openNotes(page, [TEXT("b1", "Fotos"), { id: "f1", type: "files", files: items }], {
      images: { count: 2, width: 640, height: 480 },
    });
    await lines(page).first().click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Space");
    await expect(page.getByRole("dialog").getByRole("img", { name: "foto-02.png" })).toBeVisible();
  });

  test("problem 161 · a small image opens large wherever it is clicked, its tools beside it; cropped, it is enlarged", async ({
    page,
  }) => {
    await openNotes(page, [{ id: "f1", type: "file", ...IMG(1) }, TEXT("b1", "")], {
      images: { count: 1, width: 64, height: 48 },
    });
    const img = frames(page).first().locator("img");
    await expect(frames(page).first()).toHaveClass(/small/);
    const at = await box(img);
    expect(at.width).toBe(64);
    const viewer = page.getByRole("dialog", { name: "Imágenes de la nota" });
    // Its centre and its upper right corner, where the tools were.
    for (const [x, y] of [
      [32, 24],
      [58, 8],
    ] as const) {
      await page.mouse.move(at.x + x, at.y + y);
      await page.mouse.click(at.x + x, at.y + y);
      await expect(viewer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(viewer).toHaveCount(0);
    }
    const crop = frames(page).first().getByRole("button", { name: "Recortar: foto-01.png" });
    expect((await box(crop)).x).toBeGreaterThan(at.right);
    await page.mouse.move(at.x + 32, at.y + 24);
    await crop.click();
    const dialog = page.getByRole("dialog", { name: "Recortar «foto-01.png»" });
    const stage = dialog.locator(".image-crop-stage");
    await expect.poll(async () => (await box(stage)).width).toBeGreaterThanOrEqual(320);
    const big = await box(stage);
    expect(big.width / big.height).toBeCloseTo(64 / 48, 1);
    const se = await box(dialog.locator(".image-crop-corner.se"));
    await page.mouse.move(se.x + 9, se.y + 9);
    await page.mouse.down();
    await page.mouse.move(se.x + 9 - big.width / 2, se.y + 9 - big.height / 2, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press("Enter");
    await expect
      .poll(async () => (await saved(page))[0]?.crop)
      .toEqual({ x: 0, y: 0, w: 50, h: 50 });
  });

  test("problem 162 · the part of an image that a row shows is chosen, from the row's menu or its own button; Esc and Undo give back the one before", async ({
    page,
  }) => {
    await openNotes(
      page,
      [{ id: "f1", type: "files", files: [IMG(1), IMG(2)] }, TEXT("b1", "Acta")],
      { images: { count: 2, bytes: [pngOf(1200, 200), pngOf(150, 600)] } },
    );
    const tall = frames(page).nth(1);
    await expect
      .poll(() => tall.locator("img").evaluate((i) => (i as HTMLImageElement).naturalHeight))
      .toBe(600);
    const fromMenu = async () => {
      await blocks(page).first().hover();
      await blocks(page).first().locator(".blk-handle button").click();
      await page.getByRole("menuitem", { name: "Recortar «foto-02.png»" }).click();
    };
    const dialog = page.getByRole("dialog", { name: "Recortar «foto-02.png»" });
    const chosen = dialog.locator(".image-crop-box");
    await fromMenu();
    // It opens on what the cell shows, of the cell's shape; closed as it opened, nothing is written.
    const cell = await box(tall);
    const shape = async () => {
      const b = await box(chosen);
      return b.width / b.height;
    };
    await expect.poll(shape).toBeCloseTo(cell.width / cell.height, 1);
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    expect((await saved(page))[0]).toEqual({ id: "f1", type: "files", files: [IMG(1), IMG(2)] });
    // The top of it, with Esc for nothing first.
    await fromMenu();
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await tall.hover();
    await tall.getByRole("button", { name: "Recortar: foto-02.png" }).click();
    await expect.poll(shape).toBeCloseTo(cell.width / cell.height, 1);
    for (let i = 0; i < 6; i++) await page.keyboard.press("Shift+ArrowUp");
    await dialog.getByRole("button", { name: "Hecho" }).click();
    const crop = async () => ((await saved(page))[0] as { files: Blk[] }).files[1]?.crop;
    await expect.poll(crop).toMatchObject({ x: 0, y: 0, w: 100 });
    await expect(tall.locator("img")).toHaveCSS("object-view-box", /^inset\(0/);
    // The row as even as it was.
    expect(await box(tall)).toEqual(cell);
    await lines(page).first().click();
    await page.keyboard.press("Control+z");
    await expect.poll(crop).toBeUndefined();
  });
});

test.describe("on a phone, with a finger", () => {
  test.use({ viewport: { width: 390, height: 544 }, hasTouch: true, isMobile: true });

  const bar = (page: Page) => page.locator(".m-keybar");
  const key = (page: Page, name: string) => bar(page).getByRole("button", { name, exact: true });
  async function openPhone(page: Page, list: Blk[], more: Options = {}, tab = "Páginas") {
    await openApp(page, "/?still", { ...PAGE(list), ...more });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: new RegExp(`^${tab}`) })
      .tap();
    await page.locator(".m-item-main", { hasText: "Notas" }).tap();
    await expect(blocks(page).first()).toBeVisible();
  }

  test("problem 256 · «Añadir un bloque» on the last line opens a sheet whole over the bar, and the line written stays over it; a keyboard that covers the page too", async ({
    page,
  }) => {
    await openPhone(page, LINES(24));
    await lines(page).last().tap();
    await key(page, "Añadir un bloque").tap();
    await expect(menu(page)).toBeVisible();
    const whole = async () => {
      const m = await box(menu(page));
      const line = await box(page.locator(".blk.caret"));
      expect(m.bottom).toBeLessThanOrEqual((await box(bar(page))).y + 1);
      expect(m.height).toBeGreaterThan(250);
      expect(line.bottom).toBeLessThanOrEqual(m.y);
      expect(line.y).toBeGreaterThan(0);
    };
    await expect.poll(async () => (await box(page.locator(".blk.caret"))).bottom).toBeLessThan(200);
    await whole();
    await expect(options(page).first()).toBeInViewport({ ratio: 1 });
    // What is typed filters it, and a tap on one puts it in the line.
    await page.keyboard.type("tarea");
    await expect(options(page)).toHaveText(["Tarea"]);
    await options(page).first().tap();
    await expect(menu(page)).toHaveCount(0);
    await expect(blocks(page).last()).toHaveClass(/blk-todo/);
    await expect(blocks(page)).toHaveCount(25);
    // One that covers the page instead of shrinking it: the bar goes up, and the sheet with it.
    await key(page, "Añadir un bloque").tap();
    await expect(menu(page)).toBeVisible();
    await page.evaluate(() => {
      const vv = window.visualViewport as VisualViewport;
      Object.defineProperty(vv, "height", { configurable: true, get: () => 444 });
      vv.dispatchEvent(new Event("resize"));
    });
    await expect.poll(async () => (await box(bar(page))).bottom).toBe(444);
    await expect.poll(async () => (await box(menu(page))).bottom).toBeLessThanOrEqual(397);
  });

  test("problem 257 · the menu closed with nothing chosen (Back, ×, a tap on another line) leaves the page and Undo as they were, and «/» opens it again", async ({
    page,
  }) => {
    await openPhone(page, [TEXT("b1", "Pan"), TEXT("b2", "Leche"), TEXT("b3", "")]);
    const before = ["Pan", "Leche", ""];
    const plus = async () => {
      await key(page, "Añadir un bloque").tap();
      await expect(menu(page)).toBeVisible();
    };
    const asBefore = async () => {
      await expect(menu(page)).toHaveCount(0);
      await expect(lines(page)).toHaveText(before);
    };
    await lines(page).nth(1).tap();
    await page.keyboard.press("Home");
    await plus();
    await page.keyboard.press("Escape");
    await asBefore();
    // The caret where it was; nothing to undo.
    await expect(page.locator(".blk.caret")).toHaveText("Leche");
    await expect(key(page, "Deshacer")).toHaveAttribute("aria-disabled", "true");
    await plus();
    await menu(page).getByRole("button", { name: "Cerrar" }).tap();
    await asBefore();
    await plus();
    // A tap on another line leaves the caret there: what is typed goes there.
    await lines(page).first().tap();
    await asBefore();
    await expect(page.locator(".blk.caret")).toHaveText("Pan");
    await page.keyboard.press("End");
    await page.keyboard.type("es");
    before[0] = "Panes";
    await asBefore();
    // What was undone can still be done again.
    await key(page, "Deshacer").tap();
    before[0] = "Pan";
    await asBefore();
    await plus();
    await page.keyboard.press("Escape");
    await asBefore();
    await key(page, "Rehacer").tap();
    before[0] = "Panes";
    await asBefore();
    // In an empty line, where «/» typed after it opens it too.
    await lines(page).nth(2).tap();
    await plus();
    await page.keyboard.press("Escape");
    await asBefore();
    await page.keyboard.type("/");
    await expect(menu(page)).toBeVisible();
    // What the user typed is his: closed, taken out and typed again it opens.
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(lines(page).nth(2)).toHaveText("/");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("/");
    await expect(menu(page)).toBeVisible();
    await page.keyboard.press("Backspace");
    // Words written after the «+»'s «/» stay.
    await plus();
    await page.keyboard.type("Huevos");
    await key(page, "Listo").tap();
    await expect(menu(page)).toHaveCount(0);
    await expect(lines(page)).toHaveText(["Panes", "Leche", "Huevos"]);
    await expect
      .poll(async () => (await saved(page)).map((b) => b.text))
      .toEqual(["Panes", "Leche", "Huevos"]);
  });

  test("problem 257 · the «/» that «Añadir un bloque» puts is never saved: with the menu open the server has the page as it was, and what is chosen with no connection goes once it is back", async ({
    page,
  }) => {
    await openPhone(page, [TEXT("b1", "Pan"), TEXT("b2", "Leche")]);
    await lines(page).first().tap();
    await page.keyboard.press("End");
    await page.keyboard.type("es");
    await key(page, "Añadir un bloque").tap();
    await expect(menu(page)).toBeVisible();
    await expect(lines(page)).toHaveText(["Panes", "/", "Leche"]);
    // Its pause over, the page is saved without it.
    const texts = async () => (await saved(page)).map((b) => b.text);
    await expect.poll(texts).toEqual(["Panes", "Leche"]);
    // What is chosen there is saved as ever, with no connection once it is back.
    const offline = (on: boolean) =>
      page.evaluate((v) => {
        (window as unknown as { __offline: boolean }).__offline = v;
      }, on);
    await offline(true);
    await options(page)
      .filter({ hasText: /^Tarea|^Casilla/ })
      .first()
      .tap();
    await page.keyboard.type("Huevos");
    await expect(toast(page)).toContainText("Sin conexión");
    await offline(false);
    await page.keyboard.type(" y pan");
    await expect.poll(texts).toEqual(["Panes", "Huevos y pan", "Leche"]);
  });

  test("problem 257 · the browser's own Back closes the menu and stays on the page", async ({
    page,
  }) => {
    await inBrowser(page);
    await openPhone(page, [TEXT("b1", "Pan")]);
    await lines(page).first().tap();
    await key(page, "Añadir un bloque").tap();
    await expect(menu(page)).toBeVisible();
    await page.goBack();
    await expect(menu(page)).toHaveCount(0);
    await expect(lines(page)).toHaveText(["Pan"]);
    await expect(page.locator(".doc-title")).toHaveValue("Notas");
  });

  test("problem 257 · a page asked for from the menu and refused by the server leaves the line empty, with no «/»", async ({
    page,
  }) => {
    await openPhone(page, [TEXT("b1", "Pan")]);
    await fault(page, { on: "POST api/pages", status: 500 });
    await lines(page).first().tap();
    await key(page, "Añadir un bloque").tap();
    await expect(menu(page)).toBeVisible();
    await page.keyboard.type("página");
    await options(page)
      .filter({ hasText: /^Página$/ })
      .tap();
    await expect(menu(page)).toHaveCount(0);
    await expect(toast(page)).toBeVisible();
    await expect(lines(page)).toHaveText(["Pan", ""]);
  });

  for (const language of ["es", "en"] as const)
    test(`problem 258 · a list nested, taken out, undone and redone with the finger; the bar fits in 360 px (${language})`, async ({
      page,
    }) => {
      const say = (es: string, en: string) => (language === "es" ? es : en);
      await page.setViewportSize({ width: 360, height: 560 });
      const items = ["Pan", "Leche"].map((text, i) => ({ id: `b${i}`, type: "bullet", text }));
      await openPhone(page, [...items, TEXT("b9", "Fin")], { language }, say("Páginas", "Pages"));
      const fits = async () => {
        for (const b of await bar(page).getByRole("button").all()) {
          const r = await box(b);
          expect(Math.min(r.width, r.height)).toBeGreaterThanOrEqual(40);
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.right).toBeLessThanOrEqual(360);
        }
      };
      const indent = () => saved(page).then((b) => b[1]?.indent);
      const heading = key(page, say("Título", "Heading"));
      const [into, out] = [say("Sangrar", "Indent"), say("Quitar sangría", "Outdent")];
      const [undo, redo] = [say("Deshacer", "Undo"), say("Rehacer", "Redo")];
      await lines(page).nth(2).tap();
      await expect(heading).toBeVisible();
      await expect(key(page, into)).toHaveCount(0);
      await fits();
      await lines(page).nth(1).tap();
      await expect(heading).toHaveCount(0);
      await expect(key(page, out)).toHaveAttribute("aria-disabled", "true");
      await fits();
      await key(page, into).tap();
      await expect.poll(indent).toBe(1);
      // No deeper than one under the line before it.
      await expect(key(page, into)).toHaveAttribute("aria-disabled", "true");
      await key(page, into).tap({ force: true });
      await key(page, undo).tap();
      await expect.poll(indent).toBeUndefined();
      await key(page, redo).tap();
      await expect.poll(indent).toBe(1);
      await expect(key(page, redo)).toHaveAttribute("aria-disabled", "true");
      await key(page, out).tap();
      await expect.poll(indent).toBeUndefined();
      // The keyboard never went, nor the caret.
      await expect(page.locator(".blk.caret .blk-input")).toHaveText("Leche");
      // Any other text, from its block's menu.
      await lines(page).nth(2).tap();
      const nest = async (name: string) => {
        await blocks(page).nth(2).locator(".blk-handle button").tap();
        await page.getByRole("menuitem", { name, exact: true }).tap();
      };
      await nest(into);
      await expect.poll(async () => (await saved(page))[2]?.indent).toBe(1);
      await nest(out);
      await expect.poll(async () => (await saved(page))[2]?.indent).toBeUndefined();
    });

  test("problems 158 and 163 · on the phone, a file from the sheet: asked where it goes once, in a sheet that closed says that it was not kept", async ({
    page,
  }) => {
    await openPhone(page, [TEXT("b1", "Acta")], TWO_PLACES);
    await twoPlaces(page);
    await lines(page).first().tap();
    const choose = async () => {
      await key(page, "Añadir un bloque").tap();
      const chooser = page.waitForEvent("filechooser");
      await options(page)
        .filter({ hasText: /^Archivo$/ })
        .tap();
      await (await chooser).setFiles([file("nota.txt")]);
    };
    await choose();
    const question = page.getByRole("dialog", { name: /Dónde guardo los ficheros/ });
    await expect(question).toHaveCount(1);
    await expect(question.getByRole("button", { name: "Documentos" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(question).toHaveCount(0);
    await expect(toast(page)).toContainText("No se guardó «nota.txt» (sin colección elegida)");
    await toast(page).getByRole("button", { name: "Reintentar" }).tap();
    await question.getByRole("button", { name: "Fotos" }).tap();
    await expect(blocks(page)).toHaveCount(2);
    await expect(blocks(page).nth(1)).toHaveAttribute("data-boni-title", "Archivo: nota.txt");
  });
});
