/**
 * What is copied from a web page, a mail or a document, as a page's blocks (task 238, D-67): its headings, lists, boxes
 * to tick, quotes, code, tables and lines are blocks, and its bold, italics, struck words, code and links the Markdown
 * a person would write. The HTML is only read, in a document apart that runs, loads and paints nothing; its
 * colours, fonts, images and everything else are left behind (an emoji drawn as a picture is its emoji). With nothing
 * of that in it, it is no more than its plain text (null), which goes in as ever (`blocksOfText`). No word is lost: a
 * number that a list of Boni's would not show there («1936.», «Artículo 1.», «1.2.3.») stays in its line (task 244).
 */
import { markdownToBlocks, PAGE_LIMITS, readMarkdown } from "@boni/views";
import type { Page } from "./agent.ts";
import { destText, opensOutside, readInline } from "./inline.ts";

type Block = Page["spec"]["blocks"][number];

const STRONG = 1;
const EM = 2;
const STRIKE = 4;
const CODE = 8;
/** A character with the formats it has. */
interface Ch {
  c: string;
  f: number;
  href: string;
}
interface Style {
  f: number;
  href: string;
  /** Its spaces and line ends are said as they are (`white-space: pre…`). */
  pre: boolean;
}
/** What the words being read are, once their line ends. */
interface Line {
  kind: "text" | "heading" | "bullet" | "numbered" | "todo" | "quote";
  level?: 1 | 2 | 3;
  indent?: number;
  done?: boolean;
  /** Its number or label as it was written («5.», «Artículo 1.»), where it was. */
  label?: string;
}
/** A numbered item as it was written: its number (NaN: a label no list shows) and its line with it. */
interface Said {
  n: number;
  text: string;
}

/** Never words of the text: what draws, plays or is filled in, and a formula's source beside the formula. */
const SKIPPED = new Set(
  "head style script title template noscript svg annotation annotation-xml video audio canvas iframe object select textarea input".split(
    " ",
  ),
);
/**
 * Whether this HTML is what Boni's editor of text puts on the clipboard: its engine's mark on bare boxes. Other editors
 * made with the same engine leave the mark on paragraphs and lists of their own, which are a format to keep (task 245).
 */
export const copiedHere = (html: string): boolean =>
  html.includes("data-pm-slice") && !/<(?!\/?(?:html|head|body|meta|div)\b|!--)/i.test(html);

/** What starts and ends a line. */
const BLOCKS = new Set(
  "address article aside blockquote body center dd details dialog div dl dt fieldset figcaption figure footer form header hgroup html legend li main nav ol p section summary table tbody td tfoot th thead tr ul".split(
    " ",
  ),
);
const TEXT = 3;
const ELEMENT = 1;
const MAX_INDENT = 4;

