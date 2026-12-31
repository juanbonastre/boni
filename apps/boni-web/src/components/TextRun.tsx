/**
 * A run of a page's or a note's blocks of text as one document (task 2g, ProseMirror): text is selected from one block
 * to another as in a document (decided 2026-10-30: any part of the text can be selected), and typed,
 * deleted and composed (a phone's keyboard) as in one. Each block keeps its look and its controls (the «+», the handle,
 * a list's dot, a to-do's box, a toggle's arrow, a callout's icon), drawn here without React: a note of thousands of
 * blocks opens and types without a component per block (A-15). Every change is the page's blocks (`setPageBlocks`,
 * the store's undo and saving); the store's blocks come back in (an undo, a block turned into another kind) as the
 * nodes that changed. The keys that act on blocks (Enter, Backspace at a start, Tab, Markdown shortcuts) are
 * core/textKeys.ts's; what is pasted keeps its format as blocks and Markdown (core/pasteHtml.ts), or is its plain
 * text, a block a line. The text is the Markdown a
 * person writes, painted formatted (runFormat.ts, task 2f): what is saved is what was typed.
 */
import {
  blocksToMarkdown,
  markdownSaid,
  markdownToBlocks,
  PAGE_LIMITS,
  type PageLimitPassed,
} from "@boni/views";
import type { Node as PMNode, Slice } from "prosemirror-model";
import {
  EditorState,
  NodeSelection,
  Plugin,
  type Selection,
  TextSelection,
  type Transaction,
} from "prosemirror-state";
import { EditorView, type NodeView } from "prosemirror-view";
import { type ReactNode, useLayoutEffect, useReducer, useRef } from "react";
import { createPortal } from "react-dom";
import type { Page } from "../core/agent.ts";
import {
  blockOfNode,
  blocksOfDoc,
  docOf,
  isText,
  nodeOf,
  schema,
  spliceRun,
  type TextBlock,
} from "../core/docModel.ts";
import { fileName } from "../core/fileName.ts";
import type { Where } from "../core/grid.ts";
import { inlineSpans, plainText } from "../core/inline.ts";
import { inCell, tableOf } from "../core/mdTable.ts";
import { blocksOfHtml, blocksOfText, copiedHere, inCellText } from "../core/pasteHtml.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { countedAbove, fresh, indented, linesApart, pastedInto } from "../core/selection.ts";
import {
  backspaceAtStart,
  codeTab,
  emptyText,
  enterIn,
  indentOf,
  kindOf,
  shortcutTyped,
  tabIn,
} from "../core/textKeys.ts";
import { openUrl } from "../host.ts";
import {
  addFilesToPage,
  beforeSlash,
  blockId,
  editingDoc,
  flushPage,
  flushRowBody,
  type HistoryMarks,
  inDoc,
  onEditorLeaving,
  onTextCaret,
  pageBackTo,
  putSlashIn,
  selectBlocks,
  setPageBlocks,
  setPageFocus,
  slashPut,
  undoPage,
  usePageFocus,
  useStore,
  withoutPut,
  writeInSide,
} from "../store.ts";
import { type Bubble, FormatBar } from "./FormatBar.tsx";
import { historyColor, whoLabel } from "./History.tsx";
import { firstImage, hasImage, viewImage } from "./Images.tsx";
import { AnchoredBox, PointMenu } from "./Popover.tsx";
import { focusTaken, keyInText } from "./runFocus.ts";
import {
  FORMAT_EDIT,
  formatPlugin,
  formatSeen,
  formattable,
  linkAt,
  linkSelection,
  type MentionNames,
  mentionAt,
  readScreen,
  toggleFormat,
} from "./runFormat.ts";
import { drawTable } from "./tableDraw.ts";

type Block = Page["spec"]["blocks"][number];
type T = ReturnType<typeof useStore.getState>["t"];
/** Where a dragged block would land: above or below another (how deep: `indent`), or beside it (a column of its own). */
export type Drag = { id: string; over: string | null; where: Where; indent?: number } | null;

/** What the page around a run gives it: its blocks, how they are shown, and the menus its controls open. */
export interface RunContext {
  page: Page;
  /** It is the row of the side panel. */
  beside: boolean;
  /** The page's blocks by id. */
  byId: ReadonlyMap<string, Block>;
  /** The ids of the blocks on screen, in the page's order (the blocks before and after a run). */
  order: readonly string[];
  numbers: ReadonlyMap<string, number>;
  selected: ReadonlySet<string>;
  /** A paragraph of a note: its words' key and which of the identical ones it is (pointing, `partsOf`). */
  parts: ReadonlyMap<string, { part: string; n: number }> | null;
  /** The blocks an automation showed a text in (AU-134): under their own words. */
  given: ReadonlyMap<string, unknown>;
  /** The blocks the automation of the button whose panel is open shows something in (AU-132). */
  acted: ReadonlySet<string>;
  drag: Drag;
  onDragStart: (id: string) => void;
  onDragOver: (id: string, where: Where) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  /** What the records its mentions named are called now (task 341). */
  names: MentionNames;
  menus: RunMenus;
}
/** The page's own menus, drawn by it (PageView.tsx). */
export interface RunMenus {
  add: (block: Block, close: () => void) => ReactNode;
  block: (block: Block, close: () => void) => ReactNode;
  icon: (block: TextBlock, close: () => void) => ReactNode;
  slash: (block: TextBlock, query: string, onClose: () => void, keys: HTMLElement) => ReactNode;
  /** What an automation showed in a block, or null. */
  given: (block: Block) => ReactNode;
  /** A block in the text that is not text: a file or a link to a page. */
  inText: (block: Block) => ReactNode;
  /** A block's kind as the page names it (its menu's name, its chip when pointed at). */
  name: (block: Block) => string;
}

/** What the run's React part draws: a menu, the «/» menu, the blocks that are not text. */
type Menu =
  | { kind: "add" | "block" | "icon"; id: string; anchor: HTMLElement }
  | { kind: "point"; id: string; x: number; y: number };

/** Clicks on these are a control's own (a button, a link), never the text's. */
const OWN = "button, a, input, select, textarea, label, [role='button'], .doc-img-live";
const DOTS = ["•", "◦", "▪"];
/** The page's blocks as the store holds them now. */
const blocksNow = (): Block[] => editingDoc()?.spec.blocks ?? [];

// Lucide's icons (ISC), drawn without React: the «+», the handle and a toggle's arrow.
const SVG = (inner: string, size: number, stroke: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const PLUS = SVG('<path d="M5 12h14"/><path d="M12 5v14"/>', 16, 1.8);
const GRIP = SVG(
  '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>',
  16,
  1.8,
);
/** A text the browser writes from right to left (`dir="auto"`): its first letter says so. */
const RTL = /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}]/u;
const CHEVRON = SVG('<path d="m9 18 6-6-6-6"/>', 16, 2);

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

/** The run whose text has the caret (the phone's bar over the keyboard works on it, KeyboardBar.tsx). */
let active: RunCore | null = null;

/** The block with the caret and where in its text, in the editor that has it; null when no text has the caret. */
export function caretInText(): { id: string; at: number; text: string } | null {
  const c = active;
  if (!c?.view.hasFocus()) return null;
  const i = c.caret();
  return i && isText(i.block) ? { id: i.block.id, at: i.off, text: i.block.text } : null;
}
/** The caret to the end of the page's name over this text, if it has one (the arrows at the text's start). */
export function toTitle(from: Element): boolean {
  if (!from.closest(".doc")?.querySelector(".doc-title")) return false;
  setPageFocus({ title: true });
  return true;
}
/**
 * The phone bar's «+» (KeyboardBar.tsx): in an empty block, «/» (its menu opens); else a new block after this one,
 * as Enter at its end, with «/» typed in it.
 */
export function addFromBar(): boolean {
  const c = active;
  if (!c?.view.hasFocus()) return false;
  const i = c.caret();
  if (!i || !isText(i.block)) return false;
  const view = c.view;
  const was = beforeSlash({ block: i.block.id, at: i.off });
  if (!i.block.text) {
    view.dispatch(view.state.tr.insertText("/"));
    putSlashIn({ id: i.block.id, ...was });
    return true;
  }
  let end = 0;
  for (let k = 0; k < i.index; k++) end += view.state.doc.child(k).nodeSize;
  end += i.node.nodeSize - 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  c.enter(false);
  // The new block takes the caret when the page is drawn again.
  setTimeout(() => {
    const run = active;
    const now = run?.caret();
    if (!run?.view.hasFocus() || !now || !isText(now.block) || now.block.text) return;
    run.view.dispatch(run.view.state.tr.insertText("/"));
    putSlashIn({ id: now.block.id, ...was });
  }, 60);
  return true;
}
/** The phone bar's «Sangrar» and «Quitar sangría»: what Tab and Shift+Tab do where the caret is. */
export function nestFromBar(out: boolean) {
  if (active?.view.hasFocus()) active.nest(out);
}

/** The phone's bar over the keyboard while it shows (KeyboardBar.tsx): it floats over the text's last lines. */
let bar: HTMLElement | null = null;
export const setTextBar = (el: HTMLElement | null) => {
  bar = el;
};
/** Where that bar begins on the screen; its bottom edge when no bar shows. */
export const barTop = () => bar?.getBoundingClientRect().top ?? window.innerHeight;
/** The «/» menu while it is a sheet over that bar (PageView.tsx): the line being written stays above it too. */
let overBar: { el: HTMLElement; follow: () => void } | null = null;
export const setOverBar = (over: typeof overBar) => {
  overBar = over;
};
/** The caret's line kept above that bar, with this much room under it; one already in view never moves. */
const BAR_GAP = 8;
function aboveBar(view: EditorView) {
  const sel = view.state.selection;
  if (!bar || !(sel instanceof TextSelection)) return;
  const top = barTop() - (overBar?.el.offsetHeight ?? 0);
  const under = view.coordsAtPos(sel.head, 1).bottom + BAR_GAP - top;
  if (under <= 0) return;
  for (let p = view.dom.parentElement; p; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) {
      p.scrollTop += under;
      return;
    }
}
/** The bar just came out or the screen got shorter (the keyboard): the line being written comes above it. */
export function caretAboveBar() {
  const view = active?.view;
  if (!bar || !view?.hasFocus()) return;
  readScreen(view);
  aboveBar(view);
}

