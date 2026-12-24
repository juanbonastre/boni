// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { inlineSpans, plainText } from "./inline.ts";
import { inCell, tableOf } from "./mdTable.ts";
import { blocksOfHtml, blocksOfText, copiedHere, inCellText } from "./pasteHtml.ts";

/** What is copied elsewhere, as blocks (task 238, D-67): the shapes real programs put on the clipboard. */
let n = 0;
const blocks = (html: string, above = 0) =>
  blocksOfHtml(html, () => `n${++n}`, above)?.map(({ id: _id, ...b }) => b) ?? null;
const text = (html: string) => {
  const b = blocks(html);
  expect(b).toHaveLength(1);
  return (b as { text: string }[])[0]?.text ?? "";
};

describe("task 245 · what is pasted from sheets, other editors and pages with buttons", () => {
  it("a sheet's hidden rows and columns stay out, however it hides them", () => {
    const table = (rows: string, cols = "") => blocks(`<table>${cols}${rows}</table>`);
    const said = [{ type: "text", text: "| a | c |\n| --- | --- |\n| 1 | 3 |" }];
    const row = (cells: string[], style = "") =>
      `<tr style="${style}">${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
    const all = row(["a", "b", "c"]) + row(["x", "y", "z"], "display:none") + row(["1", "2", "3"]);
    expect(table(all, '<colgroup><col><col style="display:none"><col></colgroup>')).toEqual(said);
    expect(table(all, '<colgroup><col><col style="visibility: collapse"></colgroup>')).toEqual(
      said,
    );
    // A sheet that says it twice: on the column and on each of its cells.
    const twice = (x: string[]) =>
      `<tr><td>${x[0]}</td><td style="display:none">${x[1]}</td><td>${x[2]}</td></tr>`;
    const cells = twice(["a", "b", "c"]) + twice(["1", "2", "3"]);
    expect(table(cells, '<colgroup><col><col style="display:none"><col></colgroup>')).toEqual(said);
    expect(table(cells)).toEqual(said);
    // A cell of several columns, the first of them hidden, keeps its words.
    expect(
      table(
        `<tr><td colspan="2">a</td><td>c</td></tr>${row(["0", "1", "3"])}`,
        '<colgroup><col style="display:none"><col><col></colgroup>',
      ),
    ).toEqual(said);
  });

  it("a button's words are the text's; the «Copy» of a block of code is not", () => {
    expect(text("<p>Pulsa <button>Guardar</button><button>Enviar</button>, y <b>ya</b></p>")).toBe(
      "Pulsa Guardar Enviar, y **ya**",
    );
    expect(blocks("<pre><button>Copy</button><code>a();</code></pre>")).toEqual([
      { type: "code", text: "a();" },
    ]);
  });

  it("only Boni's own copy is read as Boni's Markdown: another editor with the same engine keeps its format", () => {
    expect(
      copiedHere('<meta charset="utf-8"><div data-pm-slice="0 0 []">- a</div><div></div>'),
    ).toBe(true);
    const other =
      '<p data-pm-slice="1 1 []">Hola <strong>tú</strong></p><ul><li><p>x</p></li></ul>';
    expect(copiedHere(other)).toBe(false);
    expect(copiedHere("<div>a</div>")).toBe(false);
    expect(blocks(other)).toEqual([
      { type: "text", text: "Hola **tú**" },
      { type: "bullet", text: "x" },
    ]);
  });
});

describe("D-67 · what is pasted keeps its format as blocks and Markdown", () => {
  it("a web page: headings, words with format, links, lists inside lists, a quote, code and a rule", () => {
    expect(
      blocks(`<meta charset='utf-8'><h1 style="font-weight:700">Guía <b>breve</b></h1>
<p>Un párrafo con <strong>negrita</strong>, <em>cursiva</em>,
  <del>tachado</del>, <code>npm test</code> y <a href="https://example.com/a">un enlace</a>.</p>
<ul><li>Uno<ul><li>Dentro</li></ul><ul><li>También</li></ul></li><li>Dos</li></ul>
<ol><li><p>Primero</p></li><li><p>Segundo</p></li></ol>
<blockquote><p>Una cita</p><p>de dos líneas</p></blockquote>
<pre><code class="language-ts">const a = 1;\n  b();\n</code></pre>
<hr><h5>Final</h5>`),
    ).toEqual([
      { type: "heading", text: "Guía breve", level: 1 },
      {
        type: "text",
        text: "Un párrafo con **negrita**, *cursiva*, ~~tachado~~, `npm test` y [un enlace](https://example.com/a).",
      },
      { type: "bullet", text: "Uno" },
      { type: "bullet", text: "Dentro", indent: 1 },
      { type: "bullet", text: "También", indent: 1 },
      { type: "bullet", text: "Dos" },
      { type: "numbered", text: "Primero" },
      { type: "numbered", text: "Segundo" },
      { type: "quote", text: "Una cita\nde dos líneas" },
      { type: "code", text: "const a = 1;\n  b();", lang: "ts" },
      { type: "divider" },
      { type: "heading", text: "Final", level: 3 },
    ]);
  });

  it("Google Docs: its wrapper in <b> is not bold, a span's own style is, and a list hangs from the list", () => {
    expect(
      blocks(
        `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:400;font-style:normal;text-decoration:none;white-space:pre-wrap;">Hola </span><span style="font-weight:700;white-space:pre-wrap;">a todos</span></p><ul><li dir="ltr" aria-level="1"><p role="presentation"><span style="font-weight:400;">uno</span></p></li><ul><li aria-level="2"><p><span style="font-style:italic">dos</span></p></li></ul></ul><br><ul><li role="checkbox" aria-checked="true"><p>hecho</p></li><li role="checkbox" aria-checked="false"><p>por hacer</p></li></ul></b>`,
      ),
    ).toEqual([
      { type: "text", text: "Hola **a todos**" },
      { type: "bullet", text: "uno" },
      { type: "bullet", text: "*dos*", indent: 1 },
      { type: "todo", text: "hecho", done: true },
      { type: "todo", text: "por hacer" },
    ]);
  });

  it("Word: its lists are paragraphs with their level, the dot or number apart", () => {
    const p = (level: number, mark: string, words: string) =>
      `<p class=MsoListParagraph style='margin-left:36pt;mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:Symbol'><span style='mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]>${words}<o:p></o:p></p>`;
    expect(
      blocks(
        `<html><head><style>p{color:red}</style></head><body><!--StartFragment--><h2>Acta</h2>${p(1, "·", "Pan")}${p(2, "o", "Integral")}${p(1, "1.", "Leche")}<p class=MsoNormal><o:p>&nbsp;</o:p></p><p class=MsoNormal><b>Fin<o:p></o:p></b></p><!--EndFragment--></body></html>`,
      ),
    ).toEqual([
      { type: "heading", text: "Acta", level: 2 },
      { type: "bullet", text: "Pan" },
      { type: "bullet", text: "Integral", indent: 1 },
      { type: "numbered", text: "Leche" },
      { type: "text", text: "**Fin**" },
    ]);
  });

  it("GitHub's boxes to tick; a table is one Boni paints, its bars escaped and its cells that span kept apart", () => {
    const got = blocks(
      `<ul><li class="task-list-item"><input type="checkbox" checked> Hecho</li><li><input type="checkbox"> Por hacer</li></ul><table><thead><tr><th>Mes</th><th>Total</th></tr></thead><tbody><tr><td rowspan="2">Ene</td><td><b>1</b>|2</td></tr><tr><td>a<br>b</td></tr><tr><td colspan="2">Todo</td></tr></tbody></table>`,
    );
    expect(got?.slice(0, 2)).toEqual([
      { type: "todo", text: "Hecho", done: true },
      { type: "todo", text: "Por hacer" },
    ]);
    const t = tableOf((got as { text: string }[])[2]?.text ?? "");
    expect(t?.head.map((c) => c.text)).toEqual(["Mes", "Total"]);
    expect(t?.rows.map((r) => r.map((c) => c.text))).toEqual([
      ["Ene", "**1**|2"],
      ["", "a b"],
      ["Todo", ""],
    ]);
  });

  it("a table longer than a block takes goes on in another under the same head; one that only places things is its lines", () => {
    const rows = Array.from(
      { length: 400 },
      (_, i) => `<tr><td>Fila ${i}</td><td>${"x".repeat(20)}</td></tr>`,
    );
    const got = blocks(`<table><tr><th>A</th><th>B</th></tr>${rows.join("")}</table>`) as {
      text: string;
    }[];
    expect(got.length).toBeGreaterThan(1);
    for (const b of got) {
      expect(b.text.length).toBeLessThanOrEqual(5000);
      expect(tableOf(b.text)?.head.map((c) => c.text)).toEqual(["A", "B"]);
    }
    expect(got.reduce((s, b) => s + (tableOf(b.text)?.rows.length ?? 0), 0)).toBe(400);
    expect(
      blocks(
        `<table><tr><td><table><tr><td><b>Hola</b></td></tr></table></td><td>Adiós</td></tr></table>`,
      ),
    ).toEqual([
      { type: "text", text: "**Hola**" },
      { type: "text", text: "Adiós" },
    ]);
  });

  it("with no format it is its plain text, as is what an editor of code copies; so is more than a page takes", () => {
    expect(blocks("<p>Una</p><p>Dos</p>")).toBeNull();
    expect(blocks('<span style="color:red;font-size:20px">Roja</span>')).toBeNull();
    expect(blocks("solo texto")).toBeNull();
    expect(blocks("<table><tr><td>una</td></tr><tr><td>dos</td></tr></table>")).toBeNull();
    expect(
      blocks(
        '<div style="font-family:monospace;white-space: pre;"><div><span style="font-weight:bold">if</span> (a)</div></div>',
      ),
    ).toBeNull();
    expect(blocks("<ul>" + "<li>x</li>".repeat(1001) + "</ul>")).toBeNull();
  });

  it("the words are never changed: their own marks are escaped, and a format Markdown cannot say there goes without it", () => {
    for (const [html, words] of [
      ["<p><b>a</b> 2*3*4 y _x_ y [[Nota]] y `c`</p>", "a 2*3*4 y _x_ y [[Nota]] y `c`"],
      ["<p>pala<b>bra</b>s</p>", "palabras"],
      ["<p>«<b>¡Hola!</b>»dijo</p>", "«¡Hola!»dijo"],
      ["<p><b>uno</b><i>dos</i><b>tres</b></p>", "unodostres"],
      ["<p><b>hola </b><i> adiós</i></p>", "hola adiós"],
      ["<p><code>a`b</code> y <b><i>las dos</i></b> 😀<s>😀 no</s></p>", "a`b y las dos 😀😀 no"],
      ['<p><a href="https://example.com/a_(b)">x*y*</a></p>', "x*y*"],
    ] as const)
      expect(plainText(text(html)), html).toBe(words);
    expect(text("<p><b>a</b> 2*3*4</p>")).toBe("**a** 2\\*3\\*4");
    expect(text("<p><b><i>las dos</i></b></p>")).toBe("***las dos***");
    expect(inlineSpans(text("<p>«<b>¡Hola!</b>»dijo</p>")).map((s) => s.kind)).toEqual(["strong"]);
  });

  it("only web addresses are links; nothing of a script, an image or what is hidden comes in", () => {
    expect(
      blocks(
        `<p><b>Mira</b> <a href="javascript:alert(1)">esto</a>, <a href="mailto:a@example.com">escribe</a> y <a href="https://example.com/x">https://example.com/x</a><script>alert(1)</script><img src="https://example.com/i.png" alt="foto" onerror="alert(1)"><span style="display:none">oculto</span></p>`,
      ),
    ).toEqual([{ type: "text", text: "**Mira** esto, escribe y https://example.com/x" }]);
  });

  it("a list written by hand among words with format is a list, and lines apart are blocks apart", () => {
    expect(blocks("<div>- pan<br>- <b>leche</b><br><br>1. uno</div>")).toEqual([
      { type: "bullet", text: "pan" },
      { type: "bullet", text: "**leche**" },
      { type: "numbered", text: "uno" },
    ]);
  });

  it("no words are left behind: a table's title, what is loose in a list, a formula (once)", () => {
    expect(
      blocks(
        `<table><caption>Ventas de <b>ejemplo</b></caption><tr><th>Mes</th><th>Total</th></tr><tr><td>Mayo</td><td>3</td></tr></table><ul>Suelto<li>Uno</li></ul><p>Con <span class="katex"><span><math><semantics><mrow><mi>a</mi><mo>+</mo><mn>1</mn></mrow><annotation>a+1</annotation></semantics></math></span><span aria-hidden="true">a+1</span></span> basta</p>`,
      ),
    ).toEqual([
      { type: "text", text: "Ventas de **ejemplo**" },
      { type: "text", text: "| Mes | Total |\n| --- | --- |\n| Mayo | 3 |" },
      { type: "text", text: "Suelto" },
      { type: "bullet", text: "Uno" },
      { type: "text", text: "Con a+1 basta" },
    ]);
  });
});

