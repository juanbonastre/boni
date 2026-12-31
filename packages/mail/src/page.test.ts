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
    ])
      expect(pageText(page(`<p>Hola</p>${tag}ORDEN</div>`)).text, tag).toBe("Hola");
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