/** The bar itself moved (a keyboard that covers the page): what is over it goes with it, and the line above both. */
export function barMoved() {
  overBar?.follow();
  caretAboveBar();
}
/** Told each time the caret goes into another block or out of the text (the phone's bar shows what that block takes). */
let caretWatch: (() => void) | null = null;
export const watchCaret = (f: typeof caretWatch) => {
  caretWatch = f;
};

/** The live values the run's handlers read (the page as it was last drawn). */
interface Live {
  ctx: RunContext;
  t: T;
  marks: HistoryMarks | null;
  locale: string;
  /** The open page is this one (a block of it can be pointed at). */
  onPage: boolean;
  pageTitles: ReadonlyMap<string, string>;
  /** The page's blocks past a limit of PAGE_LIMITS, so it is not saved (task 209): each marked, with its length. */
  over: readonly PageLimitPassed[];
}

/** No block past a limit (one array, so the run is not drawn again for an equal empty one). */
const NONE_OVER: readonly PageLimitPassed[] = [];

/** The mentions opened so far (Ctrl+click): each its own request to the menu. */
let mentionAsks = 0;

/** The runs whose tables wait for the pressed pointer to lift, wherever in the window it is; null: none is down. */
let pressed: Set<RunCore> | null = null;
window.addEventListener("pointerdown", () => (pressed ??= new Set()), true);
const lifted = () => {
  const waiting = pressed ?? [];
  pressed = null;
  // After the click it ends in.
  setTimeout(() => {
    for (const run of waiting) if (!run.view.isDestroyed) run.selectionChanged();
  }, 0);
};
window.addEventListener("pointerup", lifted, true);
window.addEventListener("pointercancel", lifted, true);

/** A run's engine: its ProseMirror view, its blocks as last written, and what its React part draws. */
class RunCore {
  view: EditorView;
  live: Live;
  /** The blocks the document holds, as last written to the page or read from it. */
  emitted: Block[];
  views = new Set<BlockView>();
  menu: Menu | null = null;
  slash: { id: string; query: string } | null = null;
  slashOff: { id: string; text: string } | null = null;
  caretId: string | null = null;
  /** The block written in, whose table shows as its text; every other table is painted (problem 272). */
  writing: string | null = null;
  notify: () => void;
  /** The menu over selected text (FormatBar), drawn apart from the run: a selection moving draws only it. */
  bubble: Bubble | null = null;
  bubbleSeen: () => void;
  /** A pointer is down in the text: the menu waits for it to lift (a selection being dragged). */
  held = false;
  /**
   * What every block's drawing depends on beyond the block itself, as last drawn: a new object when any of it changed.
   * A key typed changes none of it, so only the block typed in is drawn again (A-15: a note of thousands of lines).
   */
  stamp: object = {};
  private stampOf: unknown[] = [];
  /** A new stamp when what the blocks are drawn from changed since the last time. */
  restamp() {
    const l = this.live;
    const now = [
      l.ctx.page.id,
      l.ctx.selected,
      l.ctx.drag,
      l.ctx.given,
      l.ctx.acted,
      l.ctx.names,
      l.t,
      l.marks,
      l.locale,
      l.onPage,
      l.pageTitles,
      l.over,
      this.menu,
      this.caretId,
    ];
    if (now.some((x, i) => x !== this.stampOf[i])) {
      this.stampOf = now;
      this.stamp = {};
    }
  }

  constructor(
    mount: HTMLElement,
    blocks: Block[],
    live: Live,
    notify: () => void,
    bubbleSeen: () => void,
  ) {
    this.live = live;
    this.notify = notify;
    this.bubbleSeen = bubbleSeen;
    this.emitted = blocks;

    const state = EditorState.create({
      schema,
      doc: docOf(blocks),
      plugins: [freshIds, formatPlugin],
    });
    this.view = new EditorView(
      { mount },
      {
        state,
        // One text field for assistive technology, named as the textareas it replaces were.
        attributes: () => ({
          class: "doc-run",
          translate: "no",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": this.live.t("block.kind.text"),
        }),
        nodeViews: {
          blk: (n, v, g) => new BlockView(n, v, g, this),
          atom: (n, v, g) => new BlockView(n, v, g, this),
        },
        dispatchTransaction: (tr) => this.apply(tr),
        handleKeyDown: (_v, e) => this.key(e),
        handlePaste: (_v, e) => this.paste(e),
        // Every key that writes or moves the caret: above the phone's bar first, then the engine's own scroll.
        handleScrollToSelection: (v) => {
          aboveBar(v);
          return false;
        },
        // A backtick over selected words makes them code (Ctrl+E is Boni's window).
        // Letters over a block that is not text (the arrows reach it) go in a line of their own after it.
        handleTextInput: (v, from, to, text) => {
          if (this.lineAfter(text)) return true;
          return text === "`" && from < to && formattable(v.state)
            ? toggleFormat(v, "code")
            : false;
        },
        // Ctrl+click (Cmd on a Mac) opens a link or what a mention names, as in an editor of code; a click alone
        // puts the caret in it, and typing in it never opens anything (task 110).
        handleClick: (v, pos, e) => {
          if (!(e.ctrlKey || e.metaKey)) return false;
          const href = linkAt(v.state, pos, pos)?.span.href;
          if (href) {
            void openUrl(href);
            return true;
          }
          if (!mentionAt(v.state, pos, pos)) return false;
          this.openMention(pos);
          return true;
        },
        handleDrop: (v, e, _s, moved) => this.drop(v, e as DragEvent, moved),
        clipboardTextSerializer: (slice) => copied(slice),
        handleDOMEvents: {
          beforeinput: (_v, e) => {
            // The window's own undo (its menu, a phone's shake) is the page's undo.
            const type = (e as InputEvent).inputType;
            if (type !== "historyUndo" && type !== "historyRedo") return false;
            e.preventDefault();
            undoPage(type === "historyRedo");
            return true;
          },
          compositionstart: () => {
            this.lineAfter("");
            return false;
          },
          keydown: (v) => {
            keyInText(v);
            return false;
          },
          focus: (v) => {
            focusTaken(v);
            active = this;
            writeInSide(this.live.ctx.beside);
            onEditorLeaving(() => this.readScreen());
            onTextCaret(() => this.changedAt());
            formatSeen(v, { focused: true });
            this.selectionChanged();
            return false;
          },
          pointerdown: (v, e) => {
            if ((e as PointerEvent).button !== 0) return false;
            this.held = true;
            formatSeen(v, { held: true });
            const up = () => {
              window.removeEventListener("pointerup", up, true);
              window.removeEventListener("pointercancel", up, true);
              this.held = false;
              // After the engine has read where the pointer left the selection.
              this.later(() => {
                formatSeen(v, { held: false });
                this.named();
                this.selectionChanged();
              });
            };
            window.addEventListener("pointerup", up, true);
            window.addEventListener("pointercancel", up, true);
            return false;
          },
          compositionend: (v) => {
            this.later(() => {
              formatSeen(v, { redraw: true });
              this.named();
              this.selectionChanged();
            });
            return false;
          },
          blur: (v, e) => {
            if (active === this) onEditorLeaving(null);
            formatSeen(v, { focused: false });
            // The text left for anything but more of it (a title, a property, another screen) is saved now, as a
            // field is when it is left; nothing waits for the timer (D-65).
            const to = (e as FocusEvent).relatedTarget;
            if (!(to instanceof Element && to.closest(".doc-run"))) {
              this.readScreen();
              flushPage();
              void flushRowBody();
            }
            this.later(() => this.selectionChanged());
            return false;
          },
        },
      },
    );
    unseenByReact(this.view.dom);
  }

  destroy() {
    if (active === this) {
      active = null;
      putSlashIn(null);
      onEditorLeaving(null);
      onTextCaret(null);
    }
    this.view.destroy();
  }

  /** Done once the event is over, unless the block picked in it took this text away (problem 348). */
  later(run: () => void) {
    setTimeout(() => {
      if (!this.view.isDestroyed) run();
    }, 0);
  }

  /** What the screen shows and the engine has not read yet (a word being composed, a selection a key moved). */
  readScreen() {
    readScreen(this.view);
  }

  apply(tr: Transaction) {
    const before = this.view.state;
    const state = before.apply(tr);
    this.showText(state);
    this.view.updateState(state);
    if (state.doc !== before.doc) {
      if (tr.getMeta(FROM_PAGE)) this.emitted = blocksOfDoc(state.doc);
      else {
        this.was = before.selection;
        // In its own document: what the screen had is read as the text is left for the one beside it.
        inDoc(this.live.ctx.page.id, () =>
          this.write(state, tr.getMeta(FORMAT_EDIT) === true, tr.getMeta(PASTED) === true),
        );
        this.was = null;
      }
    }
    this.selectionChanged();
  }