describe("what is pasted keeps every word (task 244)", () => {
  /** A paragraph or a heading of Word's in a list: its number or dot apart, in a span of its own. */
  const word = (tag: string, level: number, mark: string, words: string, font = "Calibri") =>
    `<${tag} style='mso-list:l0 level${level} lfo1'><![if !supportLists]><span style='font-family:${font}'><span style='mso-list:Ignore'>${mark}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;\n </span></span></span><![endif]>${words}<o:p></o:p></${tag}>`;
  const plain = (text: string, above = 0) =>
    blocksOfText(text, above).map(({ id: _id, ...b }) => b);

  it("t02-03 · Word's own numbers stay in a heading, and a label that no list of ours shows, in its line", () => {
    expect(
      blocks(
        [
          word("h1", 1, "1.", "Objeto"),
          word("h2", 2, "1.2.", "Alcance"),
          word("p", 1, "Artículo 1.", "El <b>objeto</b>"),
          word("p", 1, "Cláusula 3ª.", "Precio"),
          word("p", 3, "1.2.3.", "Plazos"),
          word("p", 1, "1.", "Pan"),
          word("p", 2, "a)", "Integral"),
          word("p", 1, "2.", "Leche"),
          word("p", 1, "7.", "Sal"),
          word("p", 1, "·", "Con punto", "Symbol"),
          word("p", 1, "o", "Con redondel", '"Courier New"'),
          word("p", 1, "§", "Con cuadro", "Wingdings"),
          word("p", 1, "v", "Con rombo", "Wingdings"),
        ].join(""),
      ),
    ).toEqual([
      { type: "heading", text: "1. Objeto", level: 1 },
      { type: "heading", text: "1.2. Alcance", level: 2 },
      { type: "text", text: "Artículo 1. El **objeto**" },
      { type: "text", text: "Cláusula 3ª. Precio" },
      { type: "text", text: "1.2.3. Plazos", indent: 2 },
      { type: "numbered", text: "Pan" },
      { type: "text", text: "a) Integral", indent: 1 },
      { type: "numbered", text: "Leche" },
      { type: "text", text: "7. Sal" },
      { type: "bullet", text: "Con punto" },
      { type: "bullet", text: "Con redondel" },
      { type: "bullet", text: "Con cuadro" },
      { type: "bullet", text: "Con rombo" },
    ]);
    // In a table's cell too.
    expect(
      text(
        `<table><tr><td>${word("p", 2, "1.2.", "Objeto")}</td><td>${word("p", 1, "·", "x", "Symbol")}</td></tr><tr><td>a</td><td>b</td></tr></table>`,
      ),
    ).toBe("| 1.2. Objeto | x |\n| --- | --- |\n| a | b |");
  });

  it("t02-04 · an emoji that is a picture is its emoji; a photo leaves nothing", () => {
    for (const [html, md] of [
      [
        'Hola <b>Ana</b> <img src="https://example.com/1f389.png" alt="🎉"> nos vemos',
        "Hola **Ana** 🎉 nos vemos",
      ],
      ['<b>¡Bien!</b> <img alt=":tada:" src="x"><img alt=":-)" src="x">', "**¡Bien!** :tada::-)"],
      [
        '<b>De</b> <picture><source srcset="x"><img alt="🇪🇸"></picture> a <img alt="1️⃣">',
        "**De** 🇪🇸 a 1️⃣",
      ],
      ['<b>Viaje</b> a <img width="16" height="11" alt="Francia" src="x">', "**Viaje** a Francia"],
      [
        '<b>Foto</b> <img alt="Vista del puerto" width="640"><img alt="foto"><img><img alt="">',
        "**Foto**",
      ],
      ['<b>Nada</b> <img alt="🎉" style="display:none">', "**Nada**"],
      [`<b>Largo</b> <img width="16" alt="${"x".repeat(300)}">`, "**Largo**"],
    ] as const)
      expect(text(`<p>${html}</p>`), html).toBe(md);
    // A picture alone is that picture, not its words.
    expect(blocks('<img src="https://example.com/a.png" alt="🎉">')).toBeNull();
  });

  it("t02-05 · a paragraph that starts with a year keeps it; a list is one when it counts as ours do", () => {
    expect(plain("1936. Empieza la guerra\n1939. Acaba")).toEqual([
      { type: "text", text: "1936. Empieza la guerra" },
      { type: "text", text: "1939. Acaba" },
    ]);
    expect(plain("1. pan\n2. leche\n  1. entera\n  2. fresca\n3. sal")).toEqual([
      { type: "numbered", text: "pan" },
      { type: "numbered", text: "leche" },
      { type: "numbered", text: "entera", indent: 1 },
      { type: "numbered", text: "fresca", indent: 1 },
      { type: "numbered", text: "sal" },
    ]);
    // Markdown's own way of writing a list with every number the same.
    expect(plain("1. a\n1. b\n1. c").map((b) => b.type)).toEqual(Array(3).fill("numbered"));
    expect(plain("1. a\n3. c\n\nAparte\n\n2) b")).toEqual([
      { type: "numbered", text: "a" },
      { type: "text", text: "3. c" },
      { type: "text", text: "Aparte" },
      { type: "text", text: "2) b" },
    ]);
    // Where a list of two items goes on.
    expect(plain("3. c\n4. d", 2).map((b) => b.type)).toEqual(["numbered", "numbered"]);
    expect(blocks("<p>1936. <b>Empieza</b></p><p>1. pan</p><p>2. sal</p>")).toEqual([
      { type: "text", text: "1936. **Empieza**" },
      { type: "numbered", text: "pan" },
      { type: "numbered", text: "sal" },
    ]);
    const list = '<ol start="5"><li>Cinco<ul><li>dentro</li></ul></li><li>Seis</li></ol>';
    expect(blocks(list)).toEqual([
      { type: "text", text: "5. Cinco" },
      { type: "bullet", text: "dentro", indent: 1 },
      { type: "text", text: "6. Seis" },
    ]);
    expect(blocks(list, 4)?.map((b) => b.type)).toEqual(["numbered", "bullet", "numbered"]);
    expect(blocks('<ol start="1"><li>a</li><li>b</li><li value="9">c</li></ol>')).toEqual([
      { type: "numbered", text: "a" },
      { type: "numbered", text: "b" },
      { type: "text", text: "9. c" },
    ]);
  });

  it("t02-06 · a link with < or > in its address is a link, and the rest of its line keeps its format", () => {
    expect(
      text(
        `<p>Pago <b>urgente</b>: <a href=https://example.com/ok>factura</a> y <a href='https://example.com/?q=<x>'>otra</a></p>`,
      ),
    ).toBe(
      "Pago **urgente**: [factura](https://example.com/ok) y [otra](https://example.com/?q=%3Cx%3E)",
    );
    // One that Markdown cannot hold goes without its address, alone.
    expect(
      text(
        '<p>Pago <b>urgente</b>: <a href="https://example.com/ok">factura</a> y <a href="https://example.com/a)b(c">otra</a></p>',
      ),
    ).toBe("Pago **urgente**: [factura](https://example.com/ok) y otra");
  });

  it("t02-10 · in a table's cell it is one line, its bars escaped", () => {
    expect(inCellText("x|y")).toBe("x\\|y");
    expect(inCellText("uno\n\n  dos \n")).toBe("uno dos");
    expect(inCellText(" ya \\| está ")).toBe(" ya \\| está ");
    expect(inCellText("C:\\")).toBe("C:\\\\");
    const t = "Antes\n| a | b |\n|---|---|\n| 1 |  |";
    const at = (words: string, by = 0) => t.indexOf(words) + by;
    expect(inCell(t, at("a |"), at("a |", 1))).toBe(true);
    expect(inCell(t, at("1 |", 1), at("1 |", 1))).toBe(true);
    expect(inCell(t, t.length - 2, t.length - 2)).toBe(true);
    for (const [a, b] of [
      [0, 0],
      [at("| a"), at("| a")],
      [at("a |"), at("b |")],
      [at("---"), at("---", 1)],
      [t.length, t.length],
      [0, t.length],
    ] as const)
      expect(inCell(t, a, b), `${a}-${b}`).toBe(false);
    expect(inCell("a | b", 0, 0)).toBe(false);
  });
});
