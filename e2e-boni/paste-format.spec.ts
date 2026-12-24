import { mkdirSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import {
  elsewhere,
  type FakePage,
  fault,
  inFull,
  type Options,
  openApp,
  openInTree,
} from "./fixtures.ts";

const SHOTS = "e2e-boni/screenshots";
mkdirSync(SHOTS, { recursive: true });

/** Pasting with format in a page (task 238, D-67): what is copied elsewhere comes in as blocks and Markdown. */
type Blk = Record<string, unknown>;
const TEXT = (id: string, text: string): Blk => ({ id, type: "text", text });
const PAGE = (blocks: Blk[]): Options => ({
  pages: [{ id: "p1", title: "Notas", spec: { version: 1, blocks } }] as FakePage[],
});
const lines = (page: Page) => page.locator(".doc-blocks .blk-input");
const values = (page: Page) =>
  lines(page).evaluateAll((els) => els.map((e) => e.textContent ?? ""));
/** What the page keeps, without its blocks' ids. */
const saved = async (page: Page): Promise<Blk[]> =>
  (await elsewhere(page, "GET", "api/pages/p1")).body.page.spec.blocks.map(
    ({ id: _id, ...b }: Blk) => b,
  );
async function openNotes(page: Page, list: Blk[], more: Options = {}) {
  await openApp(page, "/?still", { ...PAGE(list), ...more });
  await openInTree(page, "Notas");
  await expect(page.locator(".doc-blocks .blk").first()).toBeVisible();
}

const HTML = `<meta charset="utf-8"><h2>La compra</h2><p>Para el <b>sábado</b>, según <a href="https://example.com/lista">la lista</a>:</p><ul><li>Pan<ul><li>Integral</li></ul></li><li>Leche</li></ul><table><tr><th>Cosa</th><th>Precio</th></tr><tr><td>Pan</td><td>2 €</td></tr></table>`;
const PLAIN =
  "La compra\n\nPara el sábado, según la lista:\n\nPan\nIntegral\nLeche\nCosa\tPrecio\nPan\t2 €";
const MADE = [
  { type: "heading", text: "La compra", level: 2 },
  { type: "text", text: "Para el **sábado**, según [la lista](https://example.com/lista):" },
  { type: "bullet", text: "Pan" },
  { type: "bullet", text: "Integral", indent: 1 },
  { type: "bullet", text: "Leche" },
  { type: "text", text: "| Cosa | Precio |\n| --- | --- |\n| Pan | 2 € |" },
];

/** Something copied in another program, on the system's clipboard. */
async function copy(page: Page, html: string, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.evaluate(
    ([h, t]) =>
      navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([h as string], { type: "text/html" }),
          "text/plain": new Blob([t as string], { type: "text/plain" }),
        }),
      ]),
    [html, text],
  );
}

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test("problem 155 · Ctrl+V keeps headings, lists, links, bold and tables, Ctrl+Z takes all of it back at once, and Ctrl+Mayús+V pastes only the words", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Antes"), TEXT("b2", "")]);
    await copy(page, HTML, PLAIN);
    await lines(page).nth(1).click();
    await page.keyboard.press("Control+v");
    // The table is drawn as one, with an empty line after it for the caret.
    await expect(page.locator(".doc-blocks .md-table td").first()).toHaveText("Pan");
    await expect
      .poll(() => saved(page))
      .toEqual([{ type: "text", text: "Antes" }, ...MADE, { type: "text", text: "" }]);
    await expect(page.locator(".blk.caret .blk-input")).toHaveText("");
    await page.screenshot({ path: `${SHOTS}/paste-format.png` });
    await page.keyboard.press("Control+z");
    await expect.poll(() => values(page)).toEqual(["Antes", ""]);
    // Only its words: a line each.
    await page.keyboard.press("Control+Shift+v");
    await expect
      .poll(() => values(page))
      .toEqual([
        "Antes",
        "La compra",
        "Para el sábado, según la lista:",
        "Pan",
        "Integral",
        "Leche",
        expect.stringMatching(/^Cosa\s+Precio$/),
        expect.stringMatching(/^Pan\s+2 €$/),
      ]);
  });

  test("problem 155 · words pasted in the middle of a line go in it, a heading's too; in code and inside a format they are plain", async ({
    page,
  }) => {
    await openNotes(page, [
      TEXT("b1", "Mira y luego"),
      { id: "c1", type: "code", text: "" },
      TEXT("b2", "**muy fuerte**"),
      TEXT("b3", ""),
    ]);
    const at = async (line: number, from: number) => {
      await lines(page).nth(line).click();
      await page.keyboard.press("Home");
      for (let i = 0; i < from; i++) await page.keyboard.press("ArrowRight");
    };
    await copy(page, "<h1>esto <i>otro</i></h1>", "esto otro ");
    await at(0, 5);
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page).then((v) => v[0])).toBe("Mira esto *otro* y luego");
    await at(1, 0);
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page).then((v) => v[1])).toBe("esto otro ");
    await at(2, 6);
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page).then((v) => v[2])).toContain("esto otro ");
    expect((await values(page))[2]).not.toContain("*otro*");
    // In an empty line, a heading is one.
    await at(3, 0);
    await page.keyboard.press("Control+v");
    await expect
      .poll(async () => (await saved(page))[3])
      .toEqual({ type: "heading", text: "esto *otro*", level: 1 });
  });

  test("problem 155 · over blocks selected whole it takes their place; with no connection it stays and is saved later", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos"), TEXT("b3", "Tres")]);
    await copy(page, "<ul><li>a</li><li><b>b</b></li></ul>", "a\nb");
    await lines(page).nth(1).click();
    await page.keyboard.press("Escape");
    await fault(page, { on: "PUT api/pages/p1" });
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["Uno", "a", "**b**", "Tres"]);
    await fault(page, null);
    await expect
      .poll(() => saved(page), { timeout: 20_000 })
      .toEqual([
        { type: "text", text: "Uno" },
        { type: "bullet", text: "a" },
        { type: "bullet", text: "**b**" },
        { type: "text", text: "Tres" },
      ]);
  });

  test("problem 155 · a table copied with a picture of itself, as a spreadsheet does, comes in as the table; a picture alone, as the picture", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "")]);
    await lines(page).first().click();
    const paste = (html: string) =>
      page.evaluate((h) => {
        const data = new DataTransfer();
        data.setData("text/html", h);
        data.setData("text/plain", "Cosa\tPrecio\nPan\t2 €");
        data.items.add(
          new File([new Uint8Array([137, 80, 78, 71])], "image.png", { type: "image/png" }),
        );
        document.activeElement?.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
      }, html);
    await paste(HTML);
    await expect.poll(() => saved(page)).toEqual([...MADE, { type: "text", text: "" }]);
    await paste('<img src="https://example.com/a.png">');
    await expect.poll(async () => (await saved(page)).some((b) => b.type === "file")).toBe(true);
  });

  test("t02-01 · pasted over every block selected with Ctrl+A twice, or Ctrl+A and Esc, it takes the place of all of them", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno"), TEXT("b2", "Dos"), TEXT("b3", "Tres")]);
    await copy(page, "", "a\nb");
    await lines(page).nth(1).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+a");
    await expect(page.locator(".blk.selected")).toHaveCount(3);
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["a", "b"]);
    await expect
      .poll(() => saved(page))
      .toEqual([
        { type: "text", text: "a" },
        { type: "text", text: "b" },
      ]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => values(page)).toEqual(["Uno", "Dos", "Tres"]);
    await lines(page).nth(1).click();
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Escape");
    await expect(page.locator(".blk.selected")).toHaveCount(1);
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["Uno", "a", "b", "Tres"]);
  });

  test("t02-05 · a year at the start of a line stays in it; numbers go on from the list above", async ({
    page,
  }) => {
    const item = (id: string, text: string): Blk => ({ id, type: "numbered", text });
    await openNotes(page, [TEXT("b1", ""), item("b2", "uno"), item("b3", "")]);
    await copy(page, "", "1936. Empieza\n1939. Acaba");
    await lines(page).first().click();
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["1936. Empieza", "1939. Acaba", "uno", ""]);
    await copy(page, "", "2. dos\n3. tres");
    await lines(page).nth(3).click();
    await page.keyboard.press("Control+v");
    await expect
      .poll(async () => (await saved(page)).slice(2))
      .toEqual(["uno", "dos", "tres"].map((text) => ({ type: "numbered", text })));
  });

  test("t02-09 · pasted at the end of a closed toggle, what it holds stays in it and hidden", async ({
    page,
  }) => {
    await openNotes(page, [
      { id: "t1", type: "toggle", text: "Plan" },
      { ...TEXT("b1", "Dentro"), indent: 1 },
      TEXT("b2", "Fuera"),
    ]);
    await copy(page, "", " de hoy\nOtra cosa");
    await lines(page).first().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["Plan de hoy", "Otra cosa", "Fuera"]);
    await expect(page.locator(".blk.caret .blk-input")).toHaveText("Otra cosa");
    await expect
      .poll(async () => (await saved(page)).map((b) => b.text))
      .toEqual(["Plan de hoy", "Dentro", "Otra cosa", "Fuera"]);
  });

  test("t02-10 · pasted in a table's cell, the cell says it and the table stays", async ({
    page,
  }) => {
    const table = "| Cosa | Precio |\n| --- | --- |\n| Pan | 2 € |\n| Sal | 1 € |";
    await openNotes(page, [TEXT("b1", table), TEXT("b2", "Fin")]);
    const cell = page.locator(".doc-blocks .md-table td");
    const inCell = async (html: string, text: string) => {
      await copy(page, html, text);
      await cell.filter({ hasText: "Pan" }).click();
      await page.keyboard.press("Control+v");
      await lines(page).last().click();
    };
    await inCell("", "x|y");
    await expect(cell).toHaveText([/x\|y/, "2 €", "Sal", "1 €"]);
    await page.keyboard.press("Control+z");
    // The caret is back in the table, which shows as its text until it leaves.
    await lines(page).last().click();
    await expect(cell).toHaveText(["Pan", "2 €", "Sal", "1 €"]);
    await inCell("<p>de <b>trigo</b></p><ul><li>integral</li></ul>", "de trigo\n\nintegral");
    await expect(cell).toHaveText([/de trigo integral/, "2 €", "Sal", "1 €"]);
    await expect(cell.locator(".md-strong")).toHaveText("trigo");
    expect((await saved(page)).map((b) => b.type)).toEqual(["text", "text"]);
    // The whole table selected is still what the paste replaces (two quick clicks chose the word «Fin»: let go).
    await page.keyboard.press("End");
    await cell.filter({ hasText: "Sal" }).click();
    await page.keyboard.press("Control+a");
    await copy(page, "", "uno\ndos");
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["uno", "dos", "Fin"]);
  });

  test("t02-08 · several lines pasted over a title are one, and one Ctrl+Z brings the title back", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno")]);
    const title = page.locator(".doc-title");
    const over = async (was: string) => {
      await expect(title).toHaveValue(was);
      await title.click();
      await page.keyboard.press("Control+a");
      await copy(page, "", "Otro\nnombre");
      await page.keyboard.press("Control+v");
      await expect(title).toHaveValue("Otro nombre");
      await page.keyboard.press("Control+z");
      await expect(title).toHaveValue(was);
      await page.keyboard.press("Control+Shift+z");
      await expect(title).toHaveValue("Otro nombre");
      await page.keyboard.press("Control+z");
      await expect(title).toHaveValue(was);
    };
    await over("Notas");
    // A row's.
    await openInTree(page, "Libros");
    await page
      .locator(".db-table")
      .getByRole("button", { name: "Título: Rayuela", exact: true })
      .click();
    await inFull(page);
    await over("Rayuela");
  });

  test("t02-02 · a note's heading «C#» and a line that starts with a year are the same once it is opened again", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno")]);
    const open = async () => {
      await openInTree(page, "Libros");
      await page
        .locator(".db-table")
        .getByRole("button", { name: "Título: Rayuela", exact: true })
        .click();
      await inFull(page);
    };
    await open();
    await page.locator(".doc-tail").click();
    await page.keyboard.type("# C#");
    await page.keyboard.press("Enter");
    await page.keyboard.type("1936. Empieza");
    const note = async () =>
      (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body as string;
    await expect.poll(note).toMatch(/# C#\n\n1936\\\. Empieza\n$/);
    await openInTree(page, "Notas");
    await expect(page.locator(".doc-title")).toHaveValue("Notas");
    await open();
    await expect.poll(async () => (await values(page)).slice(-2)).toEqual(["C#", "1936. Empieza"]);
    // Written on in, it is still whole.
    await lines(page).filter({ hasText: "C#" }).click();
    await page.keyboard.press("End");
    await page.keyboard.type(" mola");
    await expect.poll(note).toContain("# C# mola\n");
  });
});

