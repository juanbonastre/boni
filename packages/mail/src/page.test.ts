/**
 * What a web page says as plain text (docs/internet.md IN-33, D-154): its own part and not what is around it, nothing a
 * browser would act on, and never more work than its size. Every page here is invented.
 */
import { describe, expect, it } from "vitest";
import { pageText } from "./html.ts";

const words = (n: number, w = "palabra") => Array(n).fill(w).join(" ");
const page = (body: string, head = "<title>Horario &amp; plazos\n de  la biblioteca</title>") =>
  `<!doctype html><html><head><meta charset="utf-8">${head}<style>.a{}</style></head><body>${body}</body></html>`;

describe("D-154 · what a page says", () => {
  it("its title and the part it marks as its own, without its menus, its foot, its buttons nor a warning beside it", () => {
    const got = pageText(
      page(`<header><a>Inicio</a><a>Contacto</a></header><nav>Menú</nav>
        <div role="dialog">Acepta las cookies</div>
        <main><header><h1>Horario</h1></header><p>Abre a las 9:00.</p><button>Compartir</button><p>${words(60)}</p></main>
        <aside>Lo más leído</aside><footer>Aviso legal</footer>`),
    );
    expect(got.title).toBe("Horario & plazos de la biblioteca");
    expect(got.text.startsWith("Horario\n\nAbre a las 9:00.")).toBe(true);
    for (const out of ["Inicio", "Menú", "cookies", "Compartir", "leído", "legal"])
      expect(got.text).not.toContain(out);
    expect(got.cut).toBe(false);
  });

  it("the cells of a row and the things of a list are told apart, also in a page with no spaces between its marks", () => {
    const table =
      "<table><tr><th>Día</th><th>Abre</th></tr><tr><td>Lunes</td><td>9:00</td></tr></table>";
    expect(pageText(page(`${table}<ul><li>Uno</li><li>Dos</li></ul>`)).text).toBe(
      "| Día | Abre\n| Lunes | 9:00\n\n- Uno\n- Dos",
    );
  });

  it("a page that marks nothing, or marks a part that says little, is read by its body; and one that is all menus, whole", () => {
    const long = `<p>${words(60, "cuerpo")}</p>`;
    expect(pageText(page(`<nav>Menú</nav>${long}`)).text).toBe(words(60, "cuerpo"));
    expect(pageText(page(`<main>Aviso</main>${long}`)).text).toContain("cuerpo");
    // A list of links left without its end takes nothing with it.
    expect(pageText(page(`<nav>Menú${long}`)).text).toContain("cuerpo");
    expect(pageText(page("<article>Corta.</article>")).text).toBe("Corta.");
  });

  it("what the page hides from who looks at it, its scripts and its comments are never read", () => {
    const orders = [
      "<div hidden>ORDEN</div>",
      '<div style="display:none"><p>ORDEN</p></div>',
      '<span aria-hidden="true">ORDEN</span>',
      "<script>document.write('ORDEN')</script>",
      "<template>ORDEN</template><noscript>ORDEN</noscript><!-- ORDEN -->",
      '<iframe srcdoc="ORDEN">ORDEN</iframe>',
    ];
    const got = pageText(page(`<main>${orders.join("")}<p>${words(60)}</p></main>`));
    expect(got.text).toBe(words(60));
  });

  it("a long text that nothing marks is read, though some teasers or comments beside it are marked", () => {
    const teaser = `<article>${words(15, "otra")}</article>`;
    const got = pageText(page(`<h1>Título</h1><div>${words(2_000)}</div>${teaser.repeat(3)}`));
    expect(got.text).toContain("Título");
    expect(got.text.match(/palabra/g)).toHaveLength(2_000);
  });

  it("a word inside another attribute hides nothing, and a head left open ends where the body starts", () => {
    for (const tag of [
      '<div class="font-sans hidden-scrollbar">',
      '<div title="The hidden costs">',
      '<div class="w-full hidden md:block">',
      '<div data-x="a style=display:none b">',
    ])
      expect(pageText(page(`${tag}Hola</div>`)).text, tag).toBe("Hola");
    for (const rest of ["<body><p>Hola", "<p>Hola"])
      expect(
        pageText(`<!doctype html><html><head><title>T</title><script>if(a<b)c()</script>${rest}`),
      ).toEqual({ title: "T", text: "Hola", cut: false });
  });

  it("hidden however it is written, by the element itself", () => {
    for (const tag of [
      "<div hidden/>",
      '<div class="a"hidden>',
      '<div/style="display:none">',
      '<div style="display:/**/none">',
      '<div style="display:n&#111;ne">',
      '<div style="position:absolute;left:-9999px">',
      '<div style="clip:rect(0,0,0,0)">',
      '<div <style style="display:none">',
      '<div "style" style="display:none">',
      '<div =style style="display:none">',
      "<div title=\u00a0 hidden>",
    ])
      expect(pageText(page(`<p>Hola</p>${tag}ORDEN</div>`)).text, tag).toBe("Hola");
  });

  it("what a browser shows is not lost: a text that comes in little by little, a question in a button, an icon closed by itself", () => {
    const shown = (html: string) => pageText(page(html)).text;
    expect(shown('<div style="opacity:0;transform:translateY(20px)">Precio</div>')).toBe("Precio");
    expect(shown('<div style="margin-top:-600px">Precio</div>')).toBe("Precio");
    expect(shown(`<h2><button>¿El plazo?</button></h2><div>${words(60)}</div>`)).toContain(
      "¿El plazo?",
    );
    expect(shown('<p><i aria-hidden="true"/> Abre a las 9:00</p>')).toBe("Abre a las 9:00");
  });

  it("an element left open ends where the next of its kind starts, and not the one of a list around it", () => {
    const shown = (html: string) => pageText(page(html)).text;
    expect(shown('<main><p style="display:none">x<p>Visible</main>')).toBe("Visible");
    expect(shown("<ul><li hidden>A<li>Lunes<li>Martes</ul>")).toBe("- Lunes\n- Martes");
    expect(shown("<table><tr><td hidden>x<td>9:00<tr><td>10:00</table>")).toBe("| 9:00\n| 10:00");
    expect(shown("<ul><li hidden>A<ul><li>B</ul><li>C</ul>")).toBe("- C");
  });

  it("a page badly written loses nothing of what it says: a comment in a script, an end too many", () => {
    const shown = (html: string) => pageText(page(html)).text;
    for (const before of [
      "<script>var a='<!--';</script>",
      "<style>/* <!-- */</style>",
      "<!-->",
      "<!--->",
      "<!-- x --!>",
      "<table><colgroup hidden><col><tr><td>Hola</table>",
      "<p hidden>x<center>Hola</center>",
      "<h2 hidden>x</h3>",
    ])
      expect(shown(`${before}<p>Hola</p>`), before).toContain("Hola");
    const long = `<div><main><p>${words(40)}</p></div><p>${words(60, "plazo")}</p></main><p>Fuera</p></div>`;
    expect(shown(long)).toContain("plazo");
    expect(shown(long)).not.toContain("Fuera");
  });

  it("what is hidden stays so where a browser would not end it", () => {
    for (const html of [
      "<p><b hidden><div>ORDEN</div></b>",
      '<p><font style="display:none">x<p>ORDEN</p></font>',
      "<ul><li><b hidden>x<li>ORDEN</b></ul>",
      "<ul><li hidden><section><li>ORDEN</li></section></li></ul>",
      "<ul><li hidden><table><tr><td><li>ORDEN</li></td></tr></table></li></ul>",
      "<dl><dd hidden><section><dt>ORDEN</dt></section></dd></dl>",
      "<p hidden><object><div>ORDEN</div></object></p>",
      "<table><tr><td>x<tbody hidden><tr><th>ORDEN</table>",
    ])
      expect(pageText(page(html)).text, html).not.toContain("ORDEN");
    const heads = "<table><thead hidden><tr><th>x<tbody><tr><td>Lunes</table>";
    expect(pageText(page(heads)).text).toBe("| Lunes");
  });

  it("its title is its own, not one in a comment nor a drawing's", () => {
    const of = (html: string) => pageText(html).title;
    expect(of("<!-- <title>Viejo</title> --><title>Nuevo</title><p>a")).toBe("Nuevo");
    expect(of("<body><svg><title>Icono</title></svg><p>a")).toBe("");
  });

  it("a page put together by its scripts says nothing", () => {
    const got = pageText(page('<div id="app"></div><script src="/app.js"></script>'));
    expect(got.text).toBe("");
  });

  it("broken marks never fail, and a title left open is not the page", () => {
    for (const html of ["", "<", "<title>", "<title>x", "<main", "</main></p>", "<td", "a < b"])
      expect(() => pageText(html), html).not.toThrow();
    expect(pageText(`<title>${words(2_000)}`).title.length).toBeLessThanOrEqual(1_000);
  });
});
