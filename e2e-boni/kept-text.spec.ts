import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  fault,
  type Options,
  openApp,
  openInTree,
  recorded,
} from "./fixtures.ts";

/**
 * What is typed, pasted or dropped in a page, a note, a name or a message is kept whole, or Boni says what did not go
 * in and why (task 217; the numbers are the test campaign's problems).
 */
const TEXT = (id: string, text: string) => ({ id, type: "text", text });
const NOTES = (blocks: Record<string, unknown>[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const toast = (page: Page) => page.locator(".toast");
const blocks = (page: Page) => page.locator(".doc-blocks .blk");
const texts = (page: Page) =>
  page.locator(".doc-blocks .blk-input").evaluateAll((els) => els.map((e) => e.textContent ?? ""));
const first = (page: Page) => page.locator(".doc-blocks .blk-input").first();

async function openNotes(page: Page, list: Record<string, unknown>[], more: Options = {}) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, "/?still", { ...NOTES(list), ...more });
  await openInTree(page, "Notas");
  await expect(blocks(page).first()).toBeVisible();
}
async function atEnd(page: Page) {
  await first(page).click();
  await page.keyboard.press("End");
}
/** What a paste of this text in the focused place does (the app reads the event's own data). */
const paste = (page: Page, text: string) =>
  page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    (document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, text);
/** Files dropped on the page's first block; `size` bytes each. */
const drop = (page: Page, files: { name: string; size: number }[]) =>
  page.evaluate((list) => {
    const data = new DataTransfer();
    for (const f of list) data.items.add(new File([new Uint8Array(f.size)], f.name));
    const at = document.querySelector(".doc-blocks .blk") as HTMLElement;
    const r = at.getBoundingClientRect();
    const init = { dataTransfer: data, bubbles: true, cancelable: true };
    at.dispatchEvent(new DragEvent("drop", { ...init, clientX: r.x + 20, clientY: r.y + 5 }));
  }, files);
const saved = async (page: Page) =>
  JSON.stringify((await elsewhere(page, "GET", "api/pages/p1")).body);

// ---------- limits ----------
test("problem 63 · a note longer than 200,000 characters is saved; over the longest text there is, it says so and nothing typed goes", async ({
  page,
}) => {
  const long = (n: number) => `${"Palabra tras palabra. ".repeat(40)}\n\n`.repeat(n);
  const near = long(1130);
  expect(near.length).toBeGreaterThan(990_000);
  await openApp(page, "/?still", { rayuelaBody: `Acta\n\n${near}` });
  await openInTree(page, "Libros");
  await page.locator(".db-table tbody tr").first().locator(".db-title-open").click();
  await atEnd(page);
  await page.keyboard.type(" de hoy");
  const body = async () =>
    (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body as string;
  await expect.poll(async () => (await body()).startsWith("Acta de hoy")).toBe(true);
  const notice = page.locator(".row-unsaved");
  await expect(notice).toHaveCount(0);
  // Past the limit: not sent, said, and still there after looking at another row.
  await paste(page, "x".repeat(20_000));
  await expect(notice).toContainText(/Sin guardar: 1\.0\d\d\.\d\d\d de 1\.000\.000 caracteres/);
  expect((await body()).length).toBeLessThan(1_000_000);
  await page.locator(".db-table tbody tr").nth(1).locator(".db-title-open").click();
  await expect(page.locator(".row-side .doc-title")).toHaveValue("Ficciones");
  await expect(page.locator(".db-table tbody tr")).toHaveCount(3);
  await page.locator(".db-table tbody tr").first().locator(".db-title-open").click();
  await expect(first(page)).toContainText("Acta de hoyxxx");
  await expect(notice).toBeVisible();
  // Short enough again, it is saved.
  await first(page).click();
  await page.keyboard.press("Control+a");
  await page.keyboard.type("Breve");
  await expect(notice).toHaveCount(0);
  await expect.poll(async () => (await body()).startsWith("Breve")).toBe(true);
});

test("problem 66 · a message to Boni longer than 8,000 characters is not cut: it says how long it is and goes once it fits", async ({
  page,
}) => {
  await openApp(page, "/?still");
  await page
    .locator(".sidebar")
    .getByRole("button", { name: /^Conversación/ })
    .click();
  const box = page.locator(".chat-composer textarea").first();
  const text = `${"Lee esto. ".repeat(849)}Y responde al final`;
  await box.fill(text);
  await expect(box).toHaveValue(text);
  await expect(page.locator(".over-limit-count")).toHaveText("8509 de 8000 caracteres");
  await box.press("Enter");
  await expect(box).toHaveValue(text);
  await expect(page.locator(".chat-turn")).toHaveCount(0);
  await box.fill(text.slice(600));
  await expect(page.locator(".over-limit-count")).toHaveCount(0);
  await box.press("Enter");
  await expect(box).toHaveValue("");
});

test("problems 66 and 335 · a page's name pasted longer than it may be stays whole and says it is not saved", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Acta")]);
  const title = page.locator(".doc-title");
  await title.click();
  await page.keyboard.press("Control+a");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate((t) => navigator.clipboard.writeText(t), "n".repeat(300));
  await page.keyboard.press("Control+v");
  await expect(title).toHaveValue("n".repeat(300));
  await expect(page.locator(".doc-unsaved")).toHaveText(
    "Sin guardar: el nombre pasa de 120 caracteres",
  );
});