const cssOf = (el: Element) => (el.getAttribute("style") ?? "").toLowerCase();
/** A property of an element's own style (read as text: no style is ever applied). */
function css(style: string, name: string): string {
  for (const part of style.split(";")) {
    const at = part.indexOf(":");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return "";
}
const hidden = (el: Element, style: string) =>
  el.hasAttribute("hidden") ||
  css(style, "display") === "none" ||
  css(style, "visibility") === "collapse" ||
  css(style, "mso-hide") === "all" ||
  css(style, "mso-list") === "ignore" ||
  // A formula drawn beside itself (KaTeX): once is enough.
  (el.getAttribute("aria-hidden") === "true" && !!el.parentElement?.querySelector("math"));
/** A column that is not seen, by its `<col>`: how many it says it is of, from the first. */
function hiddenColumns(table: Element): Set<number> {
  const out = new Set<number>();
  let at = 0;
  const cols = children(table).flatMap((x) => (tagOf(x) === "colgroup" ? children(x) : [x]));
  for (const col of cols) {
    if (tagOf(col) !== "col") continue;
    const n = span(col, "span");
    const style = cssOf(col);
    const gone = hidden(col, style) || css(style, "visibility") === "collapse";
    for (let k = 0; k < n; k++, at++) if (gone) out.add(at);
  }
  return out;
}
const kept = (ws: string) => ws.startsWith("pre") || ws === "break-spaces";

/** The formats inside an element: its tag's, then what its own style says over it. */
function styled(el: Element, tag: string, style: string, was: Style): Style {
  let f = was.f;
  if (tag === "b" || tag === "strong") f |= STRONG;
  if (tag === "i" || tag === "em") f |= EM;
  if (tag === "s" || tag === "strike" || tag === "del") f |= STRIKE;
  if (tag === "code" || tag === "kbd" || tag === "samp" || tag === "tt") f |= CODE;
  const weight = css(style, "font-weight");
  if (weight) {
    const heavy = weight.startsWith("bold") || Number.parseInt(weight, 10) >= 600;
    f = heavy ? f | STRONG : f & ~STRONG;
  }
  const slant = css(style, "font-style");
  if (slant) f = /^(italic|oblique)/.test(slant) ? f | EM : f & ~EM;
  if (/line-through/.test(css(style, "text-decoration") + css(style, "text-decoration-line")))
    f |= STRIKE;
  let href = was.href;
  if (tag === "a") {
    const to = (el.getAttribute("href") ?? "").trim();
    // As a browser writes them: Markdown holds an address with neither.
    href = opensOutside(to) ? to.replace(/</g, "%3C").replace(/>/g, "%3E") : "";
  }
  const ws = css(style, "white-space");
  return { f, href, pre: ws ? kept(ws) : was.pre };
}

const children = (el: Element) => [...el.children];
const tagOf = (el: Element) => el.tagName.toLowerCase();

/** What a picture among words says in their place: an emoji's, or that of one as small as a letter; "" for any other. */
function altOf(img: Element, style: string): string {
  const alt = (img.getAttribute("alt") ?? "").trim();
  if (!alt || alt.length > 30) return "";
  const sizes = ["width", "height"].map((x) =>
    Number.parseFloat(css(style, x) || (img.getAttribute(x) ?? "")),
  );
  const emoji =
    /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(alt) ||
    /^:[\w+-]+:$/.test(alt) ||
    !WORD.test(alt);
  return emoji || sizes.some((n) => n > 1 && n <= 32) ? alt : "";
}

/** What Word writes before a paragraph of a list by itself («1.2.», «Artículo 1.»); "" for a dot or a sign. */
function wordLabel(el: Element): string {
  const mark = [...el.querySelectorAll("[style]")].find(
    (x) => css(cssOf(x), "mso-list") === "ignore",
  );
  const said = (mark?.textContent ?? "").replace(/\s+/g, " ").trim();
  if (!mark || !WORD.test(said)) return "";
  // Its fonts of signs draw a letter as a square, an arrow…
  const fonts = [mark, mark.parentElement].map((x) => (x ? css(cssOf(x), "font-family") : ""));
  const sign = said === "o" || /symbol|dings|courier/.test(fonts.join(" "));
  return sign && [...said].length === 1 ? "" : said;
}

/** The number a label is, as a list of Boni's shows it; NaN for any other. */
const numberOf = (label: string) =>
  Number(/^\(?([1-9]\d{0,8})[.)]?$/.exec(label)?.[1] ?? Number.NaN);
/**
 * Items whose number is not the one their list would show are a line of text with it. A list starts at 1, or goes on
 * from the `above` items it lands under; one with every number 1 is Markdown's.
 */
function counted(
  blocks: readonly Block[],
  said: ReadonlyMap<string, Said>,
  above: number,
): Block[] {
  /** The last number of the list at each depth. */
  const last: number[] = [];
  let top = true;
  return blocks.map((b) => {
    const depth = ("indent" in b && b.indent) || 0;
    const from = top && !depth ? above : 0;
    if (!depth) top = false;
    if (b.type !== "numbered") {
      last.length = Math.min(last.length, depth);
      return b;
    }
    const was = last[depth];
    const next = (was ?? from) + 1;
    const own = said.get(b.id);
    if (own && own.n !== next && !(own.n === 1 && (was ?? 1) === 1)) {
      last.length = Math.min(last.length, depth);
      return { ...b, type: "text", text: own.text } as Block;
    }
    last.length = Math.min(last.length, depth + 1);
    last[depth] = own?.n ?? next;
    return b;
  });
}

/** The blocks of a plain text copied elsewhere, read as Markdown. `above`: the items of the list it lands under. */
export function blocksOfText(text: string, above = 0): Block[] {
  const { blocks, source } = readMarkdown(text);
  const said = new Map<string, Said>();
  for (const b of blocks) {
    const at = source.spans.get(b.id);
    if (b.type !== "numbered" || !at) continue;
    const label = /^\s*(\d+[.)])/.exec(text.slice(at.from, at.to))?.[1] ?? "";
    said.set(b.id, { n: numberOf(label), text: `${label} ${b.text}` });
  }
  return counted(blocks, said, above);
}