test.describe("task 245", () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const shape = async (page: Page) =>
    (await saved(page)).map((b) => `${b.type}${b.open ? "+" : ""}${b.indent ?? ""} ${b.text}`);

  test("task 245 · what is pasted over several lines selected is taken back with one Ctrl+Z, and done again with one", async ({
    page,
  }) => {
    // The same first letter: the caret goes down by its place on the screen, which another font moves.
    const was = ["Uno", "Uvas", "Ures"];
    await openNotes(
      page,
      was.map((x, i) => TEXT(`b${i}`, x)),
    );
    await copy(page, "", "a\nb");
    await lines(page).first().click();
    await page.keyboard.press("Home");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Control+v");
    await expect.poll(() => values(page)).toEqual(["Ua", "bres"]);
    await page.keyboard.type("!");
    await expect.poll(() => values(page)).toEqual(["Ua", "b!res"]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => values(page)).toEqual(["Ua", "bres"]);
    await page.keyboard.press("Control+z");
    await expect.poll(() => values(page)).toEqual(was);
    await page.keyboard.press("Control+Shift+z");
    await expect.poll(() => values(page)).toEqual(["Ua", "bres"]);
    await expect.poll(async () => (await saved(page)).map((b) => b.text)).toEqual(["Ua", "bres"]);
  });

  test("task 245 · copied from another editor made with the same engine, a text keeps its format; a sheet's hidden column stays out", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "")]);
    await copy(
      page,
      '<p data-pm-slice="0 0 []">Hola <strong>tú</strong></p><ul><li><p>Pan</p></li></ul><table><col><col style="display:none"><col><tr><td>a</td><td>x</td><td>c</td></tr><tr><td>1</td><td>x</td><td>3</td></tr></table>',
      "Hola tú\nPan\na\tx\tc\n1\tx\t3",
    );
    await lines(page).first().click();
    await page.keyboard.press("Control+v");
    await expect
      .poll(() => shape(page))
      .toEqual([
        "text Hola **tú**",
        "bullet Pan",
        "text | a | c |\n| --- | --- |\n| 1 | 3 |",
        "text ",
      ]);
  });

  test("task 245 · a toggle and a callout copied, cut and pasted are still that, with what the toggle folds", async ({
    page,
  }) => {
    await openNotes(page, [
      { id: "b1", type: "toggle", text: "Viaje", open: true },
      { id: "b2", type: "text", text: "Dentro", indent: 1 },
      { id: "b3", type: "callout", text: "Ojo", icon: "⚠️" },
      TEXT("b4", ""),
    ]);
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    const three = ["toggle+ Viaje", "text1 Dentro", "callout Ojo"];
    // The words selected across them.
    await lines(page).first().click();
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Control+c");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "- Viaje\n\n  Dentro\n\n> ⚠️ Ojo\n",
    );
    await lines(page).last().click();
    await page.keyboard.press("Control+v");
    await expect.poll(() => shape(page)).toEqual([...three, ...three]);
    // The blocks themselves, cut and put back.
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Control+a");
    await expect(page.locator(".blk.selected")).toHaveCount(6);
    await page.keyboard.press("Control+x");
    await expect.poll(() => shape(page)).toEqual(["text "]);
    await lines(page).first().click();
    await page.keyboard.press("Control+v");
    await expect.poll(() => shape(page)).toEqual([...three, ...three]);
  });

  test("task 245 · in a note, a toggle, a callout and lines that start as a list or a heading are the same when it is opened again", async ({
    page,
  }) => {
    await openNotes(page, [TEXT("b1", "Uno")]);
    const open = async () => {
      await openInTree(page, "Libros");
      await page
        .locator(".db-table")
        .getByRole("button", { name: "Título: Rayuela", exact: true })
        .click();
      await inFull(page);
    };
    await open();
    await copy(page, "", "- ▾ Viaje\n\n  Dentro\n\n> [!callout|⚠️] Ojo\n\n\\- 3 grados\n\n\\# x");
    await page.locator(".doc-tail").click();
    await page.keyboard.press("Control+v");
    const note = async () =>
      (await elsewhere(page, "GET", "api/data/rows/r1")).body.row.body as string;
    const said = "- ▾ Viaje\n\n  Dentro\n\n> [!callout|⚠️] Ojo\n\n\\- 3 grados\n\n\\# x\n";
    await expect.poll(note).toContain(said);
    await openInTree(page, "Notas");
    await expect(page.locator(".doc-title")).toHaveValue("Notas");
    await open();
    await expect
      .poll(async () => (await values(page)).slice(-5))
      .toEqual(["Viaje", "Dentro", "Ojo", "- 3 grados", "# x"]);
    await expect(page.locator(".blk-body.callout")).toContainText("⚠️");
    // Closed, it folds what is in it, there too when it is read again.
    await page.locator(".doc-blocks .blk", { hasText: "Viaje" }).locator(".blk-fold").click();
    await expect(lines(page).filter({ hasText: "Dentro" })).toHaveCount(0);
    await expect.poll(note).toContain("- ▸ Viaje\n\n  Dentro\n");
  });
});

