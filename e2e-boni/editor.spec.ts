import { mkdirSync } from "node:fs";
import { clock, under } from "@boni/pace";
import { expect, type Page, test } from "@playwright/test";
import { elsewhere, emit, inFull, openApp, recorded } from "./fixtures.ts";
import { keysShown, restyled, watchKeys } from "./typing.ts";

/**
 * The page editor as a document (decided 2026-10-30, phase 1 of «Boni: el editor de páginas»; task 2g, its engine):
 * text selected from one block to another as in Google Docs (a drag, Shift+click) and what the keys do to it; whole
 * blocks selected as Notion's (Esc, Shift+arrows past the text, Ctrl+A twice) and what the keys do to them; several
 * lines pasted as blocks; the arrows going from block to block as in a document; a long page opened and typed in.
 */
const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const selected = (page: Page) => page.locator(".blk.selected");
const values = (page: Page) =>
  lines(page).evaluateAll((els) => els.map((e) => e.textContent ?? ""));
/** The text of the block with the caret. */
const caretIn = (page: Page) => page.locator(".blk.caret .blk-input");

/** A new page with its title and these lines, one block each, the caret at the end of the last one. */
async function pageWith(page: Page, texts: string[]) {
  await openApp(page, "/?still", { pages: [] });
  await page.locator(".welcome").getByRole("button", { name: "Nueva página" }).click();
  await page.keyboard.type("Apuntes", { delay: 10 });
  for (const t of texts) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(t, { delay: 10 });
  }
  await expect(lines(page)).toHaveCount(texts.length);
}

/** What a paste of this text in the focused place does (the app reads the event's own data). */
const paste = (page: Page, text: string) => pasteHtml(page, "", text);
/** A paste of what another program copied: its HTML and its plain text. */
const pasteHtml = (page: Page, html: string, text: string) =>
  page.evaluate(
    ([h, t]) => {
      const data = new DataTransfer();
      data.setData("text/plain", t as string);
      if (h) data.setData("text/html", h);
      (document.activeElement ?? document.body).dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    },
    [html, text],
  );

test("whole blocks selected as Notion's: Esc and Shift+arrows; duplicated, moved, deleted, Ctrl+Z", async ({
  page,
}) => {
  await pageWith(page, ["Uno", "Dos", "Tres"]);
  // Esc leaves the text with its block selected; Shift+↑ takes the one above too.
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Shift+ArrowUp");
  await expect(selected(page)).toHaveCount(2);
  await page.screenshot({ path: `${SHOTS}/editor-selection.png` });
  // Ctrl+D: their copies right after them, selected.
  await page.keyboard.press("Control+d");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres", "Dos", "Tres"]);
  await expect(selected(page)).toHaveCount(2);
  // Ctrl+Shift+↑ moves them up past «Tres»; Delete takes them away; Ctrl+Z brings them back.
  await page.keyboard.press("Control+Shift+ArrowUp");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Dos", "Tres", "Tres"]);
  await page.keyboard.press("Delete");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Dos", "Tres", "Tres"]);
  // Tab nests the selected ones; Esc lets go; typing over a selection puts the letter in its place.
  await lines(page).nth(4).click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await expect(page.locator(".blk.selected")).toHaveAttribute("style", /margin-inline-start/);
  await page.keyboard.type("Z");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Dos", "Tres", "Z"]);
});

test("text selected from one block to another (a drag, Shift+click), copied, pasted and typed over; Ctrl+A twice takes every block", async ({
  page,
}) => {
  await pageWith(page, ["Uno", "Dos", "Tres", ""]);
  const box = async (i: number) =>
    (await lines(page).nth(i).boundingBox()) as NonNullable<
      Awaited<ReturnType<ReturnType<typeof lines>["boundingBox"]>>
    >;
  // Pressed before «Uno», released after «Tres»: their text selected, as in a document, no block selected whole.
  const a = await box(0);
  const c = await box(2);
  await page.mouse.move(a.x + 1, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width - 2, c.y + c.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(selected(page)).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString().replace(/\n+/g, "|")))
    .toBe("Uno|Dos|Tres");
  // Ctrl+C copies them as Markdown; pasted into the empty last line they come back as blocks.
  await page.keyboard.press("Control+c");
  await lines(page).nth(3).click();
  await page.keyboard.press("Control+v");
  await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres", "Uno", "Dos", "Tres"]);
  // From «D|os», Shift+click after «Tres», and a letter typed: the text between goes, the two blocks become one.
  await lines(page).nth(1).click();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  const t = await box(2);
  await lines(page)
    .nth(2)
    .click({ modifiers: ["Shift"], position: { x: t.width - 2, y: t.height / 2 } });
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.type("X");
  await expect.poll(() => values(page)).toEqual(["Uno", "DX", "Uno", "Dos", "Tres"]);
  // Ctrl+A in a line selects its text, a second time every block.
  await lines(page).nth(0).click();
  await page.keyboard.press("Control+a");
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Control+a");
  await expect(selected(page)).toHaveCount(5);
});

test("several lines pasted become blocks (Markdown read); the arrows go from block to block as in a document", async ({
  page,
}) => {
  await pageWith(page, ["Antes y después"]);
  // The caret after «Antes»: what is pasted goes between, the rest of the line after it.
  await lines(page).nth(0).click();
  await page.keyboard.press("Home");
  for (let i = 0; i < "Antes".length; i++) await page.keyboard.press("ArrowRight");
  await paste(page, " de\n## Un título\n- una cosa\n- otra");
  await expect
    .poll(() => values(page))
    .toEqual(["Antes de", "Un título", "una cosa", "otra y después"]);
  await expect(page.locator(".blk-h2")).toHaveCount(1);
  await expect(page.locator(".blk-bullet")).toHaveCount(2);
  // ↑ from the first line of a block goes to the block above; → at its end to the next one.
  await lines(page).nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(caretIn(page)).toHaveText("Un título");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowRight");
  await expect(caretIn(page)).toHaveText("una cosa");
  await page.keyboard.press("ArrowLeft");
  await expect(caretIn(page)).toHaveText("Un título");
  // Delete at a block's end brings the next one up into it.
  await page.keyboard.press("End");
  await page.keyboard.press("Delete");
  await expect
    .poll(() => values(page))
    .toEqual(["Antes de", "Un títulouna cosa", "otra y después"]);
});

/** «Rayuela» opened from its collection's table: when it was clicked. */
async function openRayuela(
  page: Page,
  body?: string,
  more: Parameters<typeof openApp>[2] = {},
): Promise<number> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", body === undefined ? more : { ...more, rayuelaBody: body });
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  const row = page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true });
  await expect(row).toBeVisible();
  const clicked = clock();
  await row.click();
  return clicked;
}