  /**
   * The document changed by typing (or by a format or a paste: a step of Undo of its own): the page's blocks written
   * back.
   */
  write(state: EditorState, format = false, pasted = false) {
    const next = blocksOfDoc(state.doc);
    const old = this.emitted;
    this.emitted = next;
    const doc = editingDoc();
    if (!doc) return;
    const full = spliceRun(
      doc.spec.blocks,
      old.map((b) => b.id),
      next,
    );
    // Markdown just typed at a line's start turns the block into another kind (not while a word is composed).
    if (format) {
      setPageBlocks(full);
      return;
    }
    if (!this.view.composing && next.length === old.length) {
      const i = next.findIndex((b, k) => b !== old[k]);
      const was = old[i];
      const now = next[i];
      if (i >= 0 && was && now && isText(was) && next.every((b, k) => k === i || b === old[k])) {
        const edit = shortcutTyped(full, full.indexOf(now), was.text, blockId);
        if (edit) {
          setPageBlocks(edit.blocks);
          if (edit.focus) setPageFocus(edit.focus);
          return;
        }
      }
    }
    setPageBlocks(full, pasted ? undefined : this.caret()?.block.id);
  }

  /** The page's blocks for this run, as the store has them: the document takes the ones that changed. */
  sync(blocks: Block[]) {
    const old = this.emitted;
    if (old.length === blocks.length && old.every((b, i) => b === blocks[i])) return;
    const min = Math.min(old.length, blocks.length);
    let s = 0;
    while (s < min && old[s] === blocks[s]) s++;
    let e = 0;
    while (e < min - s && old[old.length - 1 - e] === blocks[blocks.length - 1 - e]) e++;
    const state = this.view.state;
    const doc = state.doc;
    let from = 0;
    for (let i = 0; i < s; i++) from += doc.child(i).nodeSize;
    let to = from;
    for (let i = s; i < old.length - e; i++) to += doc.child(i).nodeSize;
    const kept = this.place(state.selection);
    const tr = state.tr.replaceWith(from, to, blocks.slice(s, blocks.length - e).map(nodeOf));
    if (kept) {
      const sel = this.at(tr.doc, kept);
      if (sel) tr.setSelection(sel);
    }
    tr.setMeta(FROM_PAGE, true);
    tr.setMeta("addToHistory", false);
    this.view.dispatch(tr);
  }

  /** A selection as blocks and places in their text: it stays where it was when the blocks around it change. */
  place(sel: Selection) {
    if (!(sel instanceof TextSelection)) return null;
    const side = (pos: number) => {
      const $p = sel.$anchor.doc.resolve(pos);
      if ($p.depth < 1) return null;
      return { id: String($p.node(1).attrs.id), off: $p.parentOffset };
    };
    const anchor = side(sel.anchor);
    const head = side(sel.head);
    return anchor && head ? { anchor, head } : null;
  }
  at(doc: PMNode, kept: NonNullable<ReturnType<RunCore["place"]>>) {
    const find = (p: { id: string; off: number }) => {
      let found: number | null = null;
      doc.forEach((n, pos) => {
        if (found === null && n.attrs.id === p.id && n.isTextblock)
          found = pos + 1 + Math.min(p.off, n.content.size);
      });
      return found;
    };
    const a = find(kept.anchor);
    const h = find(kept.head);
    return a !== null && h !== null ? TextSelection.create(doc, a, h) : null;
  }

  /** The selection before the change being written. */
  private was: Selection | null = null;
  /** Where a change is made (the end of what is selected), for its Undo; null without the keys in this text. */
  changedAt() {
    const sel = this.was ?? this.view.state.selection;
    const p = this.view.hasFocus() ? this.place(sel) : null;
    if (!p) return null;
    const end = sel.head < sel.anchor ? p.anchor : p.head;
    return { block: end.id, at: end.off };
  }

  /** The caret's block (the head of a selection), its index in the run and its place in its text. */
  caret() {
    const sel = this.view.state.selection;
    const doc = this.view.state.doc;
    if (sel instanceof NodeSelection && sel.$from.depth === 0) {
      const index = sel.$from.index(0);
      return { index, node: sel.node, block: blockOfNode(sel.node), off: 0 };
    }
    const $h = sel.$head;
    if ($h.depth < 1) return null;
    const index = $h.index(0);
    const node = doc.child(index);
    return { index, node, block: blockOfNode(node), off: $h.parentOffset };
  }

  /** The ids of the blocks a selection touches, in order. */
  touched(): string[] {
    const { from, to } = this.view.state.selection;
    const ids: string[] = [];
    this.view.state.doc.forEach((n, pos) => {
      if (pos + n.nodeSize > from && pos <= to) ids.push(String(n.attrs.id));
    });
    return ids;
  }

  /** The block on screen before or after one (in another run, or none). */
  near(id: string, dir: -1 | 1): Block | undefined {
    const order = this.live.ctx.order;
    const i = order.indexOf(id);
    const other = i < 0 ? undefined : order[i + dir];
    return other ? this.live.ctx.byId.get(other) : undefined;
  }

  /** A block that is not text chosen, as the arrows choose it: in this text, or outside it. */
  choose(b: Block) {
    if (this.viewOf(b.id)) setPageFocus({ block: b.id, at: "start" });
    else this.selectBlocks(b.id, b.id);
  }

  /** Leaves the text with blocks selected (Esc, Ctrl+A twice, Shift+arrows past the run). */
  selectBlocks(from: string, to: string) {
    this.view.dom.blur();
    selectBlocks(from, to);
  }

  /**
   * A table shows as its text while the caret is in it, and painted again once it leaves. Not while a pointer is down
   * (what it presses, in the text or below it, would move from under it), and before the engine puts the caret there:
   * what is not shown has no place.
   */
  showText(state: EditorState) {
    if (this.held) return;
    const $h = state.selection.$head;
    const here = $h.depth > 0 && (this.view.hasFocus() || this.bubble?.editing);
    const id = here ? String($h.node(1).attrs.id) : null;
    if (id === this.writing) return;
    if (pressed) return void pressed.add(this);
    const was = this.writing;
    this.writing = id;
    for (const v of this.views) if (v.block.id === was || v.block.id === id) v.refresh();
  }

  /** Where the caret goes in the painted table at this place of the run (its start or its end); null for any other. */
  tableAt(index: number, end: boolean): number | null {
    const doc = this.view.state.doc;
    const node = index < 0 ? null : doc.maybeChild(index);
    if (!node || !this.viewOf(String(node.attrs.id))?.table) return null;
    let pos = 0;
    for (let k = 0; k < index; k++) pos += doc.child(k).nodeSize;
    return pos + (end ? node.nodeSize - 1 : 1);
  }

  /** The caret put at `off` of a painted table's text (a click in a cell); `extend`: the selection grown to there. */
  intoTable(id: string, off: number, extend: boolean) {
    const at = this.at(this.view.state.doc, { anchor: { id, off }, head: { id, off } });
    if (!at) return;
    this.view.focus();
    this.goTo(at.head, extend);
  }
  private goTo(pos: number, extend: boolean) {
    const s = this.view.state;
    const from = extend ? s.selection.anchor : pos;
    this.view.dispatch(s.tr.setSelection(TextSelection.create(s.doc, from, pos)).scrollIntoView());
  }

  /** The painted tables a selection takes whole, tinted as its text is. */
  private tintTables() {
    const { from, to, empty } = this.view.state.selection;
    const on = new Set<string>();
    if (!empty)
      this.view.state.doc.forEach((n, pos) => {
        if (from <= pos + 1 && to >= pos + n.nodeSize - 1) on.add(String(n.attrs.id));
      });
    for (const v of this.tables) v.table?.classList.toggle("taken", on.has(v.block.id));
  }
  /** The blocks painted as tables now. */
  tables = new Set<BlockView>();

  selectionChanged() {
    const focused = this.view.hasFocus();
    this.showText(this.view.state);
    if (this.tables.size) this.tintTables();
    const i = this.caret();
    const id = focused && i ? i.block.id : null;
    if (id !== this.caretId) {
      const was = this.caretId;
      this.caretId = id;
      for (const v of this.views) if (v.block.id === was || v.block.id === id) v.refresh();
      caretWatch?.();
    }
    // The «/» menu: in the block with the caret, while its text is «/» and what filters it.
    let slash: RunCore["slash"] = null;
    const b = i?.block;
    // Closed for that «/» and not for the next one written there.
    if (b && this.slashOff?.id === b.id && !(isText(b) && b.text.startsWith("/")))
      this.slashOff = null;
    if (focused && b && isText(b) && this.view.state.selection.empty)
      if (b.type !== "code" && b.text.startsWith("/") && !b.text.includes("\n"))
        if (this.slashOff?.id !== b.id || this.slashOff.text !== b.text)
          slash = { id: b.id, query: b.text.slice(1) };
    if (slash?.id !== this.slash?.id || slash?.query !== this.slash?.query) {
      this.slash = slash;
      this.notify();
      if (!slash) this.takeSlashBack();
    }
    // The menu over selected text, or over the link the caret is in; kept while its field for an address is open.
    if (this.bubble?.editing) {
      this.bubbleSeen();
      return;
    }
    const s = this.view.state;
    const mode =
      !focused || this.held || this.view.composing || slash
        ? null
        : formattable(s)
          ? "format"
          : s.selection.empty && linkAt(s)
            ? "link"
            : s.selection.empty && mentionAt(s)
              ? "mention"
              : null;
    // A mention being opened (Ctrl+click) keeps its request while the caret stays in it.
    const open =
      mode === "mention" && this.bubble?.mode === "mention" ? this.bubble.open : undefined;
    const next: Bubble | null = mode ? { mode, editing: false, ...(open ? { open } : {}) } : null;
    if (next || this.bubble) {
      this.bubble = next;
      this.bubbleSeen();
    }
  }

