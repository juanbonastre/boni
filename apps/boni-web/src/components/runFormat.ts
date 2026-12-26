/**
 * Inline format in a run of text (task 2f): the text stays the Markdown a person writes (core/inline.ts), painted
 * formatted with the engine's decorations, its marks (`**`, a link's `](…)`) hidden except in the format the caret or
 * the selection's ends are in, as Obsidian's live preview shows them; and the edits a format's shortcut or button
 * makes, as one change of the text. Only the blocks a change or the caret touched are painted again (A-15).
 */
import type { Node as PMNode } from "prosemirror-model";
import {
  type EditorState,
  NodeSelection,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import type { Page } from "../core/agent.ts";
import {
  descending,
  type Edit,
  type InlineKind,
  readInline,
  type Span,
  saysTitle,
  setLink,
  spanAround,
  toggleWrap,
  unlink,
  type WrapKind,
} from "../core/inline.ts";

type Block = Page["spec"]["blocks"][number];

/** A transaction that is a format's edit: one step of Undo of its own, never a Markdown shortcut. */
export const FORMAT_EDIT = "boni-format-edit";

/**
 * By the title a mention says, what the record that had it is called now (task 341), and what is said of it with the
 * pointer over. The text stays as it was written: this is only what is painted in its place.
 */
export type MentionNames = ReadonlyMap<string, { title: string; tip: string }>;
/** More blocks than these to paint again are painted with the whole text. */
const MANY = 200;
const NO_NAMES: MentionNames = new Map();

interface FormatState {
  names: MentionNames;
  set: DecorationSet;
  /** The text has the focus (marks show only then), and a pointer is down in it (what shows waits for it to lift). */
  focused: boolean;
  held: boolean;
}
/**
 * What a format's own transaction says: the focus, a pointer down or up, the caret's block to be drawn again, or what
 * the mentions' records are called now.
 */
type Seen = { focused?: boolean; held?: boolean; redraw?: boolean; names?: MentionNames };
const key = new PluginKey<FormatState>("boni-format");

export const CLASS: Record<InlineKind, string> = {
  strong: "md-strong",
  em: "md-em",
  strike: "md-strike",
  code: "md-code",
  link: "md-link",
  url: "md-link",
  mention: "md-mention",
  image: "",
};

/** A block whose text is not formatted: a code block's is code. */
const plainBlock = (n: PMNode) => (n.attrs.block as Block | null)?.type === "code";

const inlineOfNode = new WeakMap<PMNode, ReturnType<typeof readInline>>();
/** A block's formats and escapes, worked out once for as long as the block is the same. */
function inlineOf(n: PMNode) {
  let s = inlineOfNode.get(n);
  if (!s) {
    s = n.isTextblock && !plainBlock(n) ? readInline(n.textContent) : { spans: [], escapes: [] };
    inlineOfNode.set(n, s);
  }
  return s;
}
export const spansOf = (n: PMNode): Span[] => inlineOf(n).spans;

const WRAPS: Record<WrapKind, true> = { strong: true, em: true, strike: true, code: true };
/** What a mention of a record renamed since shows in place of its title; undefined, the title it has. */
const nameOf = (s: Span, names: MentionNames) =>
  s.target && saysTitle(s) ? names.get(s.target) : undefined;

/**
 * The decorations of the block at `pos`: each format's look, and its marks hidden unless `near` is in it. A mention of a
 * record renamed since shows its name of now, and what is written with the caret in it, as its marks.
 */
function decorate(
  n: PMNode,
  pos: number,
  near: readonly number[],
  names: MentionNames,
): Decoration[] {
  const out: Decoration[] = [];
  const start = pos + 1;
  // What a mention may be within; none of them is one of its thousands of mentions.
  const formats = names.size ? spansOf(n).filter((o) => o.kind in WRAPS) : [];
  for (const s of spansOf(n)) {
    const shown = near.some((p) => p >= s.from && p <= s.to);
    const now = shown ? undefined : nameOf(s, names);
    if (s.inner[1] > s.inner[0])
      out.push(
        Decoration.inline(start + s.inner[0], start + s.inner[1], {
          class: now ? "md-mark md-hide" : CLASS[s.kind],
        }),
      );
    if (now) {
      // In the formats it is within (a mention in bold): a widget takes none of its neighbours'.
      const within = formats.filter((o) => o.inner[0] <= s.from && s.to <= o.inner[1]);
      const look = [...within.map((o) => CLASS[o.kind]), CLASS.mention].join(" ");
      out.push(
        Decoration.widget(
          start + s.inner[0],
          () => {
            const e = document.createElement("span");
            e.className = look;
            e.textContent = now.title;
            e.title = now.tip;
            return e;
          },
          { side: -1, key: JSON.stringify([look, now.title, now.tip]) },
        ),
      );
    }
    for (const [a, b] of s.marks)
      if (b > a)
        out.push(
          Decoration.inline(start + a, start + b, { class: shown ? "md-mark" : "md-mark md-hide" }),
        );
  }
  // A backslash that makes a mark itself (`5\*3`) hides as a format's marks do (problem 156).
  for (const at of inlineOf(n).escapes) {
    const shown = near.some((p) => p >= at && p <= at + 2);
    out.push(
      Decoration.inline(start + at, start + at + 1, {
        class: shown ? "md-mark" : "md-mark md-hide",
      }),
    );
  }
  return out;
}

/** Where in its block the selection's ends are, for the block at `pos`. */
function nearIn(state: EditorState, pos: number, n: PMNode, focused: boolean): number[] {
  if (!focused) return [];
  const sel = state.selection;
  const out: number[] = [];
  for (const p of [sel.anchor, sel.head])
    if (p > pos && p < pos + n.nodeSize) out.push(p - pos - 1);
  return out;
}

/** The block the place is in: where it starts; null between blocks. */
function blockAt(doc: PMNode, p: number): number | null {
  if (p < 0 || p > doc.content.size) return null;
  const $p = doc.resolve(p);
  return $p.depth >= 1 ? $p.before(1) : null;
}

/** Paints the formats of a run's text. */
export const formatPlugin = new Plugin<FormatState>({
  key,
  state: {
    init(_c, state) {
      const decos: Decoration[] = [];
      state.doc.forEach((n, pos) => {
        if (n.isTextblock) decos.push(...decorate(n, pos, [], NO_NAMES));
      });
      return {
        names: NO_NAMES,
        set: DecorationSet.create(state.doc, decos),
        focused: false,
        held: false,
      };
    },
    apply(tr, prev, old, state) {
      const meta = tr.getMeta(key) as Seen | undefined;
      const focused = meta?.focused ?? prev.focused;
      const held = meta?.held ?? prev.held;
      const names = meta?.names ?? prev.names;
      let set = prev.set;
      const dirty = new Set<number>();
      const add = (p: number | null) => {
        if (p !== null) dirty.add(p);
      };
      if (tr.docChanged) {
        set = set.map(tr.mapping, tr.doc);
        const maps = tr.mapping.maps;
        maps.forEach((m, i) => {
          const rest = tr.mapping.slice(i + 1);
          m.forEach((_os, _oe, ns, ne) => {
            const from = rest.map(ns, -1);
            const to = rest.map(ne, 1);
            add(blockAt(state.doc, from));
            state.doc.nodesBetween(from, Math.min(to, state.doc.content.size), (_n, p) => {
              dirty.add(p);
              return false;
            });
          });
        });
      }
      // What shows near the caret follows it, except while a pointer is down (a drag would move the text under it).
      const nearMoved =
        meta?.focused !== undefined ||
        meta?.redraw === true ||
        (meta?.held === false && prev.held) ||
        (!held && (tr.selectionSet || tr.docChanged));
      if (nearMoved) {
        for (const p of [old.selection.anchor, old.selection.head]) {
          const q = tr.docChanged ? tr.mapping.map(p) : p;
          add(blockAt(state.doc, q));
        }
        add(blockAt(state.doc, state.selection.anchor));
        add(blockAt(state.doc, state.selection.head));
      }
      if (names !== prev.names)
        state.doc.forEach((n, p) => {
          const other = (s: Span) => {
            const [a, b] = [nameOf(s, prev.names), nameOf(s, names)];
            return a?.title !== b?.title || a?.tip !== b?.tip;
          };
          if (n.isTextblock && spansOf(n).some(other)) dirty.add(p);
        });
      // A word being composed (a phone's keyboard) keeps its block as it was drawn until it is done.
      const composing = tr.getMeta("composition") !== undefined;
      // Many at once (what their mentions name came): all of it again costs less than each on its own (A-15).
      if (dirty.size > MANY) {
        const all: Decoration[] = [];
        state.doc.forEach((n, p) => {
          const near = held && !nearMoved ? [] : nearIn(state, p, n, focused);
          if (n.isTextblock) all.push(...decorate(n, p, near, names));
        });
        return { names, set: DecorationSet.create(state.doc, all), focused, held };
      }
      for (const p of dirty) {
        const n = state.doc.nodeAt(p);
        if (!n?.isTextblock) continue;
        if (composing && p === blockAt(state.doc, state.selection.head)) continue;
        set = set.remove(set.find(p, p + n.nodeSize));
        set = set.add(
          state.doc,
          decorate(n, p, held && !nearMoved ? [] : nearIn(state, p, n, focused), names),
        );
      }
      return { names, set, focused, held };
    },
  },
  props: {
    decorations: (state) => key.getState(state)?.set ?? null,
  },
});

/**
 * What the screen shows and the engine has not read yet, read now: a selection the browser moved (an arrow, Shift+an
 * arrow) is read only at its `selectionchange`, which comes later than the key, and a word being composed at its end.
 * An update made before that writes the engine's older selection back onto the screen, and the key is lost (task 117:
 * the arrows pressed right after a click undone by the repaint when the pointer lifted). So every update the editor
 * makes on its own, away from a key the engine handles, reads the screen first.
 */
export function readScreen(view: EditorView) {
  try {
    (view as unknown as { domObserver: { flush(): void } }).domObserver.flush();
  } catch {
    // Nothing waiting.
  }
}

/** The text's focus, a pointer going down or lifting, or a word composed: what shows near the caret is drawn again. */
export function formatSeen(view: EditorView, change: Seen) {
  const now = key.getState(view.state);
  if (
    now &&
    !change.redraw &&
    (!change.names || change.names === now.names || !(change.names.size || now.names.size)) &&
    (change.focused === undefined || change.focused === now.focused) &&
    (change.held === undefined || change.held === now.held)
  )
    return;
  // A repaint after the event (a pointer lifted, a word composed: a timer) carries the screen's selection, never one
  // a key behind it. Not on focus: the engine itself puts back its own selection over the one the browser gives then.
  if (change.held === false || change.redraw || change.names) readScreen(view);
  view.dispatch(view.state.tr.setMeta(key, change).setMeta("addToHistory", false));
}

/** The text blocks a selection is in, each with the part of its text selected. */
function selectedParts(state: EditorState) {
  const { from, to } = state.selection;
  const parts: { pos: number; node: PMNode; from: number; to: number }[] = [];
  state.doc.nodesBetween(from, to, (n, pos) => {
    if (n.isTextblock && !plainBlock(n)) {
      const start = pos + 1;
      parts.push({
        pos,
        node: n,
        from: Math.max(0, from - start),
        to: Math.min(n.content.size, to - start),
      });
    }
    return false;
  });
  // A caret: its block alone.
  if (from === to && !parts.length) {
    const p = blockAt(state.doc, from);
    const n = p === null ? null : state.doc.nodeAt(p);
    if (p !== null && n?.isTextblock && !plainBlock(n))
      parts.push({ pos: p, node: n, from: from - p - 1, to: from - p - 1 });
  }
  return parts;
}

/** Each block's edits made in one transaction, from the last block to the first. */
function editBlocks(tr: Transaction, edits: { pos: number; edits: Edit[] }[]) {
  for (const b of [...edits].sort((x, y) => y.pos - x.pos))
    for (const e of descending(b.edits)) {
      const at = b.pos + 1 + e.at;
      if (e.ins) tr.insertText(e.ins, at, at + e.del);
      else tr.delete(at, at + e.del);
    }
  return tr;
}

/** Whether this part of a block's text is in a format of this kind (its formats as last worked out). */
const inFormat = (n: PMNode, kind: InlineKind, from: number, to: number) =>
  spanAround(spansOf(n), kind, from, to) !== null;

/** Whether the selection is all of this format (its button shown pressed). */
export function formatOn(state: EditorState, kind: InlineKind): boolean {
  const parts = selectedParts(state).filter((p) => p.from < p.to || state.selection.empty);
  return parts.length > 0 && parts.every((p) => inFormat(p.node, kind, p.from, p.to));
}

/**
 * A format's shortcut or button: on around the selection (in every block it spans), or off where it all is of that
 * format already; with the caret, off in a format or its marks to type between. One edit of the text, its own Undo.
 */
export function toggleFormat(view: EditorView, kind: WrapKind): boolean {
  const state = view.state;
  if (state.selection instanceof NodeSelection) return false;
  const parts = selectedParts(state);
  if (!parts.length) return true;
  const tr = state.tr;
  if (parts.length === 1) {
    const p = parts[0] as (typeof parts)[number];
    const r = toggleWrap(p.node.textContent, p.from, p.to, kind);
    if (!r) return true;
    editBlocks(tr, [{ pos: p.pos, edits: r.edits }]);
    tr.setSelection(TextSelection.create(tr.doc, p.pos + 1 + r.from, p.pos + 1 + r.to));
  } else {
    const filled = parts.filter((p) => p.node.textContent.slice(p.from, p.to).trim());
    const off = filled.every((p) => inFormat(p.node, kind, p.from, p.to));
    const edits = filled.flatMap((p) => {
      const text = p.node.textContent;
      if (!off && inFormat(p.node, kind, p.from, p.to)) return [];
      const r = toggleWrap(text, p.from, p.to, kind);
      return r ? [{ pos: p.pos, edits: r.edits }] : [];
    });
    if (!edits.length) return true;
    const { from, to } = state.selection;
    editBlocks(tr, edits);
    tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from, 1), tr.mapping.map(to, -1)));
  }
  view.dispatch(tr.setMeta(FORMAT_EDIT, true).scrollIntoView());
  return true;
}