test("a note opened, its text clicked, walked with the arrows and selected, then left, is not written (D-66); one letter writes it once, and leaving it sends it then", async ({
  page,
}) => {
  // As an Obsidian vault leaves them: what the editor would write otherwise (spaces, «*», a loose list).
  const body =
    "#  Notas   \n\n* uno\n*  dos\n\nTexto con  dos espacios\ny un salto.\n\n\n| a | b |\n|---|---|\n";
  await openRayuela(page, body);
  const text = page.locator(".row-doc .blk-input");
  await expect(text.first()).toHaveText("Notas");
  await text.nth(1).click();
  for (const key of [
    "ArrowDown",
    "ArrowDown",
    "End",
    "Shift+ArrowUp",
    "ArrowRight",
    "Home",
    "Escape",
    "Escape",
  ])
    await page.keyboard.press(key);
  await page.locator(".row-doc .doc-title").click();
  await page.waitForTimeout(900);
  const writes = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1"));
  expect(await writes()).toEqual([]);
  // A letter typed: the note is written once, with its other lines as they were.
  await text.nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.type("s");
  await expect.poll(async () => (await writes()).length, { timeout: 3000 }).toBe(1);
  const sent = await page.evaluate(() =>
    ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
      b.startsWith("PUT api/data/rows/r1"),
    ),
  );
  expect(sent.at(-1)).toContain(JSON.stringify(body.replace("* uno", "* unos")).slice(1, -1));
  // Left for the title, the text is saved then, not when the timer would have sent it.
  await page.keyboard.type("x");
  await page.locator(".row-doc .doc-title").click();
  await expect.poll(async () => (await writes()).length, { timeout: 400 }).toBe(2);
});

test("task 223 · a block deleted in a note comes back with «Deshacer» with what was written since kept, also once another page is open", async ({
  page,
}) => {
  await openRayuela(page, "Uno\n\nDos\n\nTres");
  const text = page.locator(".row-doc .blk-input");
  const toast = page.locator(".toast");
  const remove = async () => {
    const dos = page.locator(".row-doc .blk").nth(1);
    await dos.hover();
    await dos.getByRole("button", { name: /^Mover o modificar/ }).click();
    await page.getByRole("menuitem", { name: "Borrar", exact: true }).click();
    await expect(toast).toContainText("Bloque borrado");
  };
  await expect(text).toHaveText(["Uno", "Dos", "Tres"]);
  await remove();
  await page.keyboard.type(" más");
  await expect(text).toHaveText(["Uno más", "Tres"]);
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(text).toHaveText(["Uno más", "Dos", "Tres"]);
  await remove();
  await page.keyboard.type(" aún");
  await expect(text).toHaveText(["Uno más aún", "Tres"]);
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Gastos", exact: true })
    .click();
  await expect(page.locator(".doc-title")).toHaveValue("Gastos");
  await toast.getByRole("button", { name: "Deshacer" }).click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  await expect(text).toHaveText(["Uno más aún", "Dos", "Tres"]);
});

/** What a line shows a person: its words without the marks hidden around them. */
const seen = (line: ReturnType<Page["locator"]>) =>
  line.evaluate((e) => {
    const copy = e.cloneNode(true) as HTMLElement;
    for (const m of copy.querySelectorAll(".md-hide")) m.remove();
    return copy.textContent ?? "";
  });
/** The words of the first line from `from`, `n` letters long, selected with the keys. */
async function selectIn(page: Page, line: ReturnType<Page["locator"]>, from: number, n: number) {
  await line.click();
  await page.keyboard.press("Home");
  for (let i = 0; i < from; i++) await page.keyboard.press("ArrowRight");
  for (let i = 0; i < n; i++) await page.keyboard.press("Shift+ArrowRight");
}
const bar = (page: Page) => page.getByRole("toolbar", { name: "Formato" });