  /**
   * The menu the phone bar's «+» opened closed with nothing chosen: its «/» goes, with the line made for it, and the
   * page is as it was (problem 257). What was typed after the «/» stays.
   */
  private takeSlashBack() {
    const put = slashPut();
    const full = blocksNow();
    const clean = withoutPut(full);
    putSlashIn(null);
    if (!put || clean === full) return;
    const b = full.find((x) => x.id === put.id);
    const alone = !!b && isText(b) && b.text === "/";
    const rest = full.filter((x) => x.id !== put.id);
    const before = put.blocks.filter((x) => x.id !== put.id);
    // Nothing typed after it and nothing else changed meanwhile (a box ticked by the tap that closed it): the line it
    // came from is a copy, and a toggle opened to take the new one.
    const as = (x: Block | undefined) => JSON.stringify({ ...x, open: null });
    const only =
      alone &&
      rest.length === before.length &&
      rest.every(
        (x, i) => x === before[i] || (x.id === put.focus.block && as(x) === as(before[i])),
      );
    const inIt = this.caret()?.block.id === put.id;
    if (!only || !pageBackTo(put)) setPageBlocks(clean);
    // The caret where it was, unless what closed the menu was a tap on another line: it stays there.
    if (alone && inIt && this.view.hasFocus()) setPageFocus(put.focus);
  }

  /** Tab and Shift+Tab: the blocks the selection touches one level in, or out. */
  nest(out: boolean) {
    const ids = this.touched();
    const full = blocksNow();
    const b = this.caret()?.block;
    if (ids.length > 1) setPageBlocks(indented(full, ids, out ? -1 : 1));
    else if (b) {
      const next = tabIn(full, full.indexOf(b), this.near(b.id, -1), out);
      if (next) setPageBlocks(next);
    }
  }