/** The link or address the caret or the selection (or a place) is in, in one block: its block's start and the span. */
export function linkAt(
  state: EditorState,
  from = state.selection.from,
  to = state.selection.to,
): { pos: number; span: Span } | null {
  const p = blockAt(state.doc, from);
  if (p === null || blockAt(state.doc, to) !== p) return null;
  const n = state.doc.nodeAt(p);
  if (!n?.isTextblock) return null;
  const spans = spansOf(n);
  const span =
    spanAround(spans, "link", from - p - 1, to - p - 1) ??
    spanAround(spans, "url", from - p - 1, to - p - 1);
  return span ? { pos: p, span } : null;
}

/** The mention `[[Título]]` the selection is in (task 110), or null. */
export function mentionAt(
  state: EditorState,
  from = state.selection.from,
  to = state.selection.to,
): { pos: number; span: Span } | null {
  const p = blockAt(state.doc, from);
  if (p === null || blockAt(state.doc, to) !== p) return null;
  const n = state.doc.nodeAt(p);
  if (!n?.isTextblock) return null;
  const span = spanAround(spansOf(n), "mention", from - p - 1, to - p - 1);
  return span?.target ? { pos: p, span } : null;
}

/** A link around the selection (in one block), or a new address for the link it is in. */
export function linkSelection(view: EditorView, href: string): boolean {
  const state = view.state;
  const { from, to } = state.selection;
  const p = blockAt(state.doc, from);
  if (p === null || blockAt(state.doc, to) !== p) return false;
  const n = state.doc.nodeAt(p);
  if (!n?.isTextblock || plainBlock(n)) return false;
  const r = setLink(n.textContent, from - p - 1, to - p - 1, href);
  if (!r) return false;
  const tr = editBlocks(state.tr, [{ pos: p, edits: r.edits }]);
  tr.setSelection(TextSelection.create(tr.doc, p + 1 + r.to));
  view.dispatch(tr.setMeta(FORMAT_EDIT, true).scrollIntoView());
  return true;
}

/** The link the caret is in taken away, its words left. */
export function unlinkAt(view: EditorView): boolean {
  const at = linkAt(view.state);
  if (at?.span.kind !== "link") return false;
  const tr = editBlocks(view.state.tr, [{ pos: at.pos, edits: unlink(at.span) }]);
  view.dispatch(tr.setMeta(FORMAT_EDIT, true));
  return true;
}

/** Whether a selection is one a format can be put on: text, in one or more blocks that are not code. */
export function formattable(state: EditorState): boolean {
  if (!(state.selection instanceof TextSelection) || state.selection.empty) return false;
  return selectedParts(state).some((p) => p.from < p.to);
}