test("inline formats (task 2f): typed Markdown painted, its marks shown only at the caret; Ctrl+B, Ctrl+I, Ctrl+Shift+X and a backtick put them on and off, each one step of Undo; the menu shows them pressed", async ({
  page,
}) => {
  await pageWith(page, ["Una idea suelta"]);
  const line = lines(page).first();
  // Typed as Markdown: painted, the marks there while the caret is in it, hidden once it leaves.
  await page.keyboard.type(" y **negrita**", { delay: 10 });
  await expect(line.locator(".md-strong")).toHaveText("negrita");
  await expect(line.locator(".md-mark:not(.md-hide)")).toHaveCount(2);
  await page.keyboard.press("Home");
  await expect(line.locator(".md-mark.md-hide")).toHaveCount(2);
  expect(await seen(line)).toBe("Una idea suelta y negrita");
  // A selection: Ctrl+B on and off, the selection kept; the menu shows it pressed.
  await selectIn(page, line, 4, 4);
  await expect(bar(page)).toBeVisible();
  await expect(bar(page).getByRole("button", { name: "Negrita" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await page.keyboard.press("Control+b");
  await expect.poll(() => values(page)).toEqual(["Una **idea** suelta y **negrita**"]);
  await expect(bar(page).getByRole("button", { name: "Negrita" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Control+b");
  await expect.poll(() => values(page)).toEqual(["Una idea suelta y **negrita**"]);
  // Each a step of Undo of its own, and Redo brings it back.
  await page.keyboard.press("Control+i");
  await expect.poll(() => values(page)).toEqual(["Una *idea* suelta y **negrita**"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Una idea suelta y **negrita**"]);
  await page.keyboard.press("Control+y");
  await expect.poll(() => values(page)).toEqual(["Una *idea* suelta y **negrita**"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Una idea suelta y **negrita**"]);
  // Strikethrough by its keys; code by a backtick over the words; the menu's buttons the same.
  await selectIn(page, line, 4, 4);
  await page.keyboard.press("Control+Shift+x");
  await expect.poll(() => values(page)).toEqual(["Una ~~idea~~ suelta y **negrita**"]);
  await page.keyboard.press("Control+Shift+x");
  await selectIn(page, line, 9, 6);
  await page.keyboard.type("`");
  await expect.poll(() => values(page)).toEqual(["Una idea `suelta` y **negrita**"]);
  await expect(line.locator(".md-code")).toHaveText("suelta");
  // The menu's buttons over a selection: the test after this one.
  await selectIn(page, line, 4, 4);
  await expect(bar(page).getByRole("button", { name: "Cursiva" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/editor-format.png` });
  // With no selection: the marks to type between; inside a format, the format off.
  await page.keyboard.press("End");
  await page.keyboard.type(" ", { delay: 10 });
  await page.keyboard.press("Control+b");
  await page.keyboard.type("más", { delay: 10 });
  await expect.poll(() => values(page)).toEqual(["Una idea `suelta` y **negrita** **más**"]);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Control+b");
  await expect.poll(() => values(page)).toEqual(["Una idea `suelta` y **negrita** más"]);
  // Across two blocks, each block's words; the second time, off in both.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Otra línea", { delay: 10 });
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
  await page.keyboard.press("Control+i");
  await expect
    .poll(() => values(page))
    .toEqual(["Una idea `suelta` y **negrita** más", "*Otra línea*"]);
});

/**
 * The browser's `selectionchange` held back until `release` (what a loaded machine does at times): a selection a key
 * moves is then only on the screen, as it is for the engine between the key and that event.
 */
const holdSelection = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __release?: () => void };
    const stop = (e: Event) => e.stopImmediatePropagation();
    document.addEventListener("selectionchange", stop, true);
    w.__release = () => document.removeEventListener("selectionchange", stop, true);
  });
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as { __release?: () => void }).__release?.());

// Task 117: the menu's «Cursiva» once formatted «ide» of «idea» in main's CI (three runs of four, 2026-11-13). The
// arrows pressed right after the click in the line moved the screen's selection; the repaint when the pointer lifted
// (a timer) wrote the engine's selection, a key behind, back over it. Every update of the editor's own reads the
// screen first now, and so does a press on the menu.
test("the menu's Cursiva over a selection puts it on and off, the text keeping the focus; a key right after a click is never undone (tasks 2f, 117)", async ({
  page,
}) => {
  await pageWith(page, ["Una idea `suelta` y **negrita**"]);
  const line = lines(page).first();
  // A click into a format: its marks stay hidden while the pointer is down and are drawn when it lifts. A selection a
  // key moved before the engine read it stays through that repaint.
  await page.keyboard.press("Home");
  await expect(line.locator(".md-mark:not(.md-hide)")).toHaveCount(0);
  const [moved, kept] = await line.evaluate(async (el) => {
    const run = el.closest(".doc-run") as HTMLElement;
    const sel = document.getSelection() as Selection;
    const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
    run.dispatchEvent(new PointerEvent("pointerdown", { button: 0, bubbles: true }));
    // Where the press put the caret, read by the engine as it is after a click.
    const code = el.querySelector(".md-code")?.firstChild as Node;
    sel.collapse(code, 2);
    await tick(30);
    // The pointer lifts; a key moves the selection before the engine has its event.
    const stop = (e: Event) => e.stopImmediatePropagation();
    document.addEventListener("selectionchange", stop, true);
    window.dispatchEvent(new PointerEvent("pointerup", { button: 0 }));
    for (let i = 0; i < 2; i++) sel.modify("extend", "forward", "character");
    const moved = sel.toString();
    await tick(50);
    document.removeEventListener("selectionchange", stop, true);
    return [moved, sel.toString()];
  });
  expect(moved).toHaveLength(2);
  expect(kept).toBe(moved);
  await expect(line.locator(".md-mark:not(.md-hide)")).toHaveCount(2);
  // The menu formats what the screen has selected, even the key the engine has not read yet.
  await selectIn(page, line, 4, 3);
  await expect(bar(page).getByRole("button", { name: "Cursiva" })).toBeVisible();
  await holdSelection(page);
  await page.keyboard.press("Shift+ArrowRight");
  await bar(page).getByRole("button", { name: "Cursiva" }).click();
  await release(page);
  await expect.poll(() => values(page)).toEqual(["Una *idea* `suelta` y **negrita**"]);
  await expect(page.locator(".doc-blocks .doc-run")).toBeFocused();
  await bar(page).getByRole("button", { name: "Cursiva" }).click();
  await expect.poll(() => values(page)).toEqual(["Una idea `suelta` y **negrita**"]);
  // One step of Undo brings it back, as by its keys.
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Una *idea* `suelta` y **negrita**"]);
});

test("links (task 2f): Ctrl+K on words, an address pasted over them; the caret in one shows it to open, change or take off; Ctrl+K elsewhere is the search; HTML pasted is plain text", async ({
  page,
}) => {
  await pageWith(page, ["Mira esta web hoy"]);
  const line = lines(page).first();
  await selectIn(page, line, 5, 8);
  await page.keyboard.press("Control+k");
  const field = bar(page).getByRole("textbox", { name: "Dirección del enlace" });
  await expect(field).toBeFocused();
  await expect(page.locator(".find-box")).toHaveCount(0);
  // Not an address: said, and nothing written.
  await field.fill("palabra");
  await field.press("Enter");
  await expect(bar(page).getByRole("alert")).toHaveText("No es una dirección");
  await field.fill("example.com/a");
  await field.press("Enter");
  await expect.poll(() => values(page)).toEqual(["Mira [esta web](https://example.com/a) hoy"]);
  await expect(line.locator(".md-link")).toHaveText("esta web");
  // The caret in it: its address as text, to open, change or take off.
  await expect(bar(page).locator(".fmt-url")).toHaveText("https://example.com/a");
  await bar(page).getByRole("button", { name: "Cambiar" }).click();
  await expect(field).toHaveValue("https://example.com/a");
  await field.fill("https://example.org/b");
  await field.press("Enter");
  await expect.poll(() => values(page)).toEqual(["Mira [esta web](https://example.org/b) hoy"]);
  await bar(page).getByRole("button", { name: "Quitar" }).click();
  await expect.poll(() => values(page)).toEqual(["Mira esta web hoy"]);
  // An address pasted over words makes them its link; one step of Undo takes it off.
  await selectIn(page, line, 5, 4);
  await paste(page, "https://example.com/x");
  await expect.poll(() => values(page)).toEqual(["Mira [esta](https://example.com/x) web hoy"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Mira esta web hoy"]);
  // With the caret in plain words Ctrl+K is the search, as everywhere.
  await page.keyboard.press("End");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".find-box")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".find-box")).toHaveCount(0);
  // What another app copied with format comes in as its Markdown, and its HTML is never painted (task 238).
  await line.click();
  await page.keyboard.press("End");
  await pasteHtml(
    page,
    '<b>negrita</b> <a href="https://example.com">enlace</a><img src="x" onerror="window.__ran = 1">',
    " negrita enlace",
  );
  await expect
    .poll(() => values(page))
    .toEqual(["Mira esta web hoy **negrita** [enlace](https://example.com)"]);
  await expect(line.locator("b, a, img")).toHaveCount(0);
  expect(await page.evaluate(() => "__ran" in window)).toBe(false);
});

test("a note with every format, opened, clicked, selected and left, is not written (D-66); a format put on writes the same bytes with its marks", async ({
  page,
}) => {
  const body =
    "Texto con __negrita__, _cursiva_, ~~tachado~~, `código` y [enlace](<https://example.com/a b>).\n\n" +
    "***Las dos*** y [[Nota enlazada|alias]] y https://example.com/x.\n";
  await openRayuela(page, body);
  // In full, its first paragraph is one line: beside the table it wraps, and Home goes to the start of the line pressed.
  await inFull(page);
  const text = page.locator(".row-doc .blk-input");
  await expect(text.first().locator(".md-strong")).toHaveText("negrita");
  expect(await seen(text.nth(1))).toBe("Las dos y alias y https://example.com/x.");
  await selectIn(page, text.first(), 10, 12);
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.locator(".row-doc .doc-title").click();
  await page.waitForTimeout(900);
  const writes = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/data/rows/r1"));
  expect(await writes()).toEqual([]);
  // «Texto» made bold: written once, everything else as it was.
  await selectIn(page, text.first(), 0, 5);
  await page.keyboard.press("Control+b");
  await expect.poll(async () => (await writes()).length, { timeout: 3000 }).toBe(1);
  const sent = await page.evaluate(() =>
    ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
      b.startsWith("PUT api/data/rows/r1"),
    ),
  );
  expect(sent.at(-1)).toContain(JSON.stringify(body.replace("Texto", "**Texto**")).slice(1, -1));
});

test("a mention [[Título]] opens what it names (task 110, D-71): Ctrl+click as on a link; none or several said in place, several chosen there; typing in it never opens; the note not written", async ({
  page,
}) => {
  const body = "Ver [[Ficciones]], [[Nada de esto]] y [[pedro páramo|el otro]].\n";
  await openRayuela(page, body, {
    titled: [
      {
        id: "x1",
        type: "t_lecturas",
        collection: "Lecturas",
        title: "Pedro Páramo",
        updated: Date.UTC(2026, 9, 2, 9),
      },
    ],
  });
  const text = page.locator(".row-doc .blk-input").first();
  const mention = (name: string) => text.locator(".md-mention", { hasText: name });
  await expect(text.locator(".md-mention")).toHaveText(["Ficciones", "Nada de esto", "el otro"]);
  const asked = async () =>
    (await recorded(page)).requests.filter((r) => r.startsWith("GET api/data/titled"));
  // A plain click puts the caret in it: its title shown, to open; nothing asked yet.
  await mention("Nada de esto").click();
  await expect(bar(page).locator(".fmt-url")).toHaveText("Nada de esto");
  await expect(bar(page).getByRole("button", { name: "Abrir" })).toBeVisible();
  expect(await asked()).toEqual([]);
  // Ctrl+click: none of that title, said in place; the title asked escaped strictly (the apps' allowed paths).
  await mention("Nada de esto").click({ modifiers: ["Control"] });
  await expect(bar(page).getByRole("status")).toHaveText("No existe");
  expect(await asked()).toEqual(["GET api/data/titled?title=Nada%20de%20esto"]);
  // Two of that title (case aside): both offered, each with its collection; nothing opened.
  await mention("el otro").click({ modifiers: ["Control"] });
  const choices = bar(page).getByRole("list", { name: "2 con este título" });
  await expect(choices.getByRole("button")).toHaveCount(2);
  await expect(choices.getByRole("button").first()).toContainText("Libros");
  await expect(choices.getByRole("button").nth(1)).toContainText("Lecturas");
  await page.screenshot({ path: `${SHOTS}/editor-mention-many.png` });
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  // Typing inside a mention edits it and never opens anything.
  const before = (await asked()).length;
  await mention("Ficciones").click();
  await page.keyboard.type("x", { delay: 60 });
  await page.keyboard.press("Backspace");
  await page.waitForTimeout(400);
  expect((await asked()).length).toBe(before);
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  // Its text as it was: whatever is written of it is the same bytes (D-66).
  await page.waitForTimeout(900);
  const sent = await page.evaluate(() =>
    ((window as unknown as { __bodies?: string[] }).__bodies ?? []).filter((b) =>
      b.startsWith("PUT api/data/rows/r1"),
    ),
  );
  for (const b of sent) expect(b).toContain(JSON.stringify(body).slice(1, -1));
  // One of them chosen: that one opens.
  await mention("el otro").click({ modifiers: ["Control"] });
  await choices.getByRole("button", { name: /Libros/ }).click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Pedro Páramo");
  // One of that title: Ctrl+click opens it.
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Libros", exact: true })
    .click();
  await page
    .locator(".db-table")
    .getByRole("button", { name: "Título: Rayuela", exact: true })
    .click();
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Rayuela");
  await mention("Ficciones").click({ modifiers: ["Control"] });
  await expect(page.locator(".row-doc .doc-title")).toHaveValue("Ficciones");
});

/** Twenty letters typed at the end of this line, each shown before the next one is pressed, and how long each took. */
async function typeTimed(page: Page, at: ReturnType<Page["locator"]>) {
  await at.scrollIntoViewIfNeeded();
  await at.click();
  await page.keyboard.press("End");
  await watchKeys(page);
  // Plain letters: one that is not on the keyboard's layout goes in with no key, and is not timed.
  const word = "ahora escribo algo x";
  let shown = "";
  for (const ch of word) {
    shown += ch;
    await page.keyboard.type(ch);
    await expect(at).toHaveText(new RegExp(`${shown}$`));
  }
  return keysShown(page, word.length);
}

test("T-11 · a key pressed before the letters is not timed as one of them, however late it is drawn", async ({
  page,
}) => {
  await page.setContent('<input aria-label="Texto">');
  const field = page.getByLabel("Texto");
  // What the key before the letters still has to draw holds the page for 400 ms.
  await field.evaluate((el) =>
    el.addEventListener("keydown", (e) => {
      if ((e as KeyboardEvent).key !== "End") return;
      requestAnimationFrame(() => {
        const until = Date.now() + 400;
        while (Date.now() < until);
      });
    }),
  );
  await field.focus();
  await page.keyboard.press("End");
  await watchKeys(page);
  await page.keyboard.type("abc", { delay: 50 });
  await expect(field).toHaveValue("abc");
  const { each, worst } = await keysShown(page, 3);
  expect(each.length).toBeLessThanOrEqual(3);
  expect(worst).toBeLessThan(400);
});

/**
 * His volume (A-15): a page as long as a page may be (a thousand blocks, PAGE_LIMITS) and a note of three thousand
 * paragraphs, as a long journal, open at once and take typing with no lag. Timed here, in CI, with room for a slow
 * machine (on a laptop: a thousand blocks ≈ 25 ms a letter, three thousand paragraphs ≈ 40 ms; a short note ≈ 16).
 */
test("a page of a thousand blocks opens and is typed in without lag (A-15)", async ({ page }) => {
  const blocks = Array.from({ length: 1000 }, (_, i) =>
    i % 50 === 0
      ? { id: `b${i}`, type: "heading", level: 2, text: `Día ${i / 50 + 1}` }
      : i % 7 === 0
        ? { id: `b${i}`, type: "bullet", text: `Una cosa que pasó, la número ${i}` }
        : {
            id: `b${i}`,
            type: "text",
            text: `Párrafo ${i}: lo que se **escribió** aquel día, con \`sus\` *detalles*.`,
          },
  );
  await openApp(page, "/?still", {
    pages: [{ id: "diario", title: "Diario", spec: { version: 1, blocks } }],
  });
  const started = clock();
  await page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Diario", exact: true })
    .click();
  await expect(lines(page)).toHaveCount(1000, { timeout: 15000 });
  const opened = clock() - started;
  const { usual, worst, each } = await typeTimed(page, lines(page).nth(501));
  console.info(
    `1000 blocks: opened in ${opened} ms; a letter shown ${usual} ms after its key (at worst ${worst}; each: ${each.join(" ")})`,
  );
  under(opened, 4000, "clock", "opening 1000 blocks");
  under(usual, 100, "clock", "the usual letter");
  under(worst, 250, "clock", "the worst letter");
});

test("a note of three thousand paragraphs opens and is typed in without lag (A-15)", async ({
  page,
}) => {
  const paragraphs = Array.from({ length: 3000 }, (_, i) =>
    i % 50 === 0
      ? `## Día ${i / 50 + 1}`
      : i % 7 === 0
        ? `- Una cosa que pasó, la número ${i}`
        : `Párrafo ${i}: lo que se **escribió** de [[Ficciones]], con [sus](https://example.com) *detalles*.`,
  );
  const started = await openRayuela(page, `${paragraphs.join("\n\n")}\n`, { changes: true });
  const text = page.locator(".row-doc .blk-input");
  await expect(text).toHaveCount(3000, { timeout: 15000 });
  const opened = clock() - started;
  await inFull(page);
  // What thousands of mentions name is renamed: they show its name of now (task 341).
  await elsewhere(page, "PUT", "api/data/rows/r2", { values: { f_titulo: "Cuentos" } });
  await expect(text.nth(2999).locator(".md-mention")).toHaveText("Cuentos", { timeout: 15000 });
  const { usual, worst, each } = await typeTimed(page, text.nth(1501));
  console.info(
    `3000 paragraphs: opened in ${opened} ms; a letter shown ${usual} ms after its key (at worst ${worst}; each: ${each.join(" ")})`,
  );
  under(opened, 6000, "clock", "opening 3000 paragraphs");
  under(usual, 100, "clock", "the usual letter");
  under(worst, 250, "clock", "the worst letter");
});

test("D-160 · the caret going into a mention and out of it works out the style of what changes, not of the whole note", async ({
  page,
}) => {
  const paragraphs = Array.from(
    { length: 400 },
    (_, i) => `Párrafo ${i}, con [[Ficciones]] y más.`,
  );
  await openRayuela(page, `${paragraphs.join("\n\n")}\n`, { changes: true });
  const text = page.locator(".row-doc .blk-input");
  await expect(text).toHaveCount(400);
  // Renamed, a mention shows its name of now, and as written with the caret in it: its elements come and go.
  await elsewhere(page, "PUT", "api/data/rows/r2", { values: { f_titulo: "Cuentos" } });
  const at = text.nth(5);
  await expect(at.locator(".md-mention")).toHaveText("Cuentos", { timeout: 15000 });
  await text.nth(3).click();
  const all = await page.locator(".row-doc *").count();
  expect(all).toBeGreaterThan(3000);
  const most = await restyled(page, async () => {
    await at.locator(".md-mention").click();
    await expect(at).toContainText("[[Ficciones]]");
    await expect(at.locator(".md-mention.ProseMirror-widget")).toHaveCount(0);
    await page.keyboard.press("End");
    await expect(at.locator(".md-mention")).toHaveText("Cuentos");
  });
  expect(most, `elements restyled at once, of ${all} in the note`).toBeGreaterThan(0);
  expect(most, `elements restyled at once, of ${all} in the note`).toBeLessThan(all / 10);
});

/** What has the focus, in words: its name for assistive technology, or its class. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute("aria-label") ?? el?.className ?? "";
  });
const nested = (page: Page) =>
  page
    .locator(".blk")
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).style.marginInlineStart));

test("the keyboard leaves the text (213, 53): Tab nests while writing and with blocks selected; after a second Esc, Tab goes on past the text and Shift+Tab before it", async ({
  page,
}) => {
  await pageWith(page, ["Uno", "Dos", "Tres"]);
  await page.keyboard.press("Tab");
  await expect.poll(() => nested(page)).toEqual(["", "", "26px"]);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => nested(page)).toEqual(["", "", ""]);
  // Its block selected, Tab still nests it and the focus stays.
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Tab");
  await expect.poll(() => nested(page)).toEqual(["", "", "26px"]);
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => nested(page)).toEqual(["", "", ""]);
  await expect(selected(page)).toHaveCount(1);
  // Let go: Tab to what comes after the text, with nothing changed in it nor left behind.
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect.poll(() => focused(page)).toBe("Escribir al final de la página");
  expect(await nested(page)).toEqual(["", "", ""]);
  await expect(page.locator(".doc-blocks > span")).toHaveCount(0);
  // Back in the text, from its middle: Shift+Tab to what comes before it, the page's name.
  await lines(page).nth(1).click();
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(".doc-title")).toBeFocused();
  expect(await values(page)).toEqual(["Uno", "Dos", "Tres"]);
});

test("the keyboard leaves the text (213, 53), with other blocks among it: Tab goes to the next one's controls, never over them, in English too", async ({
  page,
}) => {
  await openApp(page, "/?still", {
    language: "en",
    pages: [
      {
        id: "p1",
        title: "Notes",
        spec: {
          version: 1,
          blocks: [
            { id: "b1", type: "text", text: "Before" },
            { id: "b2", type: "action", screen: "capture-expense", label: "Expense" },
            { id: "b3", type: "text", text: "After" },
          ],
        },
      },
    ],
  });
  await lines(page).first().click();
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  const at = () =>
    page.evaluate(
      () => document.activeElement?.closest<HTMLElement>("[data-block]")?.dataset.block ?? "",
    );
  await expect.poll(at).toBe("b2");
  // The last run's Tab goes past the page's blocks.
  await lines(page).last().click();
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await page.keyboard.press("Tab");
  await expect(page.locator(".doc-tail")).toBeFocused();
});

/** A page of two lines, kept as the server keeps it across tabs and reloads (task 209). */
const NOTES = {
  id: "apuntes",
  title: "Apuntes",
  spec: {
    version: 1 as const,
    blocks: [
      { id: "k3m9x2qa", type: "text", text: "Primera línea" },
      { id: "w7p4n8zd", type: "text", text: "Segunda línea" },
    ],
  },
};

/** The page above, opened from the sidebar. */
const clickNotes = (page: Page) =>
  page
    .locator(".sidebar")
    .getByRole("list", { name: "Páginas" })
    .getByRole("button", { name: "Apuntes", exact: true })
    .click();

/** The app with the page above, opened. `slowMs`: how long the server takes to give it. */
async function openNotes(page: Page, slowMs?: number) {
  await openApp(page, "/?still", {
    pages: [NOTES],
    sharedPages: true,
    ...(slowMs ? { slow: { path: "api/pages/apuntes", ms: slowMs, method: "GET" } } : {}),
  });
  await clickNotes(page);
  const timeout = 5000 + (slowMs ?? 0);
  await expect(page.locator(".doc-title")).toHaveValue("Apuntes", { timeout });
  await expect(lines(page)).toHaveCount(2);
}

/** What the server keeps of the page: its lines (one server for the tabs of a context). */
const onServer = (page: Page) =>
  page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem("boni-e2e-pages") ?? "[]") as {
      id: string;
      spec: { blocks: { text?: string }[] };
    }[];
    return list.find((p) => p.id === "apuntes")?.spec.blocks.map((b) => b.text) ?? null;
  });

/** Text typed at the end of one line, at a person's pace. */
async function typeAtEnd(page: Page, line: number, text: string) {
  await page.bringToFront();
  await lines(page).nth(line).click();
  await page.keyboard.press("End");
  await page.keyboard.type(text, { delay: 10 });
}

const puts = async (page: Page) =>
  (await recorded(page)).requests.filter((r) => r.startsWith("PUT api/pages/apuntes "));

test("a text past its limit stays as written, said not saved with its block marked, and saves once shortened (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  const over = 5000 - "Primera línea".length + 1;
  await page.keyboard.insertText("a".repeat(over));
  // Not sent (the server would refuse it, and its copy came back over what was written): said, and where.
  await expect(page.locator(".doc-unsaved")).toHaveText(
    "Sin guardar: un texto pasa de 5000 caracteres",
  );
  await expect(page.locator(".blk.over-limit .blk-over")).toHaveText("5001 de 5000");
  await expect(lines(page).first()).toHaveText(`Primera línea${"a".repeat(over)}`);
  expect(await puts(page)).toEqual([]);
  // One character less: it goes, and the state goes with it.
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await puts(page)).length).toBe(1);
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect(page.locator(".blk.over-limit")).toHaveCount(0);
  await page.reload();
  await clickNotes(page);
  await expect(lines(page).first()).toHaveText(`Primera línea${"a".repeat(over - 1)}`);
});

test("a paragraph of 300 characters made a heading is kept, said over a heading's limit, and saves once shortened (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("a".repeat(300 - "Primera línea".length));
  await expect.poll(async () => (await puts(page)).length).toBe(1);
  // The paragraph takes several lines on the screen: `Home` alone would stay in the last one.
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("## ");
  await expect(page.locator(".blk.over-limit .blk-over")).toHaveText("300 de 200");
  await expect(page.locator(".doc-unsaved")).toContainText("Sin guardar");
  await expect(lines(page).first()).toHaveText(/^Primera líneaa{287}$/);
  expect(await puts(page)).toHaveLength(1);
  for (let i = 0; i < 100; i++) await page.keyboard.press("Delete");
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect.poll(async () => (await onServer(page))[0]).toMatch(/^a{200}$/);
});

test("a text over its limit in an open tab is not taken by another one opened meanwhile (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.insertText("a".repeat(5001 - "Primera línea".length));
  await expect(page.locator(".doc-unsaved")).toContainText("Sin guardar");
  // The first tab, hidden now, says it is still there: its text is its own to send.
  const other = await page.context().newPage();
  await openNotes(other);
  expect(await values(other)).toEqual(["Primera línea", "Segunda línea"]);
  await expect(other.locator(".doc-unsaved")).toHaveCount(0);
  await page.bringToFront();
  await page.keyboard.press("Backspace");
  await expect.poll(async () => (await onServer(page))?.[0]?.length).toBe(5000);
  await expect(page.getByText("Página combinada con otros cambios")).toHaveCount(0);
});

test("the same page edited in two tabs keeps both: the later save merges with the earlier by block (task 209)", async ({
  page,
}) => {
  const other = await page.context().newPage();
  await openNotes(page);
  await openNotes(other);
  // One tab writes the first line and saves.
  await page.bringToFront();
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de aquí", { delay: 10 });
  await expect.poll(async () => (await puts(page)).length).toBe(1);
  // The other, opened before that save, writes the second: its save is made on the older version, so it merges.
  await other.bringToFront();
  await lines(other).nth(1).click();
  await other.keyboard.press("End");
  await other.keyboard.type(" de allí", { delay: 10 });
  await expect(other.getByText("Página combinada con otros cambios")).toBeVisible();
  await expect
    .poll(() => values(other))
    .toEqual(["Primera línea de aquí", "Segunda línea de allí"]);
  // Both are on the server: each tab, reloaded, has both lines.
  for (const tab of [page, other]) {
    await tab.reload();
    await clickNotes(tab);
    await expect
      .poll(() => values(tab))
      .toEqual(["Primera línea de aquí", "Segunda línea de allí"]);
  }
});

test("Ctrl+Z after a merge never takes the other window's text off the server; what is typed after it is undone alone (task 209)", async ({
  page,
}) => {
  const other = await page.context().newPage();
  await openNotes(page);
  await openNotes(other);
  await typeAtEnd(other, 1, " de allí");
  await expect.poll(() => onServer(page)).toEqual(["Primera línea", "Segunda línea de allí"]);
  await typeAtEnd(page, 0, " de aquí");
  await expect(page.getByText("Página combinada con otros cambios")).toBeVisible();
  const both = ["Primera línea de aquí", "Segunda línea de allí"];
  await expect.poll(() => values(page)).toEqual(both);
  // The steps from before the merge know nothing of the other window's line: they are gone.
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+z");
  expect(await values(page)).toEqual(both);
  // Going on where the caret was, at once: one step of its own, and Undo takes that alone.
  await page.keyboard.type(" y más", { delay: 10 });
  await expect
    .poll(() => onServer(page))
    .toEqual(["Primera línea de aquí y más", "Segunda línea de allí"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(both);
  await expect.poll(() => onServer(page)).toEqual(both);
});

test("Ctrl+Z on a page opened again after another window changed it does not take that change off the server (task 209)", async ({
  page,
}) => {
  const other = await page.context().newPage();
  await openNotes(page);
  await openNotes(other);
  await typeAtEnd(page, 0, " de aquí");
  await expect.poll(() => onServer(page)).toEqual(["Primera línea de aquí", "Segunda línea"]);
  await other.bringToFront();
  await clickNotes(other);
  await expect.poll(() => values(other)).toEqual(["Primera línea de aquí", "Segunda línea"]);
  await typeAtEnd(other, 1, " de allí");
  const both = ["Primera línea de aquí", "Segunda línea de allí"];
  await expect.poll(() => onServer(page)).toEqual(both);
  // Opened again, it shows the other window's line; its steps are from before it.
  await page.bringToFront();
  await clickNotes(page);
  await expect.poll(() => values(page)).toEqual(both);
  await lines(page).first().click();
  await page.keyboard.press("Control+z");
  await page.keyboard.press("End");
  await page.keyboard.type(".", { delay: 10 });
  await expect
    .poll(() => onServer(page))
    .toEqual(["Primera línea de aquí.", "Segunda línea de allí"]);
});

test("typed while the page is read again and another window changed it: both stay (task 209)", async ({
  page,
}) => {
  const other = await page.context().newPage();
  await openNotes(page, 400);
  await openNotes(other);
  await typeAtEnd(other, 1, " de allí");
  await expect.poll(() => onServer(page)).toEqual(["Primera línea", "Segunda línea de allí"]);
  // The page is asked for again (as after a reconnection), and its answer comes in the middle of the writing.
  await page.bringToFront();
  await clickNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de aquí", { delay: 100 });
  const both = ["Primera línea de aquí", "Segunda línea de allí"];
  await expect.poll(() => onServer(page)).toEqual(both);
  await expect.poll(() => values(page)).toEqual(both);
});

test("typed and saved while the page is read again: the older copy that comes after does not take it off the screen (task 209)", async ({
  page,
}) => {
  // Long enough for a save on a loaded machine to be answered first.
  await openNotes(page, 8000);
  const read = async (what: "requests" | "answered") =>
    (await recorded(page))[what].filter((r) => r === "GET api/pages/apuntes").length;
  const asked = await read("requests");
  await expect.poll(() => read("answered"), { timeout: 20_000 }).toBe(asked);
  await clickNotes(page);
  await expect.poll(() => read("requests")).toBe(asked + 1);
  await typeAtEnd(page, 0, " de aquí");
  const mine = ["Primera línea de aquí", "Segunda línea"];
  await expect.poll(() => onServer(page)).toEqual(mine);
  // The copy asked for before the save comes now; going on from it makes no merge with this window's own text.
  expect(await read("answered")).toBe(asked);
  await expect.poll(() => read("answered"), { timeout: 20_000 }).toBe(asked + 1);
  await typeAtEnd(page, 0, " y más");
  await expect.poll(() => onServer(page)).toEqual(["Primera línea de aquí y más", "Segunda línea"]);
  await expect.poll(() => values(page)).toEqual(["Primera línea de aquí y más", "Segunda línea"]);
  await expect(page.getByText("Página combinada con otros cambios")).toHaveCount(0);
});

test("typed on the device's copy as the app opens, before the server's comes, when another window changed the page: both stay (task 209)", async ({
  page,
}) => {
  const other = await page.context().newPage();
  await openNotes(page, 1500);
  await openNotes(other);
  await typeAtEnd(other, 1, " de allí");
  await expect.poll(() => onServer(page)).toEqual(["Primera línea", "Segunda línea de allí"]);
  await page.bringToFront();
  await page.reload();
  // The window opens on the last page as this device has it: the other window's line is not in it yet.
  await expect.poll(() => values(page)).toEqual(["Primera línea", "Segunda línea"]);
  await typeAtEnd(page, 0, " de aquí");
  const both = ["Primera línea de aquí", "Segunda línea de allí"];
  await expect.poll(() => onServer(page), { timeout: 10_000 }).toEqual(both);
  await expect.poll(() => values(page)).toEqual(both);
});

test("a reload while a text is over its limit: what was typed is still there, said not saved, and saves once shortened (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  const over = 5000 - "Primera línea".length + 1;
  await page.keyboard.insertText("a".repeat(over));
  await expect(page.locator(".doc-unsaved")).toBeVisible();
  // The last thing typed, elsewhere, reloaded before its pause: kept too.
  await typeAtEnd(page, 1, " y su final");
  await page.reload();
  await clickNotes(page);
  await expect(lines(page).first()).toHaveText(`Primera línea${"a".repeat(over)}`);
  await expect(lines(page).nth(1)).toHaveText("Segunda línea y su final");
  await expect(page.locator(".doc-unsaved")).toHaveText(
    "Sin guardar: un texto pasa de 5000 caracteres",
  );
  await expect(page.locator(".blk.over-limit .blk-over")).toHaveText("5001 de 5000");
  expect(await onServer(page)).toEqual(null);
  await lines(page).first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await expect
    .poll(() => onServer(page))
    .toEqual([`Primera línea${"a".repeat(over - 1)}`, "Segunda línea y su final"]);
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
});

test("a save the server refuses leaves the name and the text as written, said not saved; the next change saves them (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await page.evaluate(() => {
    (window as unknown as { __refusePages?: boolean }).__refusePages = true;
  });
  await page.locator(".doc-title").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" de marzo", { delay: 10 });
  await expect(page.locator(".doc-unsaved")).toHaveText("Sin guardarReintentar");
  await expect(page.locator(".blk.over-limit")).toHaveCount(0);
  await expect(page.locator(".doc-title")).toHaveValue("Apuntes de marzo");
  await page.evaluate(() => {
    (window as unknown as { __refusePages?: boolean }).__refusePages = false;
  });
  await typeAtEnd(page, 0, " nueva");
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect.poll(() => onServer(page)).toEqual(["Primera línea nueva", "Segunda línea"]);
  expect((await puts(page)).at(-1)).toContain('"title":"Apuntes de marzo"');
});