  /** What the mention at `pos` names, opened (Ctrl+click): the caret goes into it and its menu says what came of it. */
  openMention(pos: number) {
    const v = this.view;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)));
    this.bubble = { mode: "mention", editing: false, open: ++mentionAsks };
    this.bubbleSeen();
  }

  /**
   * What the mentions' records are called now, drawn; not in the middle of a word being composed, nor with a pointer
   * down (the text would move under it): then, when that ends.
   */
  named() {
    if (!this.held && !this.view.composing) formatSeen(this.view, { names: this.live.ctx.names });
  }

  /** The field for a link's address opened (Ctrl+K, the menu's button) or closed. */
  editLink(on: boolean) {
    if (on) {
      const s = this.view.state;
      const mode = formattable(s) ? "format" : linkAt(s)?.span.kind === "link" ? "link" : null;
      if (!mode) return;
      this.bubble = { mode, editing: true };
      this.bubbleSeen();
      return;
    }
    this.bubble = null;
    this.selectionChanged();
  }

  /** The keys that act on blocks; the rest are the text's own. */
  key(e: KeyboardEvent): boolean {
    if (e.isComposing || e.keyCode === 229) {
      // A word being composed over a block that is not text: its line is there before it starts. A phone's keyboard
      // says 229 of every key, Retroceso too, and which one it is not («Unidentified»): `compositionstart` does it.
      if (!e.isComposing && e.key === "Process") this.lineAfter("");
      return false;
    }
    if (e.key === "Dead") this.lineAfter("");
    // The «/» menu follows these (its own listener, after this one).
    if (this.slash && ["ArrowUp", "ArrowDown", "Enter", "Escape"].includes(e.key)) return true;
    // Right after a click or an arrow the editor may not have read where the caret went yet. Not for the Backspace the
    // engine makes itself (a plain Event, no KeyboardEvent) to ask whether a deletion it found on the screen, a
    // browser's or a phone's keyboard's, is ours to do: the screen already shows the text after it, so its caret is
    // where the deletion ended, and a word deleted up to a line's start would pass for a Backspace pressed there. The
    // engine's own selection is still where the caret was before it (task 211).
    if (e.key !== "Backspace" || e instanceof KeyboardEvent) this.readScreen();
    const view = this.view;
    const sel = view.state.selection;
    const mod = e.ctrlKey || e.metaKey;
    const i = this.caret();
    if (!i) return false;
    const b = i.block;
    const first = i.index === 0;
    const last = i.index === view.state.doc.childCount - 1;
    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      // Bold, italic, strikethrough (Ctrl+Shift+X, as Slack's: Ctrl+Shift+S is a browser's screenshot) and a link
      // (Ctrl+K with words selected or the caret in a link; otherwise it is the search). Ctrl+U has no Markdown.
      const wrap =
        !e.shiftKey && k === "b"
          ? "strong"
          : !e.shiftKey && k === "i"
            ? "em"
            : e.shiftKey && k === "x"
              ? "strike"
              : null;
      if (wrap) return toggleFormat(view, wrap);
      if (!e.shiftKey && k === "u") return true;
      if (!e.shiftKey && k === "k") {
        if (!formattable(view.state) && linkAt(view.state)?.span.kind !== "link") return false;
        this.editLink(true);
        return true;
      }
    }
    // Space on an image (the arrows reach it): shown large, as a click does.
    if (e.key === " " && !mod && sel instanceof NodeSelection) {
      const on = blockOfNode(sel.node);
      if (hasImage(on)) {
        viewImage(firstImage(on));
        return true;
      }
    }
    switch (e.key) {
      case "Tab": {
        const ids = this.touched();
        if (ids.length < 2 && b.type === "code") {
          // Always the block's own, also with nothing to take out: Esc is the way out of it.
          const start = sel.$from.start(1);
          const tr = view.state.tr;
          for (const x of codeTab(b.text, sel.from - start, sel.to - start, e.shiftKey).reverse())
            tr.insertText(x.put, start + x.at, start + x.at + x.cut);
          if (tr.docChanged) view.dispatch(tr.setMeta(PASTED, true).scrollIntoView());
          return true;
        }
        this.nest(e.shiftKey);
        return true;
      }
      case "Enter":
        if (e.altKey) return false;
        if (e.shiftKey && !mod) {
          if (isText(b)) view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
          return true;
        }
        if (isText(b) && b.type === "code" && !mod) {
          view.dispatch(view.state.tr.insertText("\n").scrollIntoView());
          return true;
        }
        return this.enter(true);
      case "Backspace":
        // Held down from the line it was pressed in, it stops at a block that is not text.
        if (e.repeat && sel instanceof NodeSelection) return true;
        if (!sel.empty) {
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView());
          return true;
        }
        // With Ctrl too: there is no word to delete here (problem 381). Held down with it, it stops at the line's edge.
        if (i.off > 0 || e.altKey || !isText(b)) return false;
        if (mod && e.repeat) return true;
        {
          const full = blocksNow();
          const prev = this.near(b.id, -1);
          const edit = backspaceAtStart(full, full.indexOf(b), prev);
          if (edit) {
            setPageBlocks(edit.blocks);
            if (edit.focus) setPageFocus(edit.focus);
          } else if (prev) {
            if (!e.repeat) this.choose(prev);
          }
          // At the page's start, up to its name; held down, it stops here and never goes on deleting the name.
          else if (!e.repeat && this.live.ctx.order[0] === b.id) toTitle(view.dom);
        }
        return true;
      case "Delete":
        if (e.repeat && sel instanceof NodeSelection) return true;
        if (!sel.empty) {
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView());
          return true;
        }
        if (!isText(b) || i.off < i.node.content.size || e.altKey) return false;
        if (mod && e.repeat) return true;
        {
          // At a block's end, the next text block comes up into it; one that is not text is chosen (problem 380).
          const next = this.near(b.id, 1);
          if (next && isText(next)) {
            const joined = { ...b, text: b.text + next.text } as TextBlock;
            setPageBlocks(
              blocksNow().flatMap((x) => (x.id === next.id ? [] : x.id === b.id ? [joined] : [x])),
            );
            setPageFocus({ block: b.id, at: b.text.length });
          } else if (next && !e.repeat) this.choose(next);
        }
        return true;
      case "Escape": {
        // Out of the text, the blocks it was in selected (as Notion's): the next Esc lets go of them.
        const ids = this.touched();
        this.selectBlocks(ids[0] ?? b.id, ids[ids.length - 1] ?? b.id);
        return true;
      }
      case "a":
      case "A": {
        if (!mod || e.altKey || e.shiftKey) return false;
        const start = view.state.doc.resolve(sel.from);
        const end = view.state.doc.resolve(sel.to);
        const inOne = start.depth >= 1 && end.depth >= 1 && start.index(0) === end.index(0);
        const whole = inOne && sel.from === start.start(1) && sel.to === start.end(1);
        if (isText(b) && inOne && !whole) {
          // Ctrl+A: the block's text; a second time, every block of the page.
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.create(view.state.doc, start.start(1), start.end(1)),
            ),
          );
          return true;
        }
        const order = this.live.ctx.order;
        if (order.length) this.selectBlocks(order[0] as string, order[order.length - 1] as string);
        return true;
      }
      case "ArrowUp":
      case "ArrowLeft":
      case "ArrowDown":
      case "ArrowRight": {
        if (mod || e.altKey) return false;
        // In a line written from right to left, ← goes on and → goes back.
        const vertical = e.key === "ArrowUp" || e.key === "ArrowDown";
        const dom = vertical ? undefined : this.viewOf(b.id)?.dom;
        const rtl = dom && getComputedStyle(dom).direction === "rtl";
        const up = e.key === "ArrowUp" || e.key === (rtl ? "ArrowRight" : "ArrowLeft");
        const edgeOfRun = up ? first : last;
        // A painted table shows none of its text: the browser's own arrow would pass over it (problem 272).
        const table = edgeOfRun ? null : this.tableAt(i.index + (up ? -1 : 1), up);
        if (!edgeOfRun && table === null) return false;
        const edge = vertical
          ? view.endOfTextblock(up ? "up" : "down")
          : sel.empty && (up ? i.off === 0 : i.off === i.node.content.size);
        if (!edge || (e.shiftKey && !vertical)) return false;
        if (table !== null) {
          this.goTo(table, e.shiftKey);
          return true;
        }
        const other = this.near(b.id, up ? -1 : 1);
        if (e.shiftKey) {
          // Past the run's first or last line with Shift: whole blocks, from where the selection began.
          const from = this.place(sel)?.anchor.id ?? b.id;
          this.selectBlocks(from, other?.id ?? b.id);
          return true;
        }
        if (!other) return up && toTitle(view.dom);
        if (isText(other)) setPageFocus({ block: other.id, at: up ? "end" : "start" });
        else this.selectBlocks(other.id, other.id);
        return true;
      }
    }
    return false;
  }

  /**
   * With a block that is not text chosen (an image, a file, a page), a line with `text` right after it, the caret at
   * its end; what is typed never takes the block's place (problem 69). False when no such block is chosen.
   */
  lineAfter(text: string): boolean {
    const { state } = this.view;
    const sel = state.selection;
    if (!(sel instanceof NodeSelection)) return false;
    const line = nodeOf({ ...emptyText(blockId(), indentOf(blockOfNode(sel.node))), text });
    const tr = state.tr.insert(sel.to, line);
    tr.setSelection(TextSelection.create(tr.doc, sel.to + 1 + line.content.size));
    this.view.dispatch(tr.scrollIntoView());
    return true;
  }

  /** Enter: the block goes on in the next one (what is selected is deleted first). */
  enter(byKey: boolean): boolean {
    const view = this.view;
    const sel = view.state.selection;
    if (sel instanceof NodeSelection) {
      // On a block that is not text: a line of text after it.
      const full = blocksNow();
      const b = blockOfNode(sel.node);
      const made = emptyText(blockId(), indentOf(b));
      const at = full.indexOf(b);
      setPageBlocks([...full.slice(0, at + 1), made, ...full.slice(at + 1)]);
      setPageFocus({ block: made.id, at: "start" });
      return true;
    }
    if (!sel.empty) view.dispatch(view.state.tr.deleteSelection());
    const i = this.caret();
    if (!i || !isText(i.block)) return byKey;
    const full = blocksNow();
    const edit = enterIn(full, full.indexOf(i.block), i.off, blockId);
    if (!edit) return byKey;
    setPageBlocks(edit.blocks);
    if (edit.focus) setPageFocus(edit.focus);
    return true;
  }

  /**
   * Paste: files are kept and shown here; text comes in with its format as blocks and Markdown (task 238), or plain
   * where there is none to keep: in code, inside a format, and with Ctrl+Mayús+V. Several lines make blocks.
   */
  paste(e: ClipboardEvent): boolean {
    const data = e.clipboardData;
    if (!data) return false;
    this.readScreen();
    const view = this.view;
    const i = this.caret();
    const files = filesPasted(data);
    if (files.length) {
      void addFilesToPage(files, i?.block.id ?? null);
      return true;
    }
    const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
    if (!text) return true;
    if (!i) return true;
    // An address pasted over words makes them its link.
    const web = text.trim();
    if (/^https?:\/\/\S+$/i.test(web) && formattable(view.state) && linkSelection(view, web))
      return true;
    const full = blocksNow();
    // In an empty line or item, a numbered list goes on from the one above.
    const above = isText(i.block) && !i.block.text ? countedAbove(full, full.indexOf(i.block)) : 0;
    let rich = i.block.type === "code" ? null : richPasted(data, above);
    if (this.pasteInCell(text, rich)) return true;
    const only = rich?.length === 1 ? rich[0] : undefined;
    const becomes = !!only && this.becomes(only);
    // One line goes in where the caret is: of a list or a heading, its words, unless its block is still empty.
    if (only && isText(only) && only.type !== "code" && !tableOf(only.text) && !becomes) {
      // With the spaces it was copied with, which its Markdown leaves out.
      const [, a = "", b = ""] = /^([ \t]*)[^\n]*?([ \t]*)$/.exec(text) ?? [];
      const line = a + (this.lineHere(a + only.text + b) ? only.text : plainText(only.text)) + b;
      if (this.lineAfter(line)) return true;
      view.dispatch(view.state.tr.insertText(line).setMeta(PASTED, true).scrollIntoView());
      return true;
    }
    if (only?.type === "code" && !becomes && !text.includes("\n")) rich = null;
    if (!rich && !text.includes("\n") && this.lineAfter(text)) return true;
    if (i.block.type === "code" || (!rich && !text.includes("\n"))) {
      view.dispatch(view.state.tr.insertText(text).setMeta(PASTED, true).scrollIntoView());
      return true;
    }
    const incoming = rich ?? blocksPasted(data, above);
    if (view.state.selection instanceof NodeSelection) {
      const after = full.indexOf(i.block) + 1;
      const own = fresh(incoming, blockId, 0, i.block.at, full);
      setPageBlocks([...full.slice(0, after), ...own, ...full.slice(after)]);
      const last = own[own.length - 1];
      if (last) setPageFocus({ block: last.id, at: "end" });
      return true;
    }
    // What is selected goes and what is pasted comes in at once: one step of Undo (task 245).
    const at = this.cleared();
    const r =
      at && pastedInto(at.blocks, { id: at.id, start: at.off, end: at.off }, incoming, blockId);
    if (!r) {
      view.dispatch(view.state.tr.insertText(text).setMeta(PASTED, true).scrollIntoView());
      return true;
    }
    setPageBlocks(r.blocks);
    setPageFocus(r.focus);
    return true;
  }

  /** The page's blocks without what is selected, and where the caret is left in them; nothing is written yet. */
  private cleared(): { blocks: Block[]; id: string; off: number } | null {
    const tr = this.view.state.tr.deleteSelection();
    const $at = tr.selection.$from;
    if ($at.depth < 1 || !$at.parent.isTextblock) return null;
    const full = blocksNow();
    const blocks = tr.docChanged
      ? spliceRun(
          full,
          this.emitted.map((b) => b.id),
          blocksOfDoc(tr.doc),
        )
      : full;
    return { blocks, id: String($at.node(1).attrs.id), off: $at.parentOffset };
  }

  /**
   * Pasted in a cell of a table, it is the cell's: in one line and its bars escaped, or the table would break (t02-10).
   * False anywhere else.
   */
  private pasteInCell(text: string, rich: Block[] | null): boolean {
    const { state } = this.view;
    const { $from, $to } = state.selection;
    if (this.caret()?.block.type !== "text" || $from.parent !== $to.parent) return false;
    if (!inCell($from.parent.textContent, $from.parentOffset, $to.parentOffset)) return false;
    const words = rich?.map((b) =>
      isText(b) && b.type !== "code" && !tableOf(b.text) ? b.text : null,
    );
    // With its format, when it is all words in lines; of a table or code, the words.
    const said = words && !words.includes(null) ? inCellText(words.join("\n")) : null;
    const [, a = "", b = ""] = /^([ \t]*)[^\n]*?([ \t]*)$/.exec(text) ?? [];
    const line = said !== null && this.lineHere(a + said + b) ? a + said + b : inCellText(text);
    this.view.dispatch(state.tr.insertText(line).setMeta(PASTED, true).scrollIntoView());
    return true;
  }

  /** Whether the block the selection leaves empty turns into this one pasted (a paragraph's words never do). */
  private becomes(b: Block): boolean {
    const s = this.view.state.selection;
    if (b.type === "text" || s instanceof NodeSelection) return b.type !== "text";
    const here = this.caret()?.block;
    const all = s.$from.parent === s.$to.parent && s.to - s.from === s.$from.parent.content.size;
    return all && here?.type === "text";
  }
  /** Whether Markdown put where the caret is reads there as it did alone: not inside a format, nor stuck to a mark. */
  private lineHere(md: string): boolean {
    const { $from, $to } = this.view.state.selection;
    if ($from.parent !== $to.parent) return true;
    const text = $from.parent.textContent;
    const before = text.slice(0, $from.parentOffset);
    const after = text.slice($to.parentOffset);
    const inside = inlineSpans(before + after).some(
      (s) => s.from < before.length && before.length < s.to,
    );
    return (
      !inside &&
      plainText(before + md + after) === plainText(before) + plainText(md) + plainText(after)
    );
  }

  /** A drop: a block being moved and files are the page's; text from outside goes in as plain text. */
  drop(view: EditorView, e: DragEvent, moved: boolean): boolean {
    if (this.live.ctx.drag) return true;
    const dt = e.dataTransfer;
    if (!dt) return false;
    if (dt.files.length) return true;
    if (moved) return false;
    const text = dt.getData("text/plain").replace(/\r\n?/g, "\n");
    const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!text || !at) return true;
    const $p = view.state.doc.resolve(at.pos);
    if (!$p.parent.isTextblock) return true;
    view.dispatch(view.state.tr.insertText(text, at.pos));
    return true;
  }

  openMenu(m: Menu | null) {
    const was = this.menu?.id;
    this.menu = m;
    for (const v of this.views) if (v.block.id === was || v.block.id === m?.id) v.refresh();
    this.notify();
  }

  /** The block with this id drawn now, if it is in this run. */
  viewOf(id: string): BlockView | undefined {
    for (const v of this.views) if (v.block.id === id) return v;
    return undefined;
  }

  /** The caret asked for a block of this run (a key that made or joined blocks, a click below the text). */
  takeFocus(f: { block: string; at: "start" | "end" | number }): boolean {
    const doc = this.view.state.doc;
    let target: { pos: number; node: PMNode } | null = null;
    doc.forEach((n, pos) => {
      if (!target && n.attrs.id === f.block) target = { pos, node: n };
    });
    if (!target) return false;
    const { pos, node } = target as { pos: number; node: PMNode };
    const tr = this.view.state.tr;
    if (node.isTextblock) {
      const size = node.content.size;
      const off = f.at === "start" ? 0 : f.at === "end" ? size : Math.max(0, Math.min(size, f.at));
      tr.setSelection(TextSelection.create(doc, pos + 1 + off));
    } else tr.setSelection(NodeSelection.create(doc, pos));
    this.view.focus();
    this.view.dispatch(tr.scrollIntoView());
    return true;
  }
}

