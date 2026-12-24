// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { inlineSpans, plainText } from "./inline.ts";
import { tableOf } from "./mdTable.ts";
import { blocksOfHtml } from "./pasteHtml.ts";

/** What is copied elsewhere, as blocks (task 238, D-67): the shapes real programs put on the clipboard. */
let n = 0;
const blocks = (html: string) =>
  blocksOfHtml(html, () => `n${++n}`)?.map(({ id: _id, ...b }) => b) ?? null;
const text = (html: string) => {
  const b = blocks(html);
  expect(b).toHaveLength(1);
  return (b as { text: string }[])[0]?.text ?? "";
};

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