/** A cell's words with their bars escaped, which would end it. */
const barred = (s: string) =>
  s.replace(/(?<!\\)(\\*)\|/g, (_m, b: string) => `${b.length % 2 ? b : `${b}\\`}|`);
/** A text as a table's cell says it: in one line, and nothing in it ends the cell. */
export function inCellText(text: string): string {
  const line = text.includes("\n")
    ? text
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .join(" ")
    : text;
  const said = barred(line);
  // A `\` at its end would escape the bar after it.
  return (/(?<!\\)\\+$/.exec(said)?.[0].length ?? 0) % 2 ? `${said}\\` : said;
}

/**
 * The blocks the copied HTML says, or null when it says no more than its plain text. `above`: the items of the list it
 * lands under.
 */
export function blocksOfHtml(html: string, newId: () => string, above = 0): Block[] | null {
  if (!html.includes("<")) return null;
  const body = new DOMParser().parseFromString(html, "text/html").body;
  // An editor of code copies its lines as they look, colours and all: they are plain text.
  const first = body.children.length === 1 ? (body.firstElementChild as Element) : null;
  if (first && tagOf(first) !== "pre" && kept(css(cssOf(first), "white-space"))) return null;

  const out: Block[] = [];
  let chars: Ch[] = [];
  let formatted = false;
  let line: Line = { kind: "text" };
  const put = (b: Block) => out.push(b);
  /** The numbered items whose number was written, by their block's id. */
  const said = new Map<string, Said>();
  const indent = (): { indent?: 1 | 2 | 3 | 4 } =>
    line.indent ? { indent: line.indent as 1 | 2 | 3 | 4 } : {};

  /** The words read until now are a line: a block of its kind. */
  const flush = () => {
    let words = tidy(chars);
    chars = [];
    if (!words.length) return;
    const own = words;
    if (line.label) words = [...plainChars(`${line.label} `), ...words];
    const heading =
      line.kind === "heading" ? inlineOf(words.map((x) => ({ ...x, f: x.f & ~STRONG }))) : "";
    if (heading && heading.length <= PAGE_LIMITS.heading) {
      formatted = true;
      put({ id: newId(), type: "heading", text: heading, level: line.level ?? 1 });
      return;
    }
    const text = inlineOf(words);
    if (words.some((x) => x.f || x.href)) formatted = true;
    if (line.kind === "bullet" || line.kind === "numbered") {
      formatted = true;
      const id = newId();
      if (line.label) said.set(id, { n: numberOf(line.label), text });
      put({ id, type: line.kind, text: line.label ? inlineOf(own) : text, ...indent() });
    } else if (line.kind === "todo") {
      formatted = true;
      put({ id: newId(), type: "todo", text, ...(line.done ? { done: true } : {}), ...indent() });
    } else if (line.kind === "quote") {
      formatted = true;
      put({ id: newId(), type: "quote", text });
    } else {
      // «- pan» or «1. pan» written by hand is a list here as it is in plain text.
      const [b, more] = /^\s*([-*+]|\d{1,9}[.)]|#{1,3}|>)\s+\S/.test(text)
        ? markdownToBlocks(text)
        : [];
      const id = newId();
      const label = b?.type === "numbered" && /^\s*(\d+[.)])/.exec(text)?.[1];
      if (label) said.set(id, { n: numberOf(label), text });
      put(b && !more ? { ...b, id } : { id, type: "text", text });
    }
    // What follows in the same item, after something of its own (code, a table), is a line under it.
    if (line.kind !== "quote") line = { kind: "text" };
  };
  /** Where a line would end: inside an item, a heading, a quote or a cell it does not. */
  const breaks = () => {
    if (line.kind === "text") return flush();
    if (chars.length) chars.push({ c: line.kind === "quote" ? "\n" : " ", f: 0, href: "" });
  };
  const within = (next: Line, read: () => void) => {
    flush();
    const was = line;
    line = next;
    read();
    flush();
    line = was;
  };

  const say = (text: string, s: Style) => {
    for (const c of s.pre ? text : text.replace(/[ \t\n\r\f]+/g, " ")) {
      if (c === "\n") breaks();
      else if (c !== "\r" && c !== "\u200b" && c !== "\ufeff")
        chars.push({ c: c === "\u00a0" ? " " : c, f: s.f, href: s.href });
    }
  };

  const item = (li: Element, s: Style, ordered: boolean, depth: number, label: string) => {
    const box =
      li.getAttribute("role") === "checkbox"
        ? li
        : li.querySelector(
            ":scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]",
          );
    const done =
      box === li ? li.getAttribute("aria-checked") === "true" : box?.hasAttribute("checked");
    within(
      {
        kind: box ? "todo" : ordered ? "numbered" : "bullet",
        indent: Math.min(depth, MAX_INDENT),
        ...(done ? { done } : {}),
        ...(label && !box ? { label } : {}),
      },
      () => walk(li, s, depth),
    );
  };

  /** `outer`: how deep the list it is in goes (-1, in none). */
  const list = (el: Element, s: Style, outer: number) => {
    flush();
    const depth = outer + 1;
    const ordered = tagOf(el) === "ol";
    // The numbers it says are its own (`start`, `value`), when they are numbers.
    const own = ordered && /^1?$/.test(el.getAttribute("type") ?? "");
    let count = own ? Number.parseInt(el.getAttribute("start") ?? "", 10) : Number.NaN;
    for (const n of el.childNodes) {
      // Words loose in the list, which are of no item.
      if (n.nodeType === TEXT) within({ kind: "text" }, () => say(n.textContent ?? "", s));
      if (n.nodeType !== ELEMENT) continue;
      const x = n as Element;
      const tag = tagOf(x);
      if (hidden(x, cssOf(x))) continue;
      if (tag === "li") {
        const value = own ? Number.parseInt(x.getAttribute("value") ?? "", 10) : Number.NaN;
        if (!Number.isNaN(value)) count = value;
        const label = Number.isNaN(count) ? "" : `${count++}.`;
        item(x, styled(x, tag, cssOf(x), s), ordered, depth, label);
      }
      // A list right inside another (Google Docs): one level in.
      else if (tag === "ul" || tag === "ol") list(x, s, depth);
      else visit(x, s, depth);
    }
  };

  /** The words of a cell, in one line. */
  const cell = (td: Element, s: Style): Ch[] => {
    const [chars0, line0] = [chars, line];
    chars = [];
    line = { kind: "heading" };
    walk(td, styled(td, "td", cssOf(td), s), 0, true);
    const words = tidy(chars);
    [chars, line] = [chars0, line0];
    return words;
  };

  const table = (el: Element, s: Style, depth: number) => {
    const seen = (x: Element) => !hidden(x, cssOf(x));
    // What a sheet hides (a row filtered out, a column) was not in what was selected on the screen.
    const trs = children(el)
      .filter(seen)
      .flatMap((x) =>
        tagOf(x) === "tr" ? [x] : /^t(head|body|foot)$/.test(tagOf(x)) ? children(x) : [],
      )
      .filter(seen);
    const gone = hiddenColumns(el);
    // Its title is a line over it.
    for (const x of children(el))
      if (tagOf(x) === "caption") within({ kind: "text" }, () => visit(x, s, depth));
    const rows: Ch[][][] = [];
    /** A cell of the row that is not seen; it holds its column. */
    const unseen: Ch[] = [];
    /** Cells of a row above that reach down: how many rows more, by column. */
    const down: number[] = [];
    const nested = !!el.querySelector("table") || el.getAttribute("role") === "presentation";
    if (!nested)
      for (const tr of trs) {
        const row: Ch[][] = [];
        const covered = () => {
          while (down[row.length]) {
            (down[row.length] as number)--;
            row.push([]);
          }
        };
        for (const td of children(tr)) {
          if (tagOf(td) !== "td" && tagOf(td) !== "th") continue;
          covered();
          const wide = span(td, "colspan");
          const tall = span(td, "rowspan");
          const shown = seen(td);
          let words = shown ? cell(td, s) : unseen;
          for (let k = 0; k < wide; k++) {
            if (tall > 1) down[row.length] = tall - 1;
            // Of several columns, its words are in the first one that is seen.
            const here = !shown || !gone.has(row.length);
            row.push(here ? words : []);
            if (shown && here) words = [];
          }
        }
        covered();
        const shown = row.filter((c, i) => c !== unseen && !gone.has(i));
        if (shown.some((c) => c.length)) rows.push(shown);
      }
    const width = Math.max(0, ...rows.map((r) => r.length));
    // One column, or tables that hold tables, place a page's things: what is in them, line by line.
    if (nested || width < 2) {
      flush();
      for (const tr of trs)
        for (const td of children(tr).filter(seen)) {
          walk(td, styled(td, "td", cssOf(td), s), depth);
          breaks();
        }
      return;
    }
    flush();
    if (rows.length === 1) {
      const only = rows[0] as Ch[][];
      chars = only.flatMap((c, i) => (i ? [{ c: "\t", f: 0, href: "" }, ...c] : c));
      flush();
      return;
    }
    formatted = true;
    const write = (r: Ch[][]) =>
      `| ${Array.from({ length: width }, (_, i) => barred(inlineOf(r[i] ?? []))).join(" | ")} |`;
    const head = `${write(rows[0] as Ch[][])}\n|${" --- |".repeat(width)}`;
    // A block holds so much text: a longer table goes on in another, under the same head.
    let text = head;
    for (const r of rows.slice(1)) {
      const next = write(r);
      if (text.length + next.length + 1 > PAGE_LIMITS.text && text !== head) {
        put({ id: newId(), type: "text", text });
        text = head;
      }
      text += `\n${next}`;
    }
    put({ id: newId(), type: "text", text });
  };

  const visit = (el: Element, s0: Style, depth: number, flat = false) => {
    const tag = tagOf(el);
    const style = cssOf(el);
    if (SKIPPED.has(tag) || hidden(el, style)) return;
    const s = styled(el, tag, style, s0);
    if (tag === "br") return breaks();
    if (tag === "img") return say(altOf(el, style), { ...s, pre: false });
    // Two buttons side by side are two words.
    const by = el.previousSibling;
    if (tag === "button" && by?.nodeType === ELEMENT && tagOf(by as Element) === "button")
      say(" ", { ...s, pre: false });
    // Word's lists are paragraphs that say their list and level, their dot or number written apart; its headings too.
    const word = /\blevel([1-9])\b/.exec(css(style, "mso-list"));
    const label = word ? wordLabel(el) : "";
    if (flat) {
      if (BLOCKS.has(tag) || tag === "pre") breaks();
      if (label) chars.push(...plainChars(`${label} `));
      walk(el, s, depth, true);
      if (BLOCKS.has(tag) || tag === "pre") breaks();
      return;
    }
    if (tag === "hr") {
      flush();
      formatted = true;
      return void put({ id: newId(), type: "divider" });
    }
    if (tag === "pre") {
      flush();
      const text = codeOf(el);
      const lang = /(?:^|\s)lang(?:uage)?-([\w+-]{1,40})/.exec(
        `${el.className} ${el.querySelector("code")?.className ?? ""}`,
      )?.[1];
      if (!text.trim()) return;
      formatted = true;
      return void put({
        id: newId(),
        type: "code",
        text,
        ...(lang && lang !== "boni" ? { lang } : {}),
      });
    }
    if (tag === "table") return table(el, s, depth);
    if (tag === "ul" || tag === "ol") return list(el, s, depth);
    if (/^h[1-6]$/.test(tag)) {
      const level = Math.min(3, Number(tag[1])) as 1 | 2 | 3;
      return within({ kind: "heading", level, ...(label ? { label } : {}) }, () =>
        walk(el, s, depth),
      );
    }
    if (tag === "blockquote") return within({ kind: "quote" }, () => walk(el, s, depth));
    if (word)
      return within(
        {
          kind: label ? "numbered" : "bullet",
          indent: Math.min(MAX_INDENT, Number(word[1]) - 1),
          ...(label ? { label } : {}),
        },
        () => walk(el, s, depth),
      );
    if (!BLOCKS.has(tag)) return walk(el, s, depth);
    breaks();
    walk(el, s, depth);
    breaks();
  };
  const walk = (el: Element, s: Style, depth: number, flat = false) => {
    for (const n of el.childNodes) {
      // More than a page takes: its lines go in as plain text.
      if (out.length > PAGE_LIMITS.blocks) return;
      if (n.nodeType === TEXT) say(n.nodeValue ?? "", s);
      else if (n.nodeType === ELEMENT) visit(n as Element, s, depth, flat);
    }
  };
  walk(body, { f: 0, href: "", pre: false }, -1);
  flush();
  return formatted && out.length && out.length <= PAGE_LIMITS.blocks
    ? counted(out, said, above)
    : null;
}