// ---------- the page's editor ----------
const IMAGE = [TEXT("b1", "Antes"), { id: "f1", type: "file", file: "i1", name: "foto-01.png" }];

test("problem 69 · the arrows reach an image and it is seen chosen; what is typed goes in a line after it", async ({
  page,
}) => {
  await openNotes(page, IMAGE, { images: { count: 1 } });
  const image = blocks(page).nth(1);
  await expect(image.locator("img")).toBeVisible();
  await atEnd(page);
  await page.keyboard.press("ArrowDown");
  await expect(image).toHaveClass(/ProseMirror-selectednode/);
  await expect(image).toHaveCSS("outline-style", "solid");
  await page.keyboard.type("hola");
  await expect(blocks(page)).toHaveCount(3);
  await expect(image.locator("img")).toBeVisible();
  expect(await texts(page)).toEqual(["Antes", "hola"]);
  // Pasted over it, the same; Supr on it still takes it away, and Ctrl+Z brings it back.
  await atEnd(page);
  await page.keyboard.press("ArrowDown");
  await paste(page, "uno\ndos");
  await expect.poll(() => texts(page)).toEqual(["Antes", "uno", "dos", "hola"]);
  await expect(image.locator("img")).toBeVisible();
  await atEnd(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Delete");
  await expect(page.locator(".doc-blocks img")).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.locator(".doc-blocks img")).toHaveCount(1);
});

test("problem 69 · a phone's keyboard, which names no key, adds no line by itself; a word it composes goes after the image", async ({
  page,
}) => {
  await openNotes(page, IMAGE);
  await atEnd(page);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".doc-blocks .ProseMirror-selectednode")).toHaveCount(1);
  const says = (type: "keydown" | "compositionstart") =>
    page.evaluate((t) => {
      const at = document.activeElement as HTMLElement;
      at.dispatchEvent(
        t === "keydown"
          ? new KeyboardEvent(t, { key: "Unidentified", keyCode: 229, bubbles: true })
          : new CompositionEvent(t, { bubbles: true }),
      );
    }, type);
  await says("keydown");
  await expect(blocks(page)).toHaveCount(2);
  await says("compositionstart");
  await expect(blocks(page)).toHaveCount(3);
});

test("problem 69 · typing over a chart the arrows reached goes in a line after it", async ({
  page,
}) => {
  await openNotes(page, [
    TEXT("b1", "Antes"),
    { id: "c1", type: "chart", chart: "monthly-spending" },
  ]);
  await atEnd(page);
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".blk.selected")).toHaveCount(1);
  await page.keyboard.type("hola");
  await expect(page.locator(".doc-blocks .blk-chart")).toHaveCount(1);
  await expect.poll(() => texts(page)).toEqual(["Antes", "hola"]);
});