/** A transaction that brings the page's blocks in: nothing to write back. */
const FROM_PAGE = "boni-from-page";
/** A transaction that pastes, or that indents code: a step of Undo of its own, whatever was being typed (problem 71). */
const PASTED = "boni-pasted";

/** The last text of several blocks copied: what other programs are given, and its Markdown, for a paste here. */
let lastCopied: { said: string; md: string } | null = null;
/** What is pasted, as text: the Markdown of what was copied in Boni, which other programs get without its escapes. */
function pastedText(data: DataTransfer): string {
  const text = data.getData("text/plain").replace(/\r\n?/g, "\n");
  // An app of before leaves only a mark («1») there.
  const own = data.getData(OWN_BLOCKS);
  if (own.length > 1) return own;
  return ownCopy(data) && lastCopied?.said === text ? lastCopied.md : text;
}

/** On the clipboard beside the text: whole blocks copied here, whose Markdown comes back as it was. */
export const OWN_BLOCKS = "text/x-boni-blocks";
/** Whether what is on the clipboard was copied in Boni: its text is its Markdown. */
const ownCopy = (data: DataTransfer) =>
  data.types.includes(OWN_BLOCKS) || copiedHere(data.getData("text/html"));
/** What was copied elsewhere with its format, as blocks, while the page takes them; null when it is only text. */
function richPasted(data: DataTransfer, above = 0): Block[] | null {
  if (ownCopy(data)) return null;
  const made = blocksOfHtml(data.getData("text/html"), blockId, above);
  return made && blocksNow().length + made.length <= PAGE_LIMITS.blocks ? made : null;
}
/** The files a paste is of. A picture beside words with format is only how they looked (a table of a spreadsheet). */
export function filesPasted(data: DataTransfer): File[] {
  const files = [...data.files];
  return files.every((f) => f.type.startsWith("image/")) && richPasted(data) ? [] : files;
}
/**
 * The blocks a paste of several lines makes: what was copied in Boni as it was, what has a format with it, and
 * anything else a block a line, while a page takes that many (`PAGE_LIMITS`); more lines stay in their paragraphs,
 * which it may take. `above`: the items of the numbered list it lands under.
 */
export function blocksPasted(data: DataTransfer, above = 0): Block[] {
  const rich = richPasted(data, above);
  if (rich) return rich;
  const text = pastedText(data);
  if (ownCopy(data)) return markdownToBlocks(text);
  const blocks = blocksOfText(text, above);
  const apart = linesApart(blocks, blockId);
  return blocksNow().length + apart.length <= PAGE_LIMITS.blocks ? apart : blocks;
}

/** Every block of the document has an id of its own: one the engine made, or one copied, gets a new one. */
const freshIds = new Plugin({
  appendTransaction(trs, _old, state) {
    if (!trs.some((t) => t.docChanged)) return null;
    const seen = new Set<string>();
    let tr: Transaction | null = null;
    state.doc.forEach((n, pos) => {
      const id = n.attrs.id as string | null;
      if (id && !seen.has(id)) {
        seen.add(id);
        return;
      }
      const fresh = blockId();
      seen.add(fresh);
      const b = n.attrs.block as Block | null;
      tr ??= state.tr;
      tr.setNodeMarkup(pos, undefined, { id: fresh, block: b ? { ...b, id: fresh } : null });
    });
    return tr;
  },
});

/** What a copy of text says as plain text: the words inside one block, the blocks' Markdown across several. */
function copied(slice: Slice): string {
  const c = slice.content;
  const one = c.firstChild;
  lastCopied = null;
  if (c.childCount === 1 && one?.isTextblock && slice.openStart > 0) return one.textContent;
  const out: Block[] = [];
  c.forEach((n) => {
    out.push(blockOfNode(n));
  });
  const md = blocksToMarkdown(out);
  lastCopied = { said: markdownSaid(md), md };
  return lastCopied.said;
}

/** A block in the run, drawn as the page's blocks are (its controls, its marker, its text). */
class BlockView implements NodeView {
  dom: HTMLDivElement;
  contentDOM?: HTMLElement;
  node: PMNode;
  block: Block;
  /** Where the block that is not text is drawn by React (a file, a link to a page). */
  host: HTMLElement | null = null;
  /** Where the «/» menu is drawn, under the text. */
  under: HTMLElement | null = null;
  private core: RunCore;
  private gutter: HTMLElement;
  private addBtn: HTMLButtonElement;
  private menuBtn: HTMLButtonElement;
  private body: HTMLElement | null = null;
  private marker: HTMLElement | null = null;
  private markerFor = "";
  private who: HTMLElement | null = null;
  private overMark: HTMLElement | null = null;
  /** Its text painted as the table it is, and the block it was read from (null: its text shows). */
  table: HTMLElement | null = null;
  private tableNames: MentionNames | null = null;
  private tableFrom: Block | null = null;
  /** What it was last drawn from (`draw`). */
  private seen: { block: Block | null; stamp: object | null; own: string } = {
    block: null,
    stamp: null,
    own: "",
  };
  private drawn = {
    cls: "",
    indent: -1,
    out: 0,
    who: "",
    whoText: "",
    over: "",
    point: "",
    t: null as T | null,
    kind: "",
    open: "",
  };