const span = (td: Element, name: string) =>
  Math.min(50, Math.max(1, Number.parseInt(td.getAttribute(name) ?? "1", 10) || 1));

/** The lines of a block of code, as they are. */
function codeOf(pre: Element): string {
  let text = "";
  const read = (el: Element) => {
    for (const n of el.childNodes)
      if (n.nodeType === TEXT) text += n.nodeValue ?? "";
      else if (n.nodeType === ELEMENT) {
        const tag = tagOf(n as Element);
        if (tag === "br") text += "\n";
        else if (tag === "img") text += altOf(n as Element, cssOf(n as Element));
        // «Copy», over the lines, is not one of them.
        else if (!SKIPPED.has(tag) && tag !== "button") {
          read(n as Element);
          if (tag === "div" && !text.endsWith("\n")) text += "\n";
        }
      }
  };
  read(pre);
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/^\n/, "")
    .replace(/\s+$/, "");
}

const plainChars = (text: string): Ch[] => [...text].map((c) => ({ c, f: 0, href: "" }));
const space = (c: string | undefined) => c === " " || c === "\t" || c === "\n";
/** The words of a line without the spaces around it, or beside another. */
function tidy(chars: readonly Ch[]): Ch[] {
  const out: Ch[] = [];
  for (const x of chars) {
    const last = out.at(-1);
    if (space(x.c) && (!last || last.c === "\n" || (last.c === " " && x.c === " "))) continue;
    if (x.c === "\n") while (space(out.at(-1)?.c)) out.pop();
    out.push(x);
  }
  while (space(out.at(-1)?.c)) out.pop();
  return out;
}