test("past a limit, Esc leaves the text as written with its block selected, Tab goes where it went, and Ctrl+Z brings it back within and saves it (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  /** What takes the keyboard after the page's name. */
  const afterName = async () => {
    await page.locator(".doc-title").focus();
    await page.keyboard.press("Tab");
    return page.evaluate(() => document.activeElement?.outerHTML.slice(0, 60));
  };
  const next = await afterName();
  await lines(page).first().click();
  await page.keyboard.press("End");
  const over = 5000 - "Primera línea".length + 1;
  await page.keyboard.insertText("a".repeat(over));
  await expect(page.locator(".blk.over-limit .blk-over")).toHaveText("5001 de 5000");
  // Esc keeps what was typed, as in any block of a page; the marks stay with it.
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(1);
  await expect(lines(page).first()).toHaveText(`Primera línea${"a".repeat(over)}`);
  await expect(page.locator(".doc-unsaved")).toBeVisible();
  // The marks are read, never in the keyboard's way.
  expect(await afterName()).toBe(next);
  // Undo takes the writing back whole: within its limit, so it is saved and nothing is said.
  await lines(page).first().click();
  await page.keyboard.press("Control+z");
  await expect.poll(() => values(page)).toEqual(["Primera línea", "Segunda línea"]);
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect(page.locator(".blk-over")).toHaveCount(0);
  await expect.poll(() => onServer(page)).toEqual(["Primera línea", "Segunda línea"]);
});