test("problem 70 · lines pasted from outside are a block each, also hundreds of them; a table's stay together", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "")]);
  await first(page).click();
  const lines = Array.from({ length: 300 }, (_, i) => `Línea ${i + 1} de la lista`);
  await paste(page, lines.join("\r\n"));
  await expect(blocks(page)).toHaveCount(300);
  expect(await texts(page)).toEqual(lines);
  await expect.poll(() => saved(page)).toContain("Línea 300 de la lista");
  await expect(toast(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await paste(page, "| a | b |\n| - | - |\n| 1 | 2 |");
  // With an empty line after the table, for the caret (task 238).
  await expect(blocks(page)).toHaveCount(302);
});

test("problem 70 · more lines than a page takes blocks stay in their paragraph, and are saved", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Lista")]);
  await atEnd(page);
  await page.keyboard.press("Enter");
  await paste(
    page,
    Array.from({ length: 1200 }, (_, i) => `n${i}`)
      .join("\n")
      .slice(0, 4900),
  );
  await expect(blocks(page)).toHaveCount(2);
  await expect.poll(() => saved(page)).toContain("n900");
});

test("problem 70 · a block of several lines copied in Boni comes back as one", async ({ page }) => {
  await openNotes(page, [TEXT("b1", "Uno\ndos"), TEXT("b2", "Tres")]);
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await first(page).click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".blk.selected")).toHaveCount(1);
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect.poll(() => texts(page)).toEqual(["Uno\ndos", "Tres"]);
  // Taken with the text's own selection, across two blocks.
  await page.locator(".doc-blocks .blk-input").nth(1).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Control+Shift+Home");
  await page.keyboard.press("Control+c");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Control+v");
  await expect.poll(() => texts(page)).toEqual(["Uno\ndos", "Tres", "Uno\ndos", "Tres"]);
});

test("problem 71 · Ctrl+Z after deleting a word gives back that word, not the page without the sentence; Ctrl+Y deletes it again", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "")]);
  await first(page).click();
  await page.keyboard.type("Una frase escrita sin parar", { delay: 20 });
  await page.keyboard.press("Control+Backspace");
  await expect.poll(() => texts(page)).toEqual(["Una frase escrita sin "]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => texts(page)).toEqual(["Una frase escrita sin parar"]);
  await page.keyboard.press("Control+y");
  await expect.poll(() => texts(page)).toEqual(["Una frase escrita sin "]);
  await page.keyboard.press("Control+z");
  // A paste is a step of its own, whatever was being typed.
  await atEnd(page);
  await page.keyboard.type(" más", { delay: 20 });
  await paste(page, " y esto pegado");
  await page.keyboard.type(" hoy", { delay: 20 });
  await expect
    .poll(() => texts(page))
    .toEqual(["Una frase escrita sin parar más y esto pegado hoy"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => texts(page)).toEqual(["Una frase escrita sin parar más y esto pegado"]);
  await page.keyboard.press("Control+z");
  await expect.poll(() => texts(page)).toEqual(["Una frase escrita sin parar más"]);
});

test("problem 91 · Ctrl+Z in the page's name undoes what was typed there, and the text stays", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Acta")]);
  await atEnd(page);
  await page.keyboard.type(" yy", { delay: 20 });
  await expect.poll(() => saved(page)).toContain("Acta yy");
  const title = page.locator(".doc-title");
  await title.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" QQ", { delay: 20 });
  // The field's own undo, letter by letter; with nothing left in the name, the text is not touched from there either.
  for (let i = 0; i < 6; i++) await page.keyboard.press("Control+z");
  await expect(title).toHaveValue("Notas");
  await expect(first(page)).toHaveText("Acta yy");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Control+Shift+z");
  await expect(title).toHaveValue("Notas QQ");
  await expect.poll(() => saved(page)).toContain("Notas QQ");
});