const PUNCT = /[\p{P}\p{S}]/u;
const WORD = /[\p{L}\p{N}]/u;
/** How a line is written: with which formats, its marks away from punctuation, its own marks escaped. */
interface Way {
  mask: number;
  links: boolean;
  bare: boolean;
  escaped: boolean;
}

/**
 * A line's words as Markdown: the first way of writing it that reads back as the same words with the same formats
 * (`readInline`); what Markdown cannot say there (a format that ends in the middle of a mark) goes without it.
 */
export function inlineOf(said: readonly Ch[]): string {
  // An address Markdown cannot hold goes, and its words stay; the rest of the line keeps its format.
  const held = new Map([...new Set(said.map((x) => x.href))].map((h) => [h, !h || holds(h)]));
  const words = said.map((x) => (held.get(x.href) ? x : { ...x, href: "" }));
  const text = words.map((x) => x.c).join("");
  const all = STRONG | EM | STRIKE | CODE;
  const some = words.some((x) => x.f || x.href);
  const ways: [number, boolean][] = some
    ? [
        [all, true],
        [all & ~EM, true],
        [CODE, true],
        [0, true],
        [0, false],
      ]
    : [[0, false]];
  for (const [mask, links] of ways)
    for (const escaped of [false, true])
      for (const bare of mask ? [false, true] : [false]) {
        const md = written(words, { mask, links, bare, escaped });
        if (saysSame(md, words, text, mask, links)) return md;
      }
  return text;
}