test("shortened with no connection, a text past its limit is said over it no more; it is kept, and saved once there is one (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  await lines(page).first().click();
  await page.keyboard.press("End");
  const over = 5000 - "Primera línea".length + 1;
  await page.keyboard.insertText("a".repeat(over));
  await expect(page.locator(".doc-unsaved")).toBeVisible();
  const offline = (on: boolean) =>
    page.evaluate((v) => {
      (window as unknown as { __offline: boolean }).__offline = v;
    }, on);
  await offline(true);
  await page.keyboard.press("Backspace");
  await expect(page.locator(".toast")).toContainText("Sin conexión");
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect(page.locator(".blk-over")).toHaveCount(0);
  expect(await onServer(page)).toBeNull();
  await offline(false);
  await emit(page, { type: "tick", minute: 1 });
  await expect
    .poll(() => onServer(page))
    .toEqual([`Primera línea${"a".repeat(over - 1)}`, "Segunda línea"]);
});

test("a page the server refuses, reloaded: what was written is there, still said not saved, and is saved once it takes it (task 209)", async ({
  page,
}) => {
  await openNotes(page);
  // Refused from now on, also after the reload.
  const refuse = (on: boolean) =>
    page.evaluate((v) => {
      (window as unknown as { __refusePages: boolean }).__refusePages = v;
    }, on);
  await page.addInitScript(() => {
    (window as unknown as { __refusePages: boolean }).__refusePages = true;
  });
  await refuse(true);
  await typeAtEnd(page, 0, " nueva");
  await expect(page.locator(".doc-unsaved")).toHaveText("Sin guardarReintentar");
  await page.reload();
  await expect.poll(() => values(page)).toEqual(["Primera línea nueva", "Segunda línea"]);
  await expect(page.locator(".doc-unsaved")).toHaveText("Sin guardarReintentar");
  await refuse(false);
  await typeAtEnd(page, 1, " y más");
  await expect(page.locator(".doc-unsaved")).toHaveCount(0);
  await expect.poll(() => onServer(page)).toEqual(["Primera línea nueva", "Segunda línea y más"]);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 860 }, hasTouch: true, isMobile: true });

  test("a text past its limit, a save refused and a merge are said within the screen, in English (task 209)", async ({
    page,
  }) => {
    const other = await page.context().newPage();
    for (const p of [page, other]) {
      await openApp(p, "/?still", { language: "en", pages: [NOTES], sharedPages: true });
      await p
        .locator(".m-tabs")
        .getByRole("button", { name: /^Pages/ })
        .tap();
      await p.locator(".m-item-main", { hasText: "Apuntes" }).tap();
      await expect(lines(p)).toHaveCount(2);
    }
    /** Whole within the screen's width, its words not cut. */
    const within = async (selector: string) => {
      const el = page.locator(selector);
      const b = await el.boundingBox();
      expect(b && b.x >= 0 && b.x + b.width <= 412, selector).toBe(true);
      expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth || !e.clientWidth)).toBe(true);
    };
    const atEnd = async (p: Page, line: number, t: string) => {
      await p.bringToFront();
      await lines(p).nth(line).tap();
      await p.keyboard.press("End");
      await p.keyboard.insertText(t);
    };
    await atEnd(page, 1, "a".repeat(5000 - "Segunda línea".length + 1));
    const said = page.locator(".doc-unsaved");
    await expect(said).toHaveText("Not saved: a text is over 5,000 characters");
    await expect(page.locator(".blk-over")).toHaveText("5,001 of 5,000");
    await page.locator(".blk-over").scrollIntoViewIfNeeded();
    await within(".blk-over");
    await page.screenshot({ path: `${SHOTS}/editor-over-limit-phone.png` });
    await said.scrollIntoViewIfNeeded();
    await within(".doc-unsaved");
    await page.screenshot({ path: `${SHOTS}/editor-not-saved-phone.png` });
    // Back within it, but refused.
    const refuse = (on: boolean) =>
      page.evaluate((v) => {
        (window as unknown as { __refusePages: boolean }).__refusePages = v;
      }, on);
    await refuse(true);
    await lines(page).nth(1).tap();
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText("Second line");
    await expect(said).toHaveText("Not savedTry again");
    await within(".doc-unsaved");
    await expect(page.locator(".blk-over")).toHaveCount(0);
    // The other device's line, joined with this one's once the server takes it.
    await atEnd(other, 0, " de allí");
    await expect.poll(() => onServer(page)).toEqual(["Primera línea de allí", "Segunda línea"]);
    await refuse(false);
    await atEnd(page, 1, ", here");
    await expect(page.locator(".toast")).toContainText("Page merged with other changes");
    await within(".toast");
    await page.screenshot({ path: `${SHOTS}/editor-merged-phone.png` });
    await expect(said).toHaveCount(0);
    const both = ["Primera línea de allí", "Second line, here"];
    await expect.poll(() => values(page)).toEqual(both);
    await expect.poll(() => onServer(page)).toEqual(both);
  });
});