// ---------- files ----------
test("problem 72 · files dropped together that could not be kept are named in one notice, each with its reason", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Acta")]);
  await drop(page, [
    { name: "vacio.txt", size: 0 },
    { name: "nota.txt", size: 20 },
    { name: "foto.png", size: 7 * 1024 * 1024 },
  ]);
  await expect(toast(page)).toContainText("No se guardaron 2 ficheros");
  await expect(toast(page)).toContainText("«vacio.txt» (está vacío)");
  await expect(toast(page)).toContainText("«foto.png» (pasa de 5 MB");
  // The one that could is in the page.
  await expect(blocks(page)).toHaveCount(2);
  await expect(blocks(page).nth(1)).toHaveAttribute("data-boni-title", "Archivo: nota.txt");
});

test("problem 72 · the question of where to keep the files closed: the one that could not be kept is still said", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Acta")]);
  await page.evaluate(() => {
    const shell = (
      window as unknown as {
        boniDesktop: { request: (m: string, p: string, b?: unknown) => Promise<unknown> };
      }
    ).boniDesktop;
    const request = shell.request.bind(shell);
    // Two collections of files, neither chosen yet (`addFile`, apps/server/src/data.ts).
    const options = [
      { type: "t_docs", name: "Documentos" },
      { type: "t_fotos", name: "Fotos" },
    ];
    shell.request = async (m, p, b) =>
      m === "POST" && p === "api/data/files"
        ? { ok: true, status: 409, body: JSON.stringify({ error: "choose", options }) }
        : request(m, p, b);
  });
  await drop(page, [
    { name: "vacio.txt", size: 0 },
    { name: "nota.txt", size: 20 },
  ]);
  const question = page.locator(".file-choice");
  await question.getByRole("button", { name: "Cancelar" }).click();
  await expect(question).toHaveCount(0);
  await expect(toast(page)).toContainText("«vacio.txt» (está vacío)");
  await expect(blocks(page)).toHaveCount(1);
});

test("problem 73 · a file dropped with no connection: the notice says that it is the connection, and «Reintentar» keeps it", async ({
  page,
}) => {
  await openNotes(page, [TEXT("b1", "Acta")]);
  await fault(page, { on: "POST api/data/files", cutAfter: 0 });
  await drop(page, [{ name: "nota.txt", size: 20 }]);
  await expect(toast(page)).toContainText("No se guardó «nota.txt» (sin conexión)");
  await expect(blocks(page)).toHaveCount(1);
  await fault(page, null);
  await toast(page).getByRole("button", { name: "Reintentar" }).click();
  await expect(blocks(page)).toHaveCount(2);
  await expect(blocks(page).nth(1)).toHaveAttribute("data-boni-title", "Archivo: nota.txt");
});

for (const [language, said] of [
  ["es", "Esta página se guardó con una versión más nueva de Boni"],
  ["en", "This page was saved with a newer version of Boni"],
] as const)
  test(`D-80 · a page a newer Boni wrote says so and is not written in, never shown as an empty one (task 252, ${language})`, async ({
    page,
  }) => {
    await page.setViewportSize(
      language === "en" ? { width: 390, height: 844 } : { width: 1280, height: 800 },
    );
    const spec = { version: 1, blocks: [{ id: "a", type: "de-otra-version" }] };
    await openApp(page, "/?still", {
      language,
      pages: [{ id: "p_manana", title: "De mañana", spec }],
    });
    if (language === "en") {
      await page.locator(".m-tabs, nav").getByText("Pages").first().click();
      await page.getByText("De mañana", { exact: true }).first().click();
    }
    const body = page.locator(".content.page-doc");
    await expect(body.getByRole("status")).toContainText(said);
    await expect(body.getByRole("heading", { name: "De mañana" })).toBeVisible();
    await expect(body.locator("textarea, input, [contenteditable=true], .doc-tail")).toHaveCount(0);
    if (language === "es") {
      // What its menu changes of the page would write an empty one over it.
      await page.getByRole("button", { name: "Más opciones", exact: true }).click();
      await page.getByRole("menuitemradio", { name: "Ancho completo" }).click();
      await page.waitForTimeout(1_500);
    }
    expect((await recorded(page)).requests.filter((r) => r.startsWith("PUT api/pages"))).toEqual(
      [],
    );
  });