/** Whether a link to this address, written as Markdown, reads back as a link to it. */
function holds(href: string): boolean {
  const { spans } = readInline(`[x](${destText(href)})`);
  return spans.length === 1 && spans[0]?.kind === "link" && spans[0].href === href;
}

/** Runs of characters alike by `key`. */
function runs<K>(words: readonly Ch[], key: (x: Ch) => K): { key: K; words: Ch[] }[] {
  const out: { key: K; words: Ch[] }[] = [];
  for (const x of words) {
    const k = key(x);
    const last = out.at(-1);
    if (last && last.key === k) last.words.push(x);
    else out.push({ key: k, words: [x] });
  }
  return out;
}

function written(words: readonly Ch[], way: Way): string {
  if (!way.links) return marked(words, way, 0);
  return runs(words, (x) => x.href)
    .map(({ key: href, words: own }) => {
      if (!href) return marked(own, way, 0);
      const said = own.map((x) => x.c).join("");
      if (said.trim() === href) return said;
      const [a, b] = edges(own, false);
      if (a >= b) return said;
      const inner = marked(own.slice(a, b), way, 0);
      return `${said.slice(0, a)}[${inner}](${destText(href)})${said.slice(b)}`;
    })
    .join("");
}

const MARKS = [
  [STRONG, "**"],
  [EM, "*"],
  [STRIKE, "~~"],
  [CODE, "`"],
] as const;
/** Where the words of a run start and end, without the spaces at its edges (nor the punctuation, `bare`). */
function edges(words: readonly Ch[], bare: boolean): [number, number] {
  const out = (x: Ch | undefined) => !!x && (space(x.c) || (bare && PUNCT.test(x.c)));
  let a = 0;
  let b = words.length;
  while (a < b && out(words[a])) a++;
  while (b > a && out(words[b - 1])) b--;
  return [a, b];
}
function marked(words: readonly Ch[], way: Way, level: number): string {
  const mark = MARKS[level];
  if (!mark) {
    const text = words.map((x) => x.c).join("");
    return way.escaped ? text.replace(/[\\*_`~[\]<]/g, "\\$&") : text;
  }
  const [bit, sign] = mark;
  if (!(way.mask & bit)) return marked(words, way, level + 1);
  return runs(words, (x) => x.f & bit)
    .map(({ key: on, words: own }) => {
      if (!on) return marked(own, way, level + 1);
      const [a, b] = edges(own, way.bare && bit !== CODE);
      if (a >= b) return marked(own, way, level + 1);
      const plain = { ...way, mask: 0 };
      const before = marked(own.slice(0, a), plain, 0);
      const after = marked(own.slice(b), plain, 0);
      if (bit !== CODE)
        return `${before}${sign}${marked(own.slice(a, b), way, level + 1)}${sign}${after}`;
      const code = own
        .slice(a, b)
        .map((x) => x.c)
        .join("");
      const fence = "`".repeat(
        Math.max(0, ...[...code.matchAll(/`+/g)].map((m) => m[0].length)) + 1,
      );
      return `${before}${fence}${code}${fence}${after}`;
    })
    .join("");
}

const BIT: Readonly<Record<string, number>> = {
  strong: STRONG,
  em: EM,
  strike: STRIKE,
  code: CODE,
};
/** Whether a text read as Markdown says these words, each letter with its formats and its link. */
function saysSame(
  md: string,
  words: readonly Ch[],
  text: string,
  mask: number,
  links: boolean,
): boolean {
  const { spans, escapes } = readInline(md);
  const cut = new Uint8Array(md.length);
  const has = new Uint8Array(md.length);
  const linked: (string | undefined)[] = [];
  const address: (string | undefined)[] = [];
  for (const at of escapes) cut[at] = 1;
  for (const s of spans) {
    // Neither may come out by chance: `[[…]]` and `![…](…)` are other things.
    if (s.kind === "mention" || s.kind === "image") return false;
    for (const [a, b] of s.marks) cut.fill(1, a, b);
    const bit = BIT[s.kind];
    for (let k = s.inner[0]; k < s.inner[1]; k++)
      if (bit) has[k] = (has[k] as number) | bit;
      else if (s.kind === "link") linked[k] = s.href;
      else address[k] = s.href;
  }
  // A character of `words` may be two of the text's: each of the two with its formats.
  const each = words.flatMap((x) => (x.c.length > 1 ? [x, x] : [x]));
  let at = 0;
  for (let k = 0; k < md.length; k++) {
    if (cut[k]) continue;
    const c = md[k] as string;
    if (c !== text[at]) return false;
    const x = each[at++] as Ch;
    if (!WORD.test(c)) continue;
    if (has[k] !== (x.f & mask)) return false;
    const to = links ? x.href : "";
    // An address written as it is, is its own link.
    if (to ? to !== (linked[k] ?? address[k]) : linked[k] !== undefined) return false;
  }
  return at === text.length;
}