test("t02-05 · two paragraphs copied here: another program gets «1936. Empieza» with no backslash, and pasted back here they are the same", async ({
  page,
}) => {
  await openNotes(page, [
    TEXT("b1", "1936. Empieza"),
    TEXT("b2", "Fin"),
    TEXT("b3", ""),
    TEXT("b4", ""),
  ]);
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    // The clipboard, as another program and a paste here read it.
    window.addEventListener("copy", (e) => {
      const d = (e as ClipboardEvent).clipboardData as DataTransfer;
      w.__clip = Object.fromEntries([...d.types].map((t) => [t, d.getData(t)]));
    });
  });
  const clip = () =>
    page.evaluate(() => (window as unknown as Record<string, Record<string, string>>).__clip);
  const pasteBack = () =>
    page.evaluate(() => {
      const data = new DataTransfer();
      const kept = (window as unknown as Record<string, Record<string, string>>).__clip ?? {};
      for (const [t, v] of Object.entries(kept)) data.setData(t, v);
      document.activeElement?.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
  // Its text selected across both, and then the blocks themselves.
  for (const [i, keys] of [
    ["Shift+ArrowDown", "Shift+End"],
    ["Escape", "Shift+ArrowDown"],
  ].entries()) {
    await lines(page).first().click();
    await page.keyboard.press("Home");
    for (const k of keys) await page.keyboard.press(k);
    await page.keyboard.press("Control+c");
    await expect
      .poll(async () => (await clip())?.["text/plain"]?.trim())
      .toBe("1936. Empieza\n\nFin");
    await page.keyboard.press("Escape");
    await lines(page)
      .nth(3 - i)
      .click();
    await pasteBack();
    await expect
      .poll(async () => (await saved(page)).filter((b) => b.text === "1936. Empieza").length)
      .toBe(i + 2);
  }
  expect((await saved(page)).every((b) => b.type === "text")).toBe(true);
});

test.describe("on a phone, in English", () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });

  test("problem 155 · what is pasted keeps its format, and its table fits the page", async ({
    page,
  }) => {
    await openApp(page, "/?still", { ...PAGE([TEXT("b1", "")]), language: "en" });
    await page
      .locator(".m-tabs")
      .getByRole("button", { name: /^Pages/ })
      .tap();
    await page.locator(".m-item-main", { hasText: "Notas" }).tap();
    await lines(page).first().tap();
    await page.evaluate(
      ([h, t]) => {
        const data = new DataTransfer();
        data.setData("text/html", h as string);
        data.setData("text/plain", t as string);
        document.activeElement?.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
        );
      },
      [HTML, PLAIN],
    );
    await expect.poll(() => saved(page)).toEqual([...MADE, { type: "text", text: "" }]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(412);
    // In a cell of it, two lines are one, and it is still the table (t02-10).
    await page.locator(".doc-blocks .md-table td").first().tap();
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData("text/plain", " de\ntrigo|centeno");
      document.activeElement?.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
      );
    });
    await lines(page).last().tap();
    await expect(page.locator(".doc-blocks .md-table td")).toHaveText([/de trigo\|centeno/, "2 €"]);
  });
});