  constructor(node: PMNode, _view: EditorView, _getPos: () => number | undefined, core: RunCore) {
    this.core = core;
    this.node = node;
    this.block = blockOfNode(node);
    const dom = el("div");
    this.dom = dom;
    // Each line goes the way its language is written, with its marker and its nesting (problem 382).
    if (node.isTextblock) dom.dir = "auto";
    const gutter = el("div", "blk-gutter");
    gutter.contentEditable = "false";
    const add = el("button", "blk-btn");
    add.type = "button";
    add.innerHTML = PLUS;
    add.setAttribute("aria-haspopup", "true");
    add.setAttribute("aria-expanded", "false");
    add.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = core.menu?.kind === "add" && core.menu.id === this.block.id;
      core.openMenu(open ? null : { kind: "add", id: this.block.id, anchor: add });
    });
    const handle = el("span", "blk-handle");
    handle.draggable = true;
    const menu = el("button", "blk-btn");
    menu.type = "button";
    menu.innerHTML = GRIP;
    menu.setAttribute("aria-haspopup", "true");
    menu.setAttribute("aria-expanded", "false");
    menu.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = core.menu?.kind === "block" && core.menu.id === this.block.id;
      core.openMenu(open ? null : { kind: "block", id: this.block.id, anchor: menu });
    });
    handle.append(menu);
    handle.addEventListener("dragstart", (e) => {
      if (!e.dataTransfer) return;
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", this.block.id);
      core.live.ctx.onDragStart(this.block.id);
    });
    handle.addEventListener("dragend", () => core.live.ctx.onDragEnd());
    gutter.append(add, handle);
    this.gutter = gutter;
    this.addBtn = add;
    this.menuBtn = menu;
    dom.append(gutter);
    if (node.isTextblock) {
      const body = el("div", "blk-body");
      const input = el("div", "blk-input");
      body.append(input);
      dom.append(body);
      this.body = body;
      this.contentDOM = input;
    } else {
      const host = el("div", "blk-in-text");
      host.contentEditable = "false";
      if (this.block.type === "divider") host.append(el("hr", "doc-divider"));
      dom.append(host);
      this.host = host;
      dom.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        core.openMenu({ kind: "point", id: this.block.id, x: e.clientX, y: e.clientY });
      });
    }
    dom.addEventListener("dragover", (e) => {
      if (!core.live.ctx.drag) return;
      e.preventDefault();
      const r = dom.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      // The sides make a column beside it; above or below it, the same column.
      const where: Where =
        fx < 0.15
          ? "left"
          : fx > 0.85
            ? "right"
            : e.clientY > r.top + r.height / 2
              ? "below"
              : "above";
      core.live.ctx.onDragOver(this.block.id, where);
    });
    dom.addEventListener("drop", (e) => {
      if (!core.live.ctx.drag) return;
      e.preventDefault();
      core.live.ctx.onDrop();
    });
    core.views.add(this);
    this.draw();
    if ((this.host && this.block.type !== "divider") || core.live.ctx.given.has(this.block.id))
      core.notify();
  }

  update(node: PMNode): boolean {
    if (node.type !== this.node.type) return false;
    const b = blockOfNode(node);
    // A block in the text that became another (a divider, a file) is drawn anew.
    if (!node.isTextblock && b.type !== this.block.type) return false;
    this.node = node;
    if (b !== this.block) {
      const atom = !node.isTextblock;
      this.block = b;
      this.draw();
      if (atom) this.core.notify();
    }
    return true;
  }

  /** The block's marker and its text's hints, as its kind and its data say; nothing when none of it changed. */
  draw() {
    const b = this.block;
    const ctx = this.core.live.ctx;
    const part = ctx.parts?.get(b.id);
    const own = `${b.type === "numbered" ? (ctx.numbers.get(b.id) ?? 1) : ""}|${part ? `${part.part}/${part.n}` : ""}`;
    if (this.seen.block === b && this.seen.stamp === this.core.stamp && this.seen.own === own)
      return;
    this.seen = { block: b, stamp: this.core.stamp, own };
    if (this.body && this.contentDOM && isText(b)) {
      const t = this.core.live.t;
      const kind = kindOf(b);
      const indent = indentOf(b);
      const want = `${b.type}|${indent}|${b.type === "todo" ? Boolean(b.done) : ""}|${
        b.type === "toggle" ? Boolean(b.open) : ""
      }|${b.type === "callout" ? b.icon : ""}|${t === this.drawn.t}`;
      if (want !== this.markerFor) {
        this.markerFor = want;
        this.marker?.remove();
        this.marker = this.makeMarker(b, t);
        if (this.marker) this.body.prepend(this.marker);
        this.body.className = `blk-body${b.type === "callout" ? " callout" : ""}`;
        this.contentDOM.dataset.placeholder =
          kind === "text" ? t("block.placeholder") : t(`block.kind.${kind}`);
        this.contentDOM.spellcheck = b.type !== "code";
      }
      if (b.type === "toggle") this.marker?.classList.toggle("rtl", RTL.test(b.text));
    }
    this.refresh();
  }

  private makeMarker(b: TextBlock, t: T): HTMLElement | null {
    const core = this.core;
    const put = (next: Block) => setPageBlocks(blocksNow().map((x) => (x.id === b.id ? next : x)));
    if (b.type === "bullet") {
      const m = el("span", "blk-mark");
      m.setAttribute("aria-hidden", "true");
      m.contentEditable = "false";
      m.textContent = DOTS[indentOf(b) % DOTS.length] as string;
      return m;
    }
    if (b.type === "numbered") {
      const m = el("span", "blk-mark num");
      m.setAttribute("aria-hidden", "true");
      m.contentEditable = "false";
      return m;
    }
    if (b.type === "todo") {
      const m = el("input", "blk-check");
      m.type = "checkbox";
      m.checked = Boolean(b.done);
      m.setAttribute("aria-label", t("block.done"));
      m.addEventListener("change", () => {
        const now = this.block;
        if (now.type === "todo") put({ ...now, done: m.checked });
      });
      // Its label is where a finger ticks it on the phone, wider than the box (styles.css).
      const hit = el("label", "blk-hit");
      hit.append(m);
      return hit;
    }
    if (b.type === "toggle") {
      const m = el("button", `blk-fold${b.open ? " open" : ""}`);
      m.type = "button";
      m.contentEditable = "false";
      m.innerHTML = CHEVRON;
      m.setAttribute("aria-expanded", String(Boolean(b.open)));
      m.setAttribute("aria-label", b.open ? t("block.fold") : t("block.unfold"));
      m.addEventListener("click", () => {
        const now = this.block;
        if (now.type === "toggle") put({ ...now, open: !now.open });
      });
      return m;
    }
    if (b.type === "callout") {
      const m = el("button", "blk-callout-icon");
      m.type = "button";
      m.contentEditable = "false";
      m.textContent = b.icon || "💡";
      m.title = t("page.iconChange");
      m.setAttribute("aria-label", t("page.iconChange"));
      m.setAttribute("aria-haspopup", "true");
      m.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = core.menu?.kind === "icon" && core.menu.id === this.block.id;
        core.openMenu(open ? null : { kind: "icon", id: this.block.id, anchor: m });
      });
      return m;
    }
    return null;
  }

  /**
   * The engine chose the block whole (the arrows or a click reached an image) or let go of it. Kept here, as part of
   * the block's class: the engine's own mark went as the block was drawn again with the caret in it (problem 69).
   */
  private chosen = false;
  selectNode() {
    this.chosen = true;
    this.refresh();
  }
  deselectNode() {
    this.chosen = false;
    this.refresh();
  }

  /** The block's text painted as a table, when it is one and nobody writes in it. */
  private drawTable() {
    const core = this.core;
    const b = this.block;
    const from = b.type === "text" && core.writing !== b.id ? b : null;
    const { names } = core.live.ctx;
    if (from === this.tableFrom && (!this.table || names === this.tableNames)) return;
    this.tableFrom = from;
    this.tableNames = names;
    const across = this.table?.querySelector(".md-table-scroll")?.scrollLeft ?? 0;
    this.table?.remove();
    this.table = null;
    core.tables.delete(this);
    const read = from && tableOf(from.text);
    if (!read || !this.body) return;
    this.table = drawTable(
      read,
      {
        write: (off, extend) => core.intoTable(this.block.id, off, extend),
        mention: (off) => {
          core.intoTable(this.block.id, off, false);
          core.openMention(core.view.state.selection.head);
        },
      },
      names,
    );
    this.contentDOM?.after(this.table);
    const scroll = across && this.table.querySelector(".md-table-scroll");
    if (scroll) scroll.scrollLeft = across;
    core.tables.add(this);
  }

  /** What the page says of the block now: selected, dragged, its number, who wrote it, how it is pointed at. */
  refresh() {
    this.drawTable();
    if (this.result && !this.core.live.ctx.given.has(this.block.id)) {
      this.result.remove();
      this.result = null;
    }
    const core = this.core;
    const live = core.live;
    const ctx = live.ctx;
    const b = this.block;
    const id = b.id;
    const kind = isText(b) ? kindOf(b) : b.type;
    const drag = ctx.drag;
    const target = drag && drag.over === id && drag.id !== id ? drag.where : null;
    const mark = live.marks?.blocks[id];
    const focusWho = live.marks?.focus ?? null;
    const lit = mark && (!focusWho || focusWho === mark.by) ? mark : null;
    const menuOpen = core.menu?.id === id;
    const over = live.over.find((o) => o.block === id);
    const cls = `blk blk-${kind}${ctx.selected.has(id) ? " selected" : ""}${menuOpen ? " menu-open" : ""}${
      drag?.id === id ? " dragging" : ""
    }${target ? ` drop-${target}` : ""}${lit ? " by-who" : ""}${core.caretId === id ? " caret" : ""}${
      this.chosen ? " ProseMirror-selectednode" : ""
    }${ctx.acted.has(id) ? " acted-on" : ""}${isText(b) && !b.text ? " empty" : ""}${b.type === "todo" && b.done ? " done" : ""}${this.table ? " as-table" : ""}${over ? " over-limit" : ""}`;
    const d = this.drawn;
    if (cls !== d.cls) {
      this.dom.className = cls;
      d.cls = cls;
    }
    if (this.dom.dataset.block !== id) this.dom.dataset.block = id;
    // Landing after what is nested under another: the line begins at that one's depth.
    const out = target && drag?.indent !== undefined ? indentOf(b) - drag.indent : 0;
    if (out !== d.out) {
      if (out > 0) this.dom.style.setProperty("--drop-out", `${out * 26}px`);
      else this.dom.style.removeProperty("--drop-out");
      d.out = out;
    }
    const indent = indentOf(b);
    if (indent !== d.indent) {
      this.dom.style.marginInlineStart = indent ? `${indent * 26}px` : "";
      d.indent = indent;
    }
    // With History open, the block in the colour of who wrote it last (decided 2026-10-30).
    const whoText = lit ? whoLabel(live.t, lit, live.locale) : "";
    const who = lit ? historyColor(lit.by) : "";
    if (who !== d.who || whoText !== d.whoText) {
      if (who) this.dom.style.setProperty("--who", who);
      else this.dom.style.removeProperty("--who");
      if (lit && !this.who) {
        this.who = el("span", "blk-who");
        // Not a word of the line: its direction is not worked out from it.
        this.who.dir = "ltr";
        this.who.contentEditable = "false";
        this.dom.prepend(this.who);
      }
      if (this.who) {
        if (lit) this.who.textContent = whoText;
        else {
          this.who.remove();
          this.who = null;
        }
      }
      d.who = who;
      d.whoText = whoText;
    }
    // Past a limit, so the page is not saved (task 209): how long it is, at its corner.
    const overText = over
      ? live.t("page.over.count", {
          n: over.length.toLocaleString(live.locale),
          max: over.max.toLocaleString(live.locale),
        })
      : "";
    if (overText !== d.over) {
      if (overText && !this.overMark) {
        this.overMark = el("span", "blk-over");
        this.overMark.dir = "ltr";
        this.overMark.contentEditable = "false";
        this.dom.prepend(this.overMark);
      }
      if (this.overMark) {
        if (overText) this.overMark.textContent = overText;
        else {
          this.overMark.remove();
          this.overMark = null;
        }
      }
      d.over = overText;
    }
    if (b.type === "numbered" && this.marker) {
      const n = `${ctx.numbers.get(id) ?? 1}.`;
      if (this.marker.textContent !== n) this.marker.textContent = n;
    }
    if (d.t !== live.t || d.kind !== kind) {
      const t = live.t;
      const name = ctx.menus.name(b);
      this.addBtn.title = t("block.add");
      this.addBtn.setAttribute("aria-label", t("block.add"));
      this.menuBtn.title = `${t("block.menu")}: ${name}`;
      this.menuBtn.setAttribute("aria-label", `${t("block.menu")}: ${name}`);
      d.t = live.t;
      d.kind = kind;
    }
    // Written only when it changes: a long note's thousands of blocks are refreshed on every key (A-15).
    const open = menuOpen ? (core.menu?.kind ?? "") : "";
    if (open !== d.open) {
      this.addBtn.classList.toggle("active", open === "add");
      this.addBtn.setAttribute("aria-expanded", String(open === "add"));
      this.menuBtn.classList.toggle("active", open === "block");
      this.menuBtn.setAttribute("aria-expanded", String(open === "block"));
      d.open = open;
    }
    this.point();
  }

  /**
   * How the block can be pointed at for Boni (F9, `Ctrl+Shift+E`), by reference: a paragraph of a note by its words'
   * key and which of the identical ones it is, a block of a page by its id; a line says nothing. Worked out again only
   * when the block or its place among the identical ones changes.
   */
  private point() {
    const live = this.core.live;
    const ctx = live.ctx;
    const b = this.block;
    const note = ctx.page.id.startsWith("row:") ? ctx.page.id.slice(4) : null;
    const part = note && isText(b) ? ctx.parts?.get(b.id) : null;
    const key = `${part ? `${part.part}/${part.n}` : ""}|${live.onPage}|${
      b.type === "page" ? (live.pageTitles.get(b.page) ?? "") : ""
    }`;
    if (this.drawn.point === key && this.pointFor === b && this.pointT === live.t) return;
    this.pointFor = b;
    this.pointT = live.t;
    this.drawn.point = key;
    const t = live.t;
    const attrs =
      note && part && isText(b)
        ? pointAttrs(
            { kind: "part", id: note, ...part },
            chipTitle(t("point.kind.part"), plainText(b.text)),
          )
        : note && b.type === "file"
          ? // An image alone in a note points at its file, as each image of a row does (Images.tsx; task 85).
            pointAttrs(
              { kind: "row", id: b.file },
              chipTitle(t("block.kind.file"), fileName(b.name)),
            )
          : live.onPage && b.type !== "divider"
            ? pointAttrs(
                { kind: "block", page: ctx.page.id, block: b.id },
                chipTitle(
                  ctx.menus.name(b),
                  isText(b)
                    ? plainText(b.text)
                    : b.type === "file"
                      ? fileName(b.name)
                      : b.type === "files"
                        ? b.files.map((f) => fileName(f.name)).join(", ")
                        : b.type === "page"
                          ? (live.pageTitles.get(b.page) ?? "")
                          : "",
                ),
              )
            : null;
    if (attrs) {
      this.dom.setAttribute("data-boni-ref", attrs["data-boni-ref"]);
      this.dom.setAttribute("data-boni-title", attrs["data-boni-title"]);
    } else {
      this.dom.removeAttribute("data-boni-ref");
      this.dom.removeAttribute("data-boni-title");
    }
  }
  private pointFor: Block | null = null;
  private pointT: T | null = null;

  stopEvent(e: Event): boolean {
    const target = e.target as Node | null;
    if (!target) return false;
    if (this.gutter.contains(target) || this.who?.contains(target)) return true;
    if (this.marker?.contains(target)) return true;
    if (this.under?.contains(target) || this.table?.contains(target)) return true;
    if (this.result?.contains(target)) return true;
    if (this.host?.contains(target)) return !!(target as Element).closest?.(OWN);
    return false;
  }

  ignoreMutation(m: MutationRecord | { type: "selection"; target: Node }): boolean {
    if (m.type === "selection") return false;
    const c = this.contentDOM;
    if (!c) return true;
    if (m.target === c && m.type === "attributes") return true;
    return !c.contains(m.target);
  }

  /** Where the «/» menu is drawn, made the first time it is needed. */
  slot(): HTMLElement | null {
    if (!this.body) return null;
    if (!this.under) {
      this.under = el("div", "blk-under");
      this.under.contentEditable = "false";
      this.under.dir = "ltr";
      this.body.append(this.under);
    }
    return this.under;
  }

  /** Where what an automation showed in this text is painted, under its words (AU-134). */
  private result: HTMLElement | null = null;
  resultSlot(): HTMLElement {
    if (!this.result) {
      this.result = el("div", "blk-given");
      this.result.contentEditable = "false";
      this.dom.append(this.result);
    }
    return this.result;
  }

  destroy() {
    this.core.views.delete(this);
    this.core.tables.delete(this);
    if (this.host && this.block.type !== "divider") this.core.notify();
  }
}

/**
 * Around every commit React reads the selection of the focused editable field by walking all its text
 * (`getSelectionInformation`), to put it back if the focus moved: in a long note that is every key, thousands of nodes
 * (A-15: 3,000 paragraphs, 9 ms a letter). The run's selection is the engine's own, so React is told the run is not an
 * editable field: its `contentEditable` property answers "inherit" (the attribute, what the browser edits by, stays
 * "true"). Nothing of the app reads the property; they ask `isContentEditable`.
 */
function unseenByReact(dom: HTMLElement) {
  Object.defineProperty(dom, "contentEditable", {
    configurable: true,
    get: () => "inherit",
    set: (v: string) => dom.setAttribute("contenteditable", v),
  });
}

/**
 * A run of text blocks on the page: `ids` are its blocks on screen, in order. The run's document follows the page's
 * blocks (an undo, a block turned into another kind, a block added from a menu) and writes them as text is typed.
 */
export function TextRun({ ids, ctx }: { ids: readonly string[]; ctx: RunContext }) {
  const host = useRef<HTMLDivElement>(null);
  const core = useRef<RunCore | null>(null);
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  const bubbles = useRef(new Set<() => void>()).current;
  const t = useStore((s) => s.t);
  const marks = useStore((s) => s.historyMarks);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const onPage = useStore((s) => s.page?.id === ctx.page.id);
  const pages = useStore((s) => s.pages);
  const focus = usePageFocus(ctx.beside);
  const over = useStore((s) => s.pageHeld[ctx.page.id] ?? NONE_OVER);
  const pageTitles = useRef<{ from: unknown; map: Map<string, string> }>({
    from: null,
    map: new Map(),
  });
  if (pageTitles.current.from !== pages)
    pageTitles.current = { from: pages, map: new Map((pages ?? []).map((p) => [p.id, p.title])) };
  const blocks = ids.map((id) => ctx.byId.get(id)).filter((b): b is Block => !!b);
  const live: Live = { ctx, t, marks, locale, onPage, pageTitles: pageTitles.current.map, over };

  useLayoutEffect(() => {
    if (!host.current) return;
    const c = new RunCore(host.current, blocks, live, redraw, () => {
      for (const f of bubbles) f();
    });
    core.current = c;
    return () => {
      c.destroy();
      core.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    const c = core.current;
    if (!c) return;
    c.live = live;
    c.sync(blocks);
    c.restamp();
    c.named();
    for (const v of c.views) v.draw();
    if (focus && "block" in focus && c.takeFocus(focus)) setPageFocus(null);
    // A menu of a block that is no more closes.
    if (c.menu && !blocks.some((b) => b.id === c.menu?.id)) c.openMenu(null);
  });

  const c = core.current;
  const menu = c?.menu;
  const menuBlock = menu ? ctx.byId.get(menu.id) : undefined;
  const slashView = c?.slash ? c.viewOf(c.slash.id) : undefined;
  const slashBlock = c?.slash ? ctx.byId.get(c.slash.id) : undefined;
  const slashSlot = slashView?.slot();
  const close = () => c?.openMenu(null);
  const menuName = menuBlock ? `${t("block.menu")}: ${ctx.menus.name(menuBlock)}` : "";
  return (
    <>
      <div ref={host} />
      <RunBubble core={core} seen={bubbles} t={t} />
      {c &&
        [...c.views].flatMap((v) =>
          v.host && v.block.type !== "divider"
            ? [createPortal(ctx.menus.inText(v.block), v.host, v.block.id)]
            : [],
        )}
      {c &&
        ctx.given.size > 0 &&
        [...c.views].flatMap((v) =>
          ctx.given.has(v.block.id) && isText(v.block)
            ? [createPortal(ctx.menus.given(v.block), v.resultSlot(), `given-${v.block.id}`)]
            : [],
        )}
      {c?.slash &&
        slashSlot &&
        slashBlock &&
        isText(slashBlock) &&
        createPortal(
          ctx.menus.slash(
            slashBlock,
            c.slash.query,
            () => {
              c.slashOff = { id: slashBlock.id, text: slashBlock.text };
              c.selectionChanged();
            },
            c.view.dom,
          ),
          slashSlot,
        )}
      {menu && menuBlock && menu.kind === "point" && (
        <PointMenu x={menu.x} y={menu.y} label={menuName} focusBack onClose={close}>
          {(done) => ctx.menus.block(menuBlock, done)}
        </PointMenu>
      )}
      {menu && menuBlock && menu.kind !== "point" && (
        <AnchoredBox
          anchor={menu.anchor}
          label={
            menu.kind === "add"
              ? t("block.add")
              : menu.kind === "icon"
                ? t("page.iconChange")
                : menuName
          }
          width={menu.kind === "add" ? 300 : menu.kind === "icon" ? 330 : 230}
          sheet={menu.kind === "block"}
          onClose={close}
        >
          {(done) =>
            menu.kind === "add"
              ? ctx.menus.add(menuBlock, done)
              : menu.kind === "icon"
                ? isText(menuBlock) && ctx.menus.icon(menuBlock, done)
                : ctx.menus.block(menuBlock, done)
          }
        </AnchoredBox>
      )}
    </>
  );
}

/** The menu over a run's selected text, drawn again on its own as the selection moves (not the run's blocks). */
function RunBubble({
  core,
  seen,
  t,
}: {
  core: { current: RunCore | null };
  seen: Set<() => void>;
  t: T;
}) {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  useLayoutEffect(() => {
    seen.add(tick);
    return () => {
      seen.delete(tick);
    };
  }, []);
  const c = core.current;
  if (!c?.bubble) return null;
  return <FormatBar view={c.view} bubble={c.bubble} t={t} setEditing={(on) => c.editLink(on)} />;
}
