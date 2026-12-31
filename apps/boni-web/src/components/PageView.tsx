import {
  blocksToMarkdown,
  buttonDoes,
  CATALOGUE,
  type ControlBlock,
  kindOf as catalogueKind,
  controlsOf,
  controlsOfBlock,
  feedOf,
  markdownSaid,
  NOT_CHOSEN,
  newBlock,
  notChosen,
  PAGE_LIMITS,
  pageUsesOf,
  partsOf,
  passedValues,
} from "@boni/views";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  GripVertical,
  IndentDecrease,
  IndentIncrease,
  Pencil,
  Play,
  Plus,
  SlidersHorizontal,
  Smile,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  controlChanged,
  loadPageLinks,
  pageOpened,
  pressPageButton,
} from "../automations/pagePress.ts";
import type { Page } from "../core/agent.ts";
import { useBackLayer } from "../core/back.ts";
import { blocksFor } from "../core/blockSearch.ts";
import { catalogueOf, isDataBlock } from "../core/blocks.ts";
import { focusAtEnd, leavesDown } from "../core/caret.ts";
import { isCategoryKind, newSpec } from "../core/chartBuilder.ts";
import { emptyState } from "../core/charts.ts";
import { copyText } from "../core/copyText.ts";
import { inRun, isText, type TextBlock } from "../core/docModel.ts";
import { fileName } from "../core/fileName.ts";
import { fold as plain } from "../core/formLogic.ts";
import {
  colsOf,
  moveTo,
  newRowId,
  segmentsOf,
  setHeight,
  setWidth,
  type Where,
} from "../core/grid.ts";
import { actsOn } from "../core/pageLinks.ts";
import { PALETTE, toneOf } from "../core/palette.ts";
import { pasteClean, titleLine } from "../core/pasteLine.ts";
import { chipTitle, pointAttrs } from "../core/pointing.ts";
import { type KeyedRun, keyRuns } from "../core/runKeys.ts";
import {
  countedAbove,
  dropped,
  duplicated,
  indented,
  moved,
  rangeIds,
  replacedBy,
  withFolded,
  withoutBlocks,
} from "../core/selection.ts";
import {
  asKind,
  indentOf,
  kindOf,
  type TextKind,
  tabIn,
  emptyText as textBlock,
  withChildren,
} from "../core/textKeys.ts";
import { phoneLayout } from "../host.ts";
import { catText } from "../i18n.ts";
import {
  addFilesToPage,
  blockId,
  choosePageFiles,
  clearBlockSel,
  createCollectionNamed,
  deleteBlocks,
  editingDoc,
  inDoc,
  isNote,
  loadDataTypes,
  loadTrashedPages,
  nameCollection,
  newChartForPage,
  newChatBlock,
  newPage,
  newSubpageBlock,
  openBlockPanel,
  openEditor,
  openPage,
  openPageWith,
  openRowsPanel,
  openScreen,
  quickButtons,
  restoreFromTrash,
  runShortcut,
  type State,
  savePageAgain,
  selectBlocks,
  selectedBlocks,
  setBlockView,
  setPageBlocks,
  setPageFocus,
  setPageIcon,
  setPageTitle,
  showChat,
  showMap,
  toast,
  usePageFocus,
  useStore,
  useVisibleCharts,
} from "../store.ts";
import { BlockIcon } from "./BlockIcon.tsx";
import { kindName } from "./BlockPanel.tsx";
import { BlockShownView, UnfedView, usePageShown } from "./BlockShown.tsx";
import { LinkBlock } from "./BoniBlocks.tsx";
import { useBeside } from "./beside.ts";
import { namesOfBlocks } from "./blockNaming.ts";
import { ACCENT } from "./Chart.tsx";
import { ChartCard, ChartCardContent } from "./ChartCard.tsx";
import { ControlView, withValue } from "./ControlView.tsx";
import { DataBlockView, useBlockResults } from "./DataBlockView.tsx";
import { DatabaseBlock } from "./DatabaseBlock.tsx";
import { useDialogFocus } from "./dialogFocus.ts";
import { historyColor, whoLabel } from "./History.tsx";
import { ImageBlock, ImageDialogs, ImageMenu } from "./Images.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { useMentionNames } from "./mentionNames.ts";
import { PageChatBlock } from "./PageChatBlock.tsx";
import { Part } from "./Part.tsx";
import { MenuRow, MenuSep, PointMenu, PopButton } from "./Popover.tsx";
import { usePageUndo } from "./pageUndo.ts";
import { TemplatePill } from "./TemplatePill.tsx";
import {
  barTop,
  blocksPasted,
  caretAboveBar,
  caretInText,
  type Drag,
  filesPasted,
  OWN_BLOCKS,
  type RunContext,
  type RunMenus,
  setOverBar,
  TextRun,
  toTitle,
} from "./TextRun.tsx";
import { ThingIcon } from "./ThingIcon.tsx";
import { LargeHeading, useLargeTitle } from "./titleInView.tsx";

type Block = Page["spec"]["blocks"][number];

export type { TextKind };

/**
 * A block of the document being edited turned into another kind, its text kept (Notion's «Turn into»), or back to
 * text when it already is that kind: the phone's bar over the keyboard (KeyboardBar.tsx), wherever the caret is.
 */
export function turnBlock(id: string, kind: TextKind) {
  const doc = editingDoc();
  const b = doc?.spec.blocks.find((x) => x.id === id);
  if (!doc || !b || !isText(b)) return;
  const to = kindOf(b) === kind ? "text" : kind;
  setPageBlocks(
    doc.spec.blocks.map((x) => (x.id === id ? asKind(b, to) : x)),
    id,
  );
}
/** An empty line of text, with an id of its own. */
const emptyText = (indent = 0): TextBlock => textBlock(blockId(), indent);

/**
 * A page of the user's, as a Notion page (docs/extensiones.md 6): always editable in place, no edit mode.
 * Its name is the big title; its blocks come from a closed catalogue and are painted by this code. Text is
 * typed straight into its block (Enter makes the next one, "/" opens the block menu, "# ", "- ", "[] "
 * turn it into a heading, a list or a to-do; Backspace at the start joins it to the one above); on hover
 * every block shows "+" (a block below) and its handle (its menu; drag to move it).
 */
/**
 * The block editor alone, on any document: a row's text as a page with the page's own editor (decided 2026-10-22/26:
 * notes are pages, one kind): its typing, "/" menu, handles, drag, undo, data blocks. What Markdown cannot say
 * travels in the note's text as a fenced block marked «boni» (packages/views/src/markdown.ts).
 */
export function DocEditor({ doc }: { doc: Page }) {
  usePageUndo();
  return (
    <div className="doc-editor">
      <Blocks page={doc} />
      <DocTail page={doc} />
    </div>
  );
}

/** A page (or a note) on its way: its shape, a title and lines (problem 483), in the page's own `.content`. */
export function PageLoading() {
  const t = useStore((s) => s.t);
  return (
    <div
      className="doc page-loading as-page"
      role="status"
      aria-busy="true"
      aria-label={t("chart.loading")}
    >
      <span className="title" />
      {[96, 100, 88, 62].map((w) => (
        <span key={w} style={{ width: `${w}%` }} />
      ))}
    </div>
  );
}

export function PageView({ after }: { after?: ReactNode }) {
  const t = useStore((s) => s.t);
  const page = useStore((s) => s.page);
  // One that could not be read keeps the name the pages' list gives it.
  const asked = useStore((s) => (s.view.kind === "page" ? s.view.id : ""));
  const name = useStore((s) => s.pages?.find((p) => p.id === asked)?.title);
  const failed = useStore((s) => s.notLoaded[`page:${asked}`]);
  usePageUndo();
  // What it starts as it opens (AU-116): once for each time he comes to it, not when it is read again or set so.
  useEffect(() => {
    const now = useStore.getState().page;
    return now ? pageOpened(now) : undefined;
  }, [page?.id]);
  if (!page && failed)
    return (
      <div className="content page-doc">
        <div className="doc">
          <LargeHeading className="doc-title">{name || t("page.untitled")}</LargeHeading>
          <LoadFailed failed={failed} again={() => openPage(asked)} />
        </div>
      </div>
    );
  if (!page)
    return (
      <div className="content page-doc">
        <PageLoading />
      </div>
    );
  if (page.unreadable)
    return (
      <div className="content page-doc">
        <div className="doc">
          <LargeHeading className="doc-title">{page.title || t("page.untitled")}</LargeHeading>
          <p className="load-failed" role="status">
            {t("page.unreadable")}
          </p>
        </div>
      </div>
    );
  return (
    <div className={`content page-doc${page.spec.full ? " full" : ""}`}>
      <div className="doc" data-boni-action="pages.read">
        <PageIcon page={page} />
        <PageTitle page={page} />
        <PageHeld page={page} />
        {page.spec.template && <TemplatePill page={page} name={page.spec.template} />}
        <Blocks page={page} />
        <DocTail page={page} />
        <NewChartPreview />
        {after}
      </div>
    </div>
  );
}

/** Emojis to choose a page's icon from (one tap, as Notion's picker; no images). */
const EMOJIS = [
  "📄",
  "📝",
  "📚",
  "📖",
  "🗂️",
  "📁",
  "📌",
  "📎",
  "✅",
  "☑️",
  "📅",
  "🗓️",
  "⏰",
  "💡",
  "⭐",
  "🔥",
  "🎯",
  "🚀",
  "💼",
  "🏫",
  "🎓",
  "🧪",
  "🔬",
  "💻",
  "🖥️",
  "📱",
  "⚙️",
  "🔧",
  "🏠",
  "🛒",
  "💰",
  "💶",
  "📈",
  "📊",
  "🍽️",
  "☕",
  "🍎",
  "🏃",
  "🧘",
  "❤️",
  "🩺",
  "✈️",
  "🚗",
  "🎵",
  "🎬",
  "📷",
  "🌱",
  "🐾",
];

/** How many emojis go in a row of the grid (styles.css `.emoji-grid`). */
const EMOJI_ROW = 8;
/**
 * A grid of emojis to choose one from: it opens with the keys in it (on the icon there is, or the first), the arrows
 * go through it, and Tab passes it as one thing (problem 466).
 */
function EmojiGrid({ now, onPick }: { now?: string; onPick: (e: string) => void }) {
  const t = useStore((s) => s.t);
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(() => Math.max(0, EMOJIS.indexOf(now ?? "")));
  const go = (i: number) => {
    if (i < 0 || i >= EMOJIS.length) return;
    setAt(i);
    (box.current?.children[i] as HTMLElement | undefined)?.focus();
  };
  // The box is placed (and visible) after it mounts.
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => go(at)));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div
      ref={box}
      className="emoji-grid"
      role="group"
      aria-label={t("page.icon")}
      onKeyDown={(e) => {
        const to: Record<string, number> = {
          ArrowRight: at + 1,
          ArrowLeft: at - 1,
          ArrowDown: at + EMOJI_ROW,
          ArrowUp: at - EMOJI_ROW,
          Home: 0,
          End: EMOJIS.length - 1,
        };
        const next = to[e.key];
        if (next === undefined || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        e.preventDefault();
        go(next);
      }}
    >
      {EMOJIS.map((e, i) => (
        <button
          key={e}
          type="button"
          className="emoji"
          tabIndex={i === at ? 0 : -1}
          aria-label={e}
          onClick={() => onPick(e)}
        >
          {e}
        </button>
      ))}
    </div>
  );
}

/** Over the name: the page's icon (a click changes it), or "Add icon" on hover, as in Notion. */
function PageIcon({ page }: { page: Page }) {
  const t = useStore((s) => s.t);
  const picker = (close: () => void) => (
    <div className="pop-section">
      <EmojiGrid
        now={page.icon}
        onPick={(e) => {
          close();
          setPageIcon(e);
        }}
      />
      {page.icon && (
        <button
          type="button"
          className="btn ghost"
          onClick={() => {
            close();
            setPageIcon("");
          }}
        >
          {t("page.iconRemove")}
        </button>
      )}
    </div>
  );
  return (
    <div className={`doc-head${page.icon ? " has-icon" : ""}`}>
      {page.icon ? (
        <PopButton
          className="doc-icon"
          title={t("page.iconChange")}
          align="start"
          width={330}
          label={<ThingIcon of={page} size={56} />}
        >
          {picker}
        </PopButton>
      ) : (
        <PopButton
          className="doc-add-icon"
          title={t("page.iconAdd")}
          align="start"
          width={330}
          label={
            <>
              <Smile size={15} strokeWidth={1.8} />
              {t("page.iconAdd")}
            </>
          }
        >
          {picker}
        </PopButton>
      )}
    </div>
  );
}

/**
 * Under the name, when the page's last change is not saved (task 209): which limit it passes (its block is marked
 * where it is), or only that the server refused it. It goes once a change is saved.
 */
function PageHeld({ page }: { page: Page }) {
  const t = useStore((s) => s.t);
  const held = useStore((s) => s.pageHeld[page.id]);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  if (!held) return null;
  const first = held[0];
  return (
    <p className="doc-unsaved" role="status">
      {first
        ? t(`page.over.${first.limit}`, {
            max: (first.limit === "size" ? first.max / 1e6 : first.max).toLocaleString(locale),
          })
        : t("page.notSaved")}
      {/* One past a limit goes once it fits; one the server refused can be asked again (problem 273). */}
      {!first && (
        <button type="button" className="link-btn" onClick={() => void savePageAgain(page.id)}>
          {t("load.again")}
        </button>
      )}
    </p>
  );
}

/** From a page's name down into it: the start of its text, its first block selected when it has none, a first line. */
export function intoPage(page: Page) {
  const first = page.spec.blocks[0];
  if (first && !isText(first)) return selectBlocks(first.id, first.id);
  const b = first ?? emptyText();
  if (!first) setPageBlocks([b]);
  setPageFocus({ block: b.id, at: "start" });
}

/**
 * A name written in place shows no frame but its caret; come to with Tab it has the frame of any field, until a key or a
 * press (problem 463).
 */
export const framedByTab = {
  onKeyUp: (e: KeyboardEvent<HTMLElement>) =>
    e.currentTarget.classList.toggle("by-tab", e.key === "Tab" || e.key === "Shift"),
  onPointerDown: (e: { currentTarget: HTMLElement }) => e.currentTarget.classList.remove("by-tab"),
};

/** The page's name, as its first line (Enter goes to the first block, and so do the arrows past its end). */
function PageTitle({ page }: { page: Page }) {
  const t = useStore((s) => s.t);
  const focus = usePageFocus(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutosize(ref, page.title);
  useLargeTitle(ref);
  useEffect(() => {
    if (focus && "title" in focus) {
      focusAtEnd(ref.current);
      setPageFocus(null);
    }
  }, [focus]);
  return (
    <textarea
      ref={ref}
      className="doc-title"
      dir="auto"
      {...framedByTab}
      data-boni-action="pages.update"
      rows={1}
      value={page.title}
      placeholder={t("page.untitled")}
      aria-label={t("page.name")}
      onChange={(e) => setPageTitle(e.target.value)}
      onPaste={(e) => pasteClean(e, titleLine)}
      onKeyDown={(e) => {
        if (leavesDown(e.nativeEvent, e.currentTarget)) {
          e.preventDefault();
          intoPage(page);
          return;
        }
        if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        const first = page.spec.blocks[0];
        if (first && isText(first)) setPageFocus({ block: first.id, at: "start" });
        else {
          const b = emptyText();
          setPageBlocks([b, ...page.spec.blocks]);
          setPageFocus({ block: b.id, at: "start" });
        }
      }}
    />
  );
}

/** Below the last block: a click writes at the end (a new line unless the last one is empty). */
export function DocTail({ page }: { page: Page }) {
  const t = useStore((s) => s.t);
  const blocks = page.spec.blocks;
  const last = blocks[blocks.length - 1];
  const write = () => {
    if (last && isText(last) && !last.text) setPageFocus({ block: last.id, at: "end" });
    else {
      const b = emptyText();
      setPageBlocks([...blocks, b]);
      setPageFocus({ block: b.id, at: "start" });
    }
  };
  return (
    <button type="button" className="doc-tail" onClick={write} aria-label={t("block.writeHere")} />
  );
}

/** Blocks one after another: consecutive saved charts share a grid, consecutive buttons a row, texts a document. */
function groupsOf(list: readonly Block[]): Block[][] {
  const groups: Block[][] = [];
  for (const b of list) {
    const last = groups[groups.length - 1];
    const head = last?.[0];
    const joins =
      ((b.type === "chart" || b.type === "action") && head?.type === b.type) ||
      (inRun(b) && !!head && inRun(head));
    if (last && joins) last.push(b);
    else groups.push([b]);
  }
  return groups;
}

/** What the page shows of its blocks: those under a closed toggle are folded away; numbered lists count. */
function layoutOf(blocks: Block[]) {
  const hidden = new Set<string>();
  const numbers = new Map<string, number>();
  const counters: number[] = [];
  let fold: number | null = null;
  for (const b of blocks) {
    const ind = indentOf(b);
    if (fold !== null) {
      if (ind > fold) {
        hidden.add(b.id);
        continue;
      }
      fold = null;
    }
    if (b.type === "toggle" && !b.open) fold = ind;
    if (b.type === "numbered") {
      counters.length = ind + 1;
      counters[ind] = (counters[ind] ?? 0) + 1;
      numbers.set(b.id, counters[ind]);
    } else counters.length = Math.min(counters.length, ind);
  }
  return { hidden, numbers };
}

/**
 * The blocks: on their own, the whole width, as a Notion page's text (consecutive charts share a grid, buttons a
 * row), or in rows of columns on the page's grid of 12 (packages/views `Place`), one under another in each column.
 */
export function Blocks({ page }: { page: Page }) {
  const t = useStore((s) => s.t);
  const specs = useVisibleCharts();
  // While a chart is being edited its height follows the draft.
  const panel = useStore((s) => s.panel);
  const [drag, setDrag] = useState<Drag>(null);
  const blocks = page.spec.blocks;
  const { hidden, numbers } = useMemo(() => layoutOf(blocks), [blocks]);
  const visible = blocks.filter((b) => !hidden.has(b.id));
  // One that takes its data from an automation computes none of its collection (AU-135).
  const dataBlocks = useMemo(() => blocks.filter(isDataBlock).filter((b) => !feedOf(b)), [blocks]);
  const controls = useMemo(() => controlsOf(blocks), [blocks]);
  const { results, failureOf, pending } = useBlockResults(dataBlocks, controls);
  // What the automations showed in its blocks (AU-134), over their own data.
  const given = usePageShown(page.id, blocks);
  const mentionNames = useMentionNames(blocks);
  const types = useStore((s) => s.dataTypes);
  const names = useMemo(
    () => (given.of.size || blocks.some(feedOf) ? namesOfBlocks(t, types, blocks) : {}),
    [given.of, t, types, blocks],
  );
  const isFed = (b: Block) => !isNote(page.id) && feedOf(b) !== undefined;
  const givenView = (b: Block) => {
    const shown = given.of.get(b.id);
    return shown ? (
      <BlockShownView
        block={b}
        shown={shown}
        title={names[b.id] ?? ""}
        results={given}
        blocks={blocks}
      />
    ) : isFed(b) ? (
      <UnfedView block={b.id} title={names[b.id] ?? ""} results={given} />
    ) : null;
  };

  // With the panel of what starts an automation open, the blocks it shows something in or changes are outlined (AU-132, «Actúa sobre»).
  const acted = useStore((s) => {
    const open = s.panel?.kind === "block" ? s.panel.id : null;
    const b = open ? blocks.find((x) => x.id === open) : undefined;
    const flow =
      s.panel?.kind === "opening"
        ? page.spec.onOpen?.flow
        : b?.type === "action" && b.does === "flow"
          ? b.flow
          : b?.type === "control"
            ? b.onChange?.flow
            : undefined;
    return flow ? actsOn(s.pageLinks, flow, page.id).join(" ") : "";
  });
  const actedOn = useMemo(() => new Set(acted ? acted.split(" ") : []), [acted]);
  // Whole blocks selected (Notion's, decided 2026-10-30): drawn here, made by a drag across blocks, Shift+click, Esc,
  // Shift+arrows at a block's edge or Ctrl+A twice; the keys then act on them (core/selection.ts).
  const beside = useBeside();
  const sel = useStore((s) => selectedBlocks(beside, s));
  const selected = useMemo(
    () => new Set(sel ? rangeIds(blocks, sel.anchor, sel.focus) : []),
    [sel, blocks],
  );
  const box = useRef<HTMLDivElement>(null);
  // The blocks a second Esc let go of: Tab goes on from there, out of the text, until the focus is elsewhere.
  const letGo = useRef<string[]>([]);
  useEffect(() => () => clearBlockSel(), [page.id]);
  useEffect(() => {
    if (!sel) return;
    letGo.current = [];
    box.current?.focus({ preventScroll: true });
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) clearBlockSel();
    };
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, [sel]);
  // A menu's action done: the keys go on in the page (Ctrl+Z, the arrows), not on nothing.
  const focus = usePageFocus(beside);
  useEffect(() => {
    if (!focus || !("blocks" in focus)) return;
    box.current?.focus({ preventScroll: true });
    setPageFocus(null);
  }, [focus]);
  const order = visible.map((b) => b.id);
  const step = (from: string, dir: -1 | 1) =>
    order[Math.max(0, Math.min(order.length - 1, order.indexOf(from) + dir))] ?? from;
  const removeSelected = (chosen: string[]) => {
    const first = blocks.findIndex((b) => chosen.includes(b.id));
    const out = withoutBlocks(blocks, chosen, blockId);
    clearBlockSel();
    setPageBlocks(out);
    const before = out.slice(0, Math.max(1, first)).findLast((b) => !hidden.has(b.id));
    if (before && isText(before)) setPageFocus({ block: before.id, at: "end" });
  };
  const onSelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const s = selectedBlocks(beside);
    if (!s && e.key === "Tab" && e.target === box.current && !(e.ctrlKey || e.metaKey || e.altKey))
      leaveText(box.current, letGo.current, e.shiftKey);
    if (!s || e.target !== box.current || e.nativeEvent.isComposing) return;
    const chosen = rangeIds(blocks, s.anchor, s.focus);
    if (!chosen.length) return clearBlockSel();
    // What is done to a closed toggle is done to all it folds; the arrows go by what is on the screen.
    const whole = withFolded(blocks, chosen);
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const first = chosen[0] as string;
    const last = chosen[chosen.length - 1] as string;
    if (k === "Escape") {
      clearBlockSel();
      letGo.current = chosen;
    } else if (k === "Backspace" || k === "Delete") {
      // Held down from the text beside it, it stops at a block that is not text (TextRun.tsx `choose`).
      if (!e.repeat) removeSelected(whole);
    } else if (mod && (k === "c" || k === "x")) {
      copyBlocks(blocksToMarkdown(blocks.filter((b) => whole.includes(b.id))));
      if (k === "x") removeSelected(whole);
    } else if (mod && k === "d") {
      const d = duplicated(blocks, whole, blockId);
      setPageBlocks(d.blocks);
      if (d.ids.length) selectBlocks(d.ids[0] as string, d.ids[whole.indexOf(last)] as string);
    } else if (mod && k === "a") {
      if (order.length) selectBlocks(order[0] as string, order[order.length - 1] as string);
    } else if (k === "Tab") setPageBlocks(indented(blocks, whole, e.shiftKey ? -1 : 1));
    else if (mod && e.shiftKey && (k === "ArrowUp" || k === "ArrowDown")) {
      const m = moved(blocks, whole, k === "ArrowUp" ? -1 : 1, hidden);
      if (m) setPageBlocks(m);
    } else if (k === "ArrowUp" || k === "ArrowDown") {
      const dir = k === "ArrowUp" ? -1 : 1;
      if (e.shiftKey) selectBlocks(s.anchor, step(s.focus, dir));
      else if (dir < 0 && first === order[0] && toTitle(e.currentTarget)) clearBlockSel();
      else {
        const to = step(dir < 0 ? first : last, dir);
        selectBlocks(to, to);
      }
    } else if (k === "Enter") {
      const edit = blocks.find(
        (b) => chosen.includes(b.id) && (isText(b) || modifiable(b, page.id)),
      );
      clearBlockSel();
      if (edit && isText(edit)) setPageFocus({ block: edit.id, at: "end" });
      else if (edit) openBlockPanel(edit.id);
    } else if (k.length === 1 && !mod && !e.altKey) {
      // Typing over selected blocks puts what is typed in their place; over one alone that is not text (the arrows
      // reach it), in a line after it (problem 69), and so after a closed toggle: what it folds is not seen going.
      const at = blocks.findIndex((b) => b.id === first);
      const alone = blocks[at];
      if (whole.length > chosen.length || (chosen.length === 1 && alone && !isText(alone))) {
        const line = { ...emptyText(), text: e.key };
        const end = blocks.findIndex((b) => b.id === whole[whole.length - 1]) + 1;
        clearBlockSel();
        setPageBlocks([...blocks.slice(0, end), line, ...blocks.slice(end)]);
        setPageFocus({ block: line.id, at: "end" });
        e.preventDefault();
        return;
      }
      const out = replacedBy(blocks, whole, [{ ...emptyText(), text: e.key }], blockId);
      clearBlockSel();
      setPageBlocks(out);
      const made = out[at];
      if (made) setPageFocus({ block: made.id, at: "end" });
    } else return;
    e.preventDefault();
  };
  const onBoxMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    const id = el.closest<HTMLElement>(".blk[data-block]")?.dataset.block;
    if (!id || el.closest(".blk-gutter, .blk-resize")) return;
    const s = selectedBlocks(beside);
    // In the text, a press and a drag select text, from one block to another (task 2g): the text's own.
    if (el.closest(".doc-run")) {
      if (s) clearBlockSel();
      return;
    }
    const editingIn = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(
      ".blk[data-block]",
    )?.dataset.block;
    if (e.shiftKey && (s?.anchor ?? editingIn)) {
      e.preventDefault();
      e.stopPropagation();
      (document.activeElement as HTMLElement | null)?.blur();
      selectBlocks((s?.anchor ?? editingIn) as string, id);
      return;
    }
    if (s) clearBlockSel();
    // Leaving the block while the button is down: whole blocks from it to the one under the pointer.
    const move = (ev: MouseEvent) => {
      const over = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>(".blk[data-block]")?.dataset.block;
      const now = selectedBlocks(beside);
      if (!over || !box.current?.querySelector(`[data-block="${over}"]`)) return;
      if (!now && over === id) return;
      if (!now) (document.activeElement as HTMLElement | null)?.blur();
      window.getSelection()?.removeAllRanges();
      if (now?.focus !== over) selectBlocks(id, over);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };
  // Taken before the text's editor sees it: with words still selected in the text, the browser sends it there (t02-01).
  // What the keys go to says whose it is.
  const onBoxPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    const s = selectedBlocks(beside);
    if (!s || !box.current || document.activeElement !== box.current) return;
    e.stopPropagation();
    const chosen = rangeIds(blocks, s.anchor, s.focus);
    const files = filesPasted(e.clipboardData);
    e.preventDefault();
    if (files.length) {
      void addFilesToPage(files, chosen[chosen.length - 1] ?? null);
      return;
    }
    const first = blocks.findIndex((b) => b.id === chosen[0]);
    const incoming = blocksPasted(e.clipboardData, first < 0 ? 0 : countedAbove(blocks, first));
    if (!incoming.length) return;
    clearBlockSel();
    setPageBlocks(replacedBy(blocks, withFolded(blocks, chosen), incoming, blockId));
  };
  const onBoxDrop = (e: React.DragEvent<HTMLDivElement>) => {
    // Files from outside (a picture from the desktop), never a block being moved.
    if (drag || !e.dataTransfer.files.length) return;
    e.preventDefault();
    const over = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest<HTMLElement>(".blk[data-block]")?.dataset.block;
    void addFilesToPage([...e.dataTransfer.files], over ?? blocks[blocks.length - 1]?.id ?? null);
  };
  const byId = useMemo(() => new Map(blocks.map((b) => [b.id, b])), [blocks]);
  // Where a block dragged in the page's flow would land, and the line that shows it (problem 159).
  const landing = useMemo(() => {
    if (!drag?.over || byId.get(drag.over)?.at) return null;
    if (drag.where !== "above" && drag.where !== "below") return null;
    return dropped(blocks, drag.id, drag.over, drag.where, hidden);
  }, [drag, blocks, byId, hidden]);
  const shown = useMemo(
    () => (drag && landing ? { id: drag.id, ...landing.line } : drag),
    [drag, landing],
  );
  const drop = () => {
    const from = blocks.findIndex((b) => b.id === drag?.id);
    if (!drag?.over || drag.over === drag.id || from < 0) return setDrag(null);
    // On the grid (beside a block, or into a row's column): only the block itself moves.
    if (drag.where === "left" || drag.where === "right" || byId.get(drag.over)?.at)
      setPageBlocks(moveTo(blocks, drag.id, drag.over, drag.where));
    // In the page's flow the block goes with the ones nested under it, as deep as where the line shows.
    else if (landing) setPageBlocks(landing.blocks);
    setDrag(null);
  };
  const row = (b: Block) => (
    <BlockRow
      key={b.id}
      block={b}
      page={page}
      selected={selected.has(b.id)}
      drag={shown}
      onDragStart={() => setDrag({ id: b.id, over: null, where: "below" })}
      onDragOver={(where) =>
        drag &&
        (drag.over !== b.id || drag.where !== where) &&
        setDrag({ ...drag, over: b.id, where })
      }
      onDrop={drop}
      onDragEnd={() => setDrag(null)}
      busy={
        isFed(b)
          ? given.feeding && given.of.has(b.id)
          : pending && isDataBlock(b) && !given.of.has(b.id) && results[b.id] !== undefined
      }
      given={given.of.has(b.id) || isFed(b)}
      acted={actedOn.has(b.id)}
    >
      {given.of.has(b.id) || isFed(b) ? (
        givenView(b)
      ) : isDataBlock(b) ? (
        <DataBlockView
          block={b}
          result={results[b.id]}
          failure={failureOf(b.id)}
          controls={controls}
        />
      ) : b.type === "control" ? (
        <ControlView
          block={b}
          page={page.id}
          onValue={(value) => {
            setPageBlocks(page.spec.blocks.map((x) => (x.id === b.id ? withValue(b, value) : x)));
            controlChanged(page, b, value);
          }}
        />
      ) : b.type === "link" ? (
        <LinkBlock block={b} controls={controls} />
      ) : b.type === "chat" ? (
        <PageChatBlock id={b.id} flow={b.flow} />
      ) : b.type === "chart" ? (
        specs.some((s) => s.id === b.chart) ? (
          <ChartCard chartId={b.chart} />
        ) : (
          <ChartGone />
        )
      ) : b.type === "action" ? (
        <ActionButton block={b} page={page.id} controls={controls} />
      ) : b.type === "database" ? (
        <DatabaseBlock
          key={b.source}
          source={b.source}
          name={b.name}
          view={b.view}
          controls={controls}
          table={`${page.id}/${b.id}`}
          onView={(view) => setBlockView(b.id, view)}
        />
      ) : null}
    </BlockRow>
  );
  // The page's text, a run of blocks one after another as one document (TextRun.tsx), and the menus its blocks open.
  const parts = useMemo(() => (isNote(page.id) ? partsOf(blocks) : null), [blocks, page.id]);
  const menus: RunMenus = {
    add: (b, close) => (
      <AddMenu
        note={isNote(page.id)}
        onPick={(choice) => {
          close();
          addAfter(choice, b, blocks);
        }}
      />
    ),
    block: (b, close) => <BlockMenu block={b} page={page} close={close} />,
    icon: (b, close) => (
      <EmojiGrid
        now={b.type === "callout" ? b.icon : undefined}
        onPick={(icon) => {
          close();
          setPageBlocks(blocks.map((x) => (x.id === b.id ? ({ ...b, icon } as Block) : x)));
          // Its button is drawn anew with the icon: the focus is on it again.
          requestAnimationFrame(() =>
            box.current
              ?.querySelector<HTMLElement>(`.blk[data-block="${b.id}"] .blk-callout-icon`)
              ?.focus({ preventScroll: true }),
          );
        }}
      />
    ),
    slash: (b, query, onClose, keys) => (
      <SlashMenu
        query={query}
        note={isNote(page.id)}
        onClose={onClose}
        onPick={(choice) => pick(choice, b, blocks, blocks.indexOf(b))}
        keys={keys}
      />
    ),
    given: (b) => <Part on={b}>{givenView(b)}</Part>,
    inText: (b) => (
      <Part on={b}>
        {b.type === "file" || b.type === "files" ? (
          <ImageBlock block={b} />
        ) : b.type === "page" ? (
          <PageLink id={b.page} />
        ) : null}
      </Part>
    ),
    name: (b) =>
      isText(b) ? t(`block.kind.${kindOf(b)}`) : kindName(t, catalogueKind(b.type), b.type),
  };
  const ctx: RunContext = {
    page,
    beside,
    byId,
    order,
    numbers,
    selected,
    parts,
    given: given.of,
    acted: actedOn,
    names: mentionNames,
    drag: shown,
    onDragStart: (id) => setDrag({ id, over: null, where: "below" }),
    onDragOver: (id, where) => {
      if (drag && (drag.over !== id || drag.where !== where)) setDrag({ ...drag, over: id, where });
    },
    onDrop: drop,
    onDragEnd: () => setDrag(null),
    menus,
  };
  const chart = (b: Block) => {
    const spec = b.type === "chart" ? specs.find((s) => s.id === b.chart) : null;
    const wide = spec && isCategoryKind(spec.kind) && spec.kind !== "donut";
    const draft = panel?.kind === "edit" && panel.spec.id === spec?.id ? panel.spec : spec;
    const tall = draft?.style.height ?? "m";
    return (
      <div key={b.id} className={`doc-chart h-${tall}${wide && !b.at ? " wide" : ""}`}>
        {row(b)}
      </div>
    );
  };
  // The page from top to bottom: the blocks in its flow, together, and its rows of columns.
  const pieces: (Block[] | Extract<ReturnType<typeof segmentsOf>[number], { kind: "row" }>)[] = [];
  for (const seg of segmentsOf(visible)) {
    const last = pieces[pieces.length - 1];
    if (seg.kind !== "flow") pieces.push(seg);
    else if (Array.isArray(last)) last.push(seg.block);
    else pieces.push([seg.block]);
  }
  // Each run of text keeps its editor (its caret, its focus) while its blocks come and go (core/runKeys.ts).
  const drawnRuns = useRef<readonly KeyedRun[]>([]);
  const runs = keyRuns(
    drawnRuns.current,
    pieces
      .flatMap((p) => (Array.isArray(p) ? [p] : p.cols.map((c) => c.blocks)))
      .flatMap(groupsOf)
      .filter((g) => inRun(g[0] as Block))
      .map((g) => g.map((b) => b.id)),
    caretInText()?.id,
    new Set(visible.map((b) => b.id)),
  );
  useLayoutEffect(() => {
    drawnRuns.current = runs;
  });
  const runKey = new Map(runs.map((r) => [r.ids[0], r.key]));
  const flow = (list: Block[]) =>
    groupsOf(list).map((g) => {
      const first = g[0] as Block;
      if (inRun(first))
        return (
          <Part key={runKey.get(first.id) ?? first.id} on={blocks}>
            <TextRun ids={g.map((b) => b.id)} ctx={ctx} />
          </Part>
        );
      if (first.type === "chart")
        return (
          <div key={first.id} className="doc-charts">
            {g.map(chart)}
          </div>
        );
      if (first.type === "action")
        return (
          <div key={first.id} className="doc-actions">
            {g.map(row)}
          </div>
        );
      return row(first);
    });
  const out = pieces.flatMap((seg): ReactNode[] => {
    if (Array.isArray(seg)) return flow(seg);
    return [
      <div key={`row-${seg.row}`} className="grid-row" data-row={seg.row}>
        {seg.cols.map((c) => (
          <div key={c.col} className="grid-col" style={{ ["--span" as string]: c.w }}>
            {flow(c.blocks)}
          </div>
        ))}
      </div>,
    ];
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the page's blocks take the keys of a block selection
    <div
      ref={box}
      className={`doc-blocks${sel ? " selecting" : ""}`}
      tabIndex={-1}
      onKeyDown={onSelKey}
      onBlur={(e) => {
        if (e.target === box.current) letGo.current = [];
      }}
      onMouseDown={onBoxMouseDown}
      onPasteCapture={onBoxPaste}
      onDragOver={(e) => {
        if (!drag && e.dataTransfer.types.includes("Files")) e.preventDefault();
      }}
      onDrop={onBoxDrop}
    >
      {out}
      <FileChoice />
      <ImageDialogs />
    </div>
  );
}

/**
 * Tab once Esc let go of these blocks: the focus stands at the edge of the text they are in (past its end, or before
 * its start going back) and the browser's own Tab goes on from there, so nothing that can take it is skipped.
 */
function leaveText(box: HTMLElement, ids: string[], back: boolean) {
  const on = ids
    .map((id) => box.querySelector<HTMLElement>(`.blk[data-block="${id}"]`))
    .filter((el) => el !== null);
  const el = back ? on[0] : on[on.length - 1];
  if (!el) return;
  const edge = document.createElement("span");
  edge.tabIndex = -1;
  edge.style.position = "absolute";
  edge.addEventListener("blur", () => edge.remove(), { once: true });
  const run = el.closest(".doc-run");
  // A block that is not text has controls of its own: going on, they come first.
  if (run && !back) run.after(edge);
  else (run ?? el).before(edge);
  edge.focus({ preventScroll: true });
}

/** The page's selected blocks as Markdown, copied from code as Ctrl+C would. */
const copyBlocks = (md: string) => void copyText(markdownSaid(md), { type: OWN_BLOCKS, data: md });

/**
 * Where files pasted, dropped or chosen go, asked once when the account has several collections of files. The phone asks
 * it in a sheet of its own (MobileApp.tsx).
 */
function FileChoice() {
  const beside = useBeside();
  const choice = useStore((s) => (s.inSide === beside ? s.fileChoice : null));
  if (!choice || document.querySelector(".m-app")) return null;
  return (
    <Part look="over" on={choice} close={() => choice.answer(null)}>
      <FileChoiceBox choice={choice} />
    </Part>
  );
}

function FileChoiceBox({ choice }: { choice: NonNullable<State["fileChoice"]> }) {
  const t = useStore((s) => s.t);
  const focus = useDialogFocus<HTMLDivElement>();
  useBackLayer();
  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      choice.answer(null);
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [choice]);
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) choice.answer(null);
      }}
    >
      <div
        className="find-box unlock-box file-choice"
        role="dialog"
        aria-modal="true"
        aria-label={t("file.choose")}
      >
        <div className="find-head">
          <h2>{t("file.choose")}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => choice.answer(null)}
            title={t("protect.cancel")}
            aria-label={t("protect.cancel")}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <p className="find-help">{t("file.chooseHelp")}</p>
        <div className="file-choice-list" ref={focus}>
          {choice.options.map((o, i) => (
            <button
              key={o.type}
              type="button"
              className="btn"
              data-first={i === 0 || undefined}
              onClick={() => choice.answer(o.type)}
            >
              {o.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A link to a subpage: its icon and name; a click opens it. One in the trash says so and comes back from here. */
function PageLink({ id }: { id: string }) {
  const t = useStore((s) => s.t);
  const target = useStore((s) => s.pages?.find((p) => p.id === id));
  const trashed = useStore((s) => s.trashedPages?.find((p) => p.id === id));
  const missing = useStore((s) => s.pages !== null) && !target;
  useEffect(() => {
    if (missing) void loadTrashedPages();
  }, [missing]);
  if (!target && trashed)
    return (
      <div className="doc-gone in-trash">
        <span>
          {t("page.gone")}: {trashed.title || t("page.untitled")}
        </span>
        <button
          type="button"
          className="btn"
          onClick={() => void restoreFromTrash({ kind: "page", id })}
        >
          {t("page.restore")}
        </button>
      </div>
    );
  if (!target) return <p className="doc-gone">{t("block.pageGone")}</p>;
  return (
    <button type="button" className="doc-page-link" onClick={() => void openPage(id)}>
      <span className="doc-page-icon">
        <ThingIcon of={target} size={18} />
      </span>
      <span className={`doc-page-name${target.title ? "" : " untitled"}`}>
        {target.title || t("page.untitled")}
      </span>
    </button>
  );
}

function ChartGone() {
  const t = useStore((s) => s.t);
  return <p className="doc-gone">{t("block.chartGone")}</p>;
}

/** Clicks on these are the block's own (using it: a button, a bar, a field), not a request for its menu. */
const OWN = "button, a, input, select, textarea, label, [role='button'], .chart-card svg";
/**
 * A click uses a block (design audit, decided 2026-10-25): a number or a chart of a collection lists the rows it counts;
 * text is clicked to write in it. Every block's menu comes from its handle and the right click, the same in all.
 */
const CLICK_ROWS = new Set(["number", "bars", "graph"]);
const ALLOWED_WIDTHS = [2, 3, 4, 6, 8, 9, 12];

/**
 * A block with its hover controls: "+" adds a block after it (the catalogue, no "/" to type), the handle opens its
 * menu and drags it (above, below or beside another block). Numbers and charts also open their menu with a click,
 * and change size by dragging their corner.
 */
function BlockRow({
  block,
  page,
  selected,
  drag,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  busy = false,
  given = false,
  acted = false,
  children,
}: {
  block: Block;
  page: Page;
  selected: boolean;
  /** Its numbers are being asked again (a value of the page changed; I-15): dimmed in place. */
  busy?: boolean;
  /** An automation's result is painted over it: a click lists no rows (AU-134). */
  given?: boolean;
  /** The automation of the button whose panel is open shows something in it (AU-132). */
  acted?: boolean;
  drag: Drag;
  onDragStart: () => void;
  onDragOver: (where: Where) => void;
  onDrop: () => void;
  onDragEnd: () => void;
  children: ReactNode;
}) {
  const t = useStore((s) => s.t);
  const [menu, setMenu] = useState(false);
  const [adding, setAdding] = useState(false);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const self = useRef<HTMLDivElement>(null);
  const blocks = page.spec.blocks;
  // With History open, the block in the colour of who wrote it last (decided 2026-10-30).
  const mark = useStore((s) => s.historyMarks?.blocks[block.id]);
  const focus = useStore((s) => s.historyMarks?.focus ?? null);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const lit = mark && (!focus || focus === mark.by) ? mark : null;
  // Past a limit of PAGE_LIMITS, so the page is not saved (task 209): marked, with how long it is.
  const over = useStore((s) => s.pageHeld[page.id]?.find((o) => o.block === block.id));
  const kind = isText(block) ? kindOf(block) : block.type;
  const name = isText(block)
    ? t(`block.kind.${kind}`)
    : kindName(t, catalogueKind(block.type), block.type);
  const target = drag && drag.over === block.id && drag.id !== block.id ? drag.where : null;
  const clickRows = CLICK_ROWS.has(block.type) && !given && !notChosen(block);
  // A block of a page can be pointed at for Boni (F9, `Ctrl+Shift+E`), by reference: its chip says its kind and
  // its name (a note's paragraphs are pointed at in its text, TextRun.tsx). A line says nothing.
  const onPage = useStore((s) => s.page?.id === page.id);
  const named = useStore((s) =>
    block.type === "chart"
      ? (s.chartSpecs.find((c) => c.id === block.chart)?.title ?? "")
      : block.type === "database"
        ? (s.dataTypes?.find((d) => d.id === block.source)?.name ?? "")
        : block.type === "page"
          ? (s.pages?.find((p) => p.id === block.page)?.title ?? "")
          : "",
  );
  const pointable =
    onPage && block.type !== "divider"
      ? pointAttrs(
          { kind: "block", page: page.id, block: block.id },
          chipTitle(
            name,
            isDataBlock(block)
              ? (block.title ?? "")
              : isText(block)
                ? block.text
                : block.type === "action"
                  ? block.label
                  : block.type === "link"
                    ? (block.title ?? "")
                    : block.type === "file"
                      ? fileName(block.name)
                      : block.type === "files"
                        ? block.files.map((f) => fileName(f.name)).join(", ")
                        : named,
          ),
        )
      : {};
  const openAt = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPoint({ x: e.clientX, y: e.clientY });
  };
  // Dragging the corner: the width snaps to the allowed columns of the row, a chart's height to low, medium, high.
  const resize = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const grid = self.current?.closest(".grid-row, .doc-blocks")?.getBoundingClientRect();
    const r = self.current?.getBoundingClientRect();
    if (!grid || !r) return;
    // The click that ends it is the handle's too, never the block's, which would list what it counts.
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const col = grid.width / 12;
    let last = editingDoc()?.spec.blocks ?? blocks;
    const onMove = (ev: PointerEvent) => {
      const want = (ev.clientX - r.left + 8) / col;
      const w = ALLOWED_WIDTHS.reduce(
        (a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a),
        12,
      );
      let next = last;
      const cur = next.find((b) => b.id === block.id);
      if ((cur?.at?.w ?? 12) !== w) next = setWidth(next, block.id, w);
      if (block.type === "graph") {
        const hpx = ev.clientY - r.top;
        const h = hpx < 290 ? "s" : hpx < 390 ? "m" : "l";
        if ((next.find((b) => b.id === block.id)?.at?.h ?? "m") !== h)
          next = setHeight(next, block.id, h);
      }
      if (next !== last) {
        last = next;
        setPageBlocks(next);
      }
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };
  return (
    <div
      ref={self}
      className={`blk blk-${kind}${selected ? " selected" : ""}${menu || adding || point ? " menu-open" : ""}${
        drag?.id === block.id ? " dragging" : ""
      }${target ? ` drop-${target}` : ""}${isDataBlock(block) && block.bg ? " blk-bg" : ""}${
        clickRows ? " blk-clickable" : ""
      }${acted ? " acted-on" : ""}${lit ? " by-who" : ""}${over ? " over-limit" : ""}`}
      data-block={block.id}
      aria-busy={busy || undefined}
      {...pointable}
      style={
        {
          ...(indentOf(block) ? { marginLeft: indentOf(block) * 26 } : {}),
          ...(lit ? { "--who": historyColor(lit.by) } : {}),
        } as React.CSSProperties
      }
      onClick={(e) => {
        if (!clickRows) return;
        const el = e.target as HTMLElement;
        if (el.closest(".blk-gutter") || el.closest(".blk-resize") || el.closest(OWN)) return;
        openRowsPanel(block.id);
      }}
      onContextMenu={(e) => {
        // What is inside it and has a menu of its own there (a table's row, a column) has shown it.
        if (isText(block) || e.defaultPrevented) return;
        openAt(e);
      }}
      onDragOver={(e) => {
        if (!drag) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width;
        // The sides make a column beside it; above or below it, the same column. Buttons sit in a row.
        if (block.type === "action" && !block.at) onDragOver(fx > 0.5 ? "below" : "above");
        else if (fx < 0.15) onDragOver("left");
        else if (fx > 0.85) onDragOver("right");
        else onDragOver(e.clientY > r.top + r.height / 2 ? "below" : "above");
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      {lit && <span className="blk-who">{whoLabel(t, lit, locale)}</span>}
      {over && (
        <span className="blk-over">
          {t("page.over.count", {
            n: over.length.toLocaleString(locale),
            max: over.max.toLocaleString(locale),
          })}
        </span>
      )}
      <div className="blk-gutter">
        <PopButton
          className="blk-btn"
          title={t("block.add")}
          align="start"
          width={300}
          onOpenChange={setAdding}
          label={<Plus size={16} strokeWidth={1.8} />}
        >
          {(close) => (
            <AddMenu
              note={isNote(page.id)}
              onPick={(choice) => {
                close();
                addAfter(choice, block, blocks);
              }}
            />
          )}
        </PopButton>
        <span
          className="blk-handle"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", block.id);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
        >
          <PopButton
            className="blk-btn"
            title={`${t("block.menu")}: ${name}`}
            align="start"
            width={230}
            sheet="fit"
            onOpenChange={setMenu}
            label={<GripVertical size={16} strokeWidth={1.8} />}
          >
            {(close) => <BlockMenu block={block} page={page} close={close} />}
          </PopButton>
        </span>
      </div>
      <Part on={block}>{children}</Part>
      {(isDataBlock(block) || block.type === "chart") && (
        <span
          className={`blk-resize${block.type === "graph" ? " corner" : ""}`}
          title={t("block.resize")}
          onPointerDown={resize}
        />
      )}
      {point && (
        <PointMenu
          x={point.x}
          y={point.y}
          label={`${t("block.menu")}: ${name}`}
          focusBack
          onClose={() => setPoint(null)}
        >
          {(close) => <BlockMenu block={block} page={page} close={close} />}
        </PointMenu>
      )}
    </div>
  );
}

const TURN_INTO: TextKind[] = [
  "text",
  "h1",
  "h2",
  "h3",
  "bullet",
  "numbered",
  "todo",
  "toggle",
  "quote",
  "callout",
  "code",
];

/**
 * Whether a block has a panel of its own («Modificar…»): what the catalogue draws, a page's chat (what it says and does,
 * or its automation, AU-137), and what has a width on the grid.
 */
const modifiable = (b: Block, page: string): boolean =>
  !isText(b) &&
  (catalogueKind(b.type) !== undefined ||
    b.type === "chat" ||
    b.at !== undefined ||
    // A page's table: its name, and where its data comes from.
    (b.type === "database" && !isNote(page)));

/** The handle's menu: turn into (text blocks), the button's text, duplicate, move, delete. */
/** The collection a block shows (a number, a chart, a table): «Ver en el mapa» puts it in the centre. */
const blockCollection = (block: Block): string | null => {
  const b = block as { collection?: unknown; source?: unknown };
  const id =
    typeof b.collection === "string"
      ? b.collection
      : typeof b.source === "string"
        ? b.source
        : null;
  // Boni's own records (Uso de la IA's blocks) are on no map: they are not the user's data.
  return id && id !== NOT_CHOSEN && !id.startsWith("t_sys_") ? id : null;
};

/**
 * What «Ver en el mapa» puts in the centre (docs/sistema.md §4.6 point 7): a block that paints a collection, or a value
 * one of them reads, as the map draws it (apps/server flowMap.ts); any other block that names a collection, that
 * collection.
 */
const mapCentre = (block: Block, blocks: readonly Block[], page: string): string | null => {
  const col = blockCollection(block);
  const painted = block.type === "number" || block.type === "bars" || block.type === "graph";
  // What starts an automation, or takes its data from one, is on the map with it (docs/automatizaciones.md §5.11).
  if (pageUsesOf({ blocks: [block] }).length) return `block:${page}:${block.id}`;
  const read =
    block.type === "control" && blocks.some((b) => controlsOfBlock(b, blocks).includes(block.id));
  if (col && (painted || block.type === "database")) return `block:${page}:${block.id}`;
  if (read) return `block:${page}:${block.id}`;
  return col ? `col:${col}` : null;
};

/**
 * Where the keys go after a block's menu changed the page into `next`: into the text of `id` (its end), or the block
 * selected when it has none, as after Ctrl+D; none (or folded away), the page itself. On the phone nothing opens its
 * keyboard unasked.
 */
function keysTo(next: Block[], id: string | undefined, at: "start" | "end" = "end") {
  const b = next.find((x) => x.id === id);
  if (!b || phoneLayout() || layoutOf(next).hidden.has(b.id)) setPageFocus({ blocks: true });
  else if (isText(b)) setPageFocus({ block: b.id, at });
  else selectBlocks(b.id, b.id);
}

const menuIcon = { size: 15, strokeWidth: 1.8 } as const;

function BlockMenu({ block, page, close }: { block: Block; page: Page; close: () => void }) {
  const t = useStore((s) => s.t);
  const spec = useStore((s) =>
    block.type === "chart" ? s.chartSpecs.find((c) => c.id === block.chart) : null,
  );
  const phone = phoneLayout();
  const blocks = page.spec.blocks;
  const i = blocks.findIndex((b) => b.id === block.id);
  // The block with the ones nested under it, in its column when it is on the grid.
  const group = withChildren(blocks, i);
  const ids = group.map((b) => b.id);
  const put = (next: Block[]) => {
    close();
    setPageBlocks(next);
  };
  const move = (by: -1 | 1) => {
    let next = moved(blocks, ids, by, layoutOf(blocks).hidden);
    // On the grid, or beside a block of it: only its place in the page's list.
    if (!next) {
      next = blocks.filter((b) => !ids.includes(b.id));
      next.splice(i + by, 0, ...group);
    }
    put(next);
    keysTo(next, block.id);
  };
  const remove = () => {
    const next = blocks.filter((b) => !ids.includes(b.id));
    close();
    deleteBlocks(ids, t("block.deleted"));
    // The text before it, or after it; a block that is not text is not selected: a key typed would take its place.
    const before = blocks[i - 1];
    const after = blocks[i + group.length];
    if (before && isText(before)) keysTo(next, before.id);
    else if (after && isText(after)) keysTo(next, after.id, "start");
    else keysTo(next, undefined);
  };
  const turnInto = isText(block) && (
    <>
      <div className="menu-head">{t("block.turnInto")}</div>
      {TURN_INTO.map((k) => (
        <MenuRow
          key={k}
          icon={<BlockIcon of={k} />}
          label={t(`block.kind.${k}`)}
          on={kindOf(block) === k}
          onClick={() => {
            put(blocks.map((b) => (b.id === block.id ? asKind(block, k) : b)));
            setPageFocus({ block: block.id, at: "end" });
          }}
        />
      ))}
    </>
  );
  const change = (
    <>
      {block.type === "action" && (
        <>
          <ButtonLabel block={block} blocks={blocks} />
          <MenuSep />
        </>
      )}
      {(block.type === "file" || block.type === "files") && (
        <ImageMenu block={block} blocks={blocks} close={close} />
      )}
      {modifiable(block, page.id) && (
        <MenuRow
          icon={<SlidersHorizontal {...menuIcon} />}
          label={t("block.modify")}
          onClick={() => {
            close();
            openBlockPanel(block.id);
          }}
        />
      )}
      {block.type === "chart" && spec && (
        <MenuRow
          icon={<Pencil {...menuIcon} />}
          label={t("controls.edit")}
          onClick={() => {
            close();
            openEditor(spec);
          }}
        />
      )}
    </>
  );
  const actions = (
    <>
      <MenuRow
        icon={<Copy {...menuIcon} />}
        label={t("block.duplicate")}
        onClick={() => {
          const d = duplicated(blocks, ids, blockId);
          put(d.blocks);
          keysTo(d.blocks, d.ids[0]);
        }}
      />
      {mapCentre(block, blocks, page.id) && (
        <MenuRow
          icon={<Waypoints {...menuIcon} />}
          label={t("map.show")}
          onClick={() => {
            close();
            showMap(mapCentre(block, blocks, page.id) as string);
          }}
        />
      )}
      {i > 0 && (
        <MenuRow icon={<ArrowUp {...menuIcon} />} label={t("block.up")} onClick={() => move(-1)} />
      )}
      {i + group.length < blocks.length && (
        <MenuRow
          icon={<ArrowDown {...menuIcon} />}
          label={t("block.down")}
          onClick={() => move(1)}
        />
      )}
      {/* On the phone there is no Tab: the bar over the keyboard has these in a list, here for any text. */}
      {phone &&
        ([false, true] as const).map((out) => {
          const next = tabIn(blocks, i, blocks[i - 1], out);
          return (
            next && (
              <MenuRow
                key={String(out)}
                icon={out ? <IndentDecrease {...menuIcon} /> : <IndentIncrease {...menuIcon} />}
                label={t(out ? "kb.outdent" : "kb.indent")}
                onClick={() => put(next)}
              />
            )
          );
        })}
      {!phone && <MenuSep />}
      <MenuRow icon={<Trash2 {...menuIcon} />} label={t("block.delete")} danger onClick={remove} />
    </>
  );
  // On the phone the usual actions come first: eleven kinds would leave them out of the sheet (problem 456).
  return (
    <div className="menu-list" role="menu">
      {phone ? (
        <>
          {change}
          {actions}
          {turnInto && <MenuSep />}
          {turnInto}
        </>
      ) : (
        <>
          {turnInto}
          {turnInto && <MenuSep />}
          {change}
          {actions}
        </>
      )}
    </div>
  );
}

function ButtonLabel({
  block,
  blocks,
}: {
  block: Extract<Block, { type: "action" }>;
  blocks: Block[];
}) {
  const t = useStore((s) => s.t);
  const [label, setLabel] = useState(block.label);
  const save = () => {
    const clean = label.trim().slice(0, 80);
    if (clean && clean !== block.label)
      setPageBlocks(blocks.map((b) => (b.id === block.id ? { ...block, label: clean } : b)));
  };
  return (
    <div className="pop-section">
      <input
        className="input"
        aria-label={t("block.label")}
        value={label}
        maxLength={PAGE_LIMITS.label}
        onChange={(e) => setLabel(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") save();
        }}
      />
    </div>
  );
}

/**
 * A button: opens its screen empty, filled with its own values, or saves them at once (the block catalogue's
 * «Al pulsarlo»). A button of the first pages runs its saved shortcut. One that runs an action or a flow is pressed
 * on the server, and waits where it is (I-15); one that opens a page carries values, as a link (D-60).
 */
function ActionButton({
  block,
  page,
  controls,
}: {
  block: Extract<Block, { type: "action" }>;
  page: string;
  controls: readonly ControlBlock[];
}) {
  const does = buttonDoes(block);
  if (does === "screen") return <FormButton block={block} />;
  if (does === "page")
    return (
      <button
        type="button"
        className="btn"
        onClick={() => block.to && void openPageWith(block.to, passedValues(block.pass, controls))}
      >
        {block.label}
        <ArrowRight size={15} strokeWidth={2} />
      </button>
    );
  return <RunButton block={block} page={page} />;
}

function RunButton({ block, page }: { block: Extract<Block, { type: "action" }>; page: string }) {
  const t = useStore((s) => s.t);
  // In the store, not here: the page redraws its blocks while the turn runs (D-60, I-15).
  const running = useStore((s) => s.starting[`${page}:${block.id}`] === true);
  const pressing = useStore((s) => s.pressing === `${page}:${block.id}`) || running;
  // An automation runs beside the conversation (AU-131): only a turn's button waits for Boni.
  const busy = useStore((s) => s.chatBusy || s.pressing !== null) && block.does !== "flow";
  useEffect(() => {
    if (block.does === "flow") void loadPageLinks();
  }, [block.does, block.flow]);
  const press = () => pressPageButton(page, block);
  return (
    <button
      type="button"
      className={`btn decide-btn${pressing ? " busy" : ""}`}
      aria-busy={pressing || undefined}
      disabled={busy && !pressing}
      data-boni-action={block.does === "flow" ? "automations.run" : undefined}
      title={busy && !pressing ? t("button.busy") : undefined}
      onClick={() => void press()}
    >
      <span className="decide-label">
        {block.does === "flow" ? <Play size={14} strokeWidth={2} /> : null}
        {block.label}
      </span>
      {pressing && <span className="spinner" aria-hidden="true" />}
    </button>
  );
}

function FormButton({ block }: { block: Extract<Block, { type: "action" }> }) {
  const t = useStore((s) => s.t);
  const shortcuts = useStore((s) => s.shortcuts);
  const legacy = block.shortcut ? shortcuts.find((s) => s.id === block.shortcut) : undefined;
  const mode = block.shortcut ? (legacy?.mode ?? "open") : (block.mode ?? "empty");
  const hex = block.shortcut
    ? (legacy?.color ?? null)
    : (PALETTE.find((c) => c.name === block.color)?.hex ?? null);
  const run = () => {
    if (block.shortcut) {
      if (legacy) void runShortcut(legacy);
      else toast(t("shortcut.gone"));
      return;
    }
    const { screen = NOT_CHOSEN } = block;
    if (screen === NOT_CHOSEN) return toast(t("quick.notChosen"));
    if (mode === "empty") return openScreen(screen);
    void runShortcut({
      id: block.id,
      label: block.label,
      screen,
      values: block.values ?? {},
      mode: mode === "save" ? "save" : "open",
      color: hex,
    });
  };
  return (
    <button type="button" className={mode === "empty" ? "btn primary" : "pill"} onClick={run}>
      {mode === "empty" ? (
        <Plus size={15} strokeWidth={2} />
      ) : hex ? (
        <span className="swatch" style={{ ["--c" as string]: hex }} aria-hidden="true" />
      ) : null}
      {block.label}
    </button>
  );
}

/** A textarea that grows with its text (one line when empty): the page's title. */
function useAutosize(ref: React.RefObject<HTMLTextAreaElement | null>, value: string) {
  const grow = () => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(grow, [value]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const o = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      grow();
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
}

type Choice =
  | { kind: TextKind | "divider" }
  | { kind: "chart"; chart: string }
  | { kind: "new-chart" }
  | { kind: "page" }
  | { kind: "chat" }
  | { kind: "ai" }
  /** Files chosen in the system's own dialog; `accept`: only those it says. */
  | { kind: "files"; accept?: string }
  | { kind: "database"; source: string }
  /** A new small collection, made here and named in its place. */
  | { kind: "new-database" }
  | { kind: "action"; screen: string; label: string; shortcut?: string }
  /** A kind of the block catalogue that shows data (a number, a bar list, a chart). */
  | { kind: "data"; type: string };

/**
 * «/tabla»: a new empty collection («Tabla», «Tabla 2»…) where it was typed, its name chosen to write the real one
 * over it. The page may have changed while it was made: the block is looked for again, and a page left keeps none.
 */
async function newDatabase(block: string) {
  const before = useStore.getState();
  const page = editingDoc()?.id;
  const taken = new Set((before.dataTypes ?? []).map((d) => plain(d.name)));
  const base = before.t("db.newName");
  let name = base;
  for (let i = 2; taken.has(plain(name)); i++) name = `${base} ${i}`;
  const source = await createCollectionNamed(name);
  if (!source || !page) return;
  // In the text it was asked for in, wherever the caret is by now (task 231).
  inDoc(page, ({ spec: { blocks } }) => {
    const i = blocks.findIndex((b) => b.id === block);
    const was = blocks[i];
    if (!was) return;
    const made = {
      id: block,
      type: "database",
      source,
      view: { layout: "table" },
      ...(was.at ? { at: was.at } : {}),
    } as Block;
    const after = i === blocks.length - 1 ? [emptyText()] : [];
    setPageBlocks([...blocks.slice(0, i), made, ...after, ...blocks.slice(i + 1)]);
    nameCollection(source);
  });
}

/** What the "/" menu's choice does to the block where it was typed. */
function pick(choice: Choice, block: TextBlock, blocks: Block[], index: number) {
  const out = [...blocks];
  const putInstead = (made: Block, caretAfter = true) => {
    const b = block.at && !made.at ? ({ ...made, at: block.at } as Block) : made;
    const after = index === blocks.length - 1 ? [emptyText()] : [];
    out.splice(index, 1, b, ...after);
    setPageBlocks(out);
    const next = after[0] ?? blocks[index + 1];
    if (caretAfter && next && isText(next)) setPageFocus({ block: next.id, at: "start" });
  };
  // What was typed for the menu goes at once: closed, refused or let go, the line stays empty.
  const emptied = () => {
    if (!block.text) return;
    out.splice(index, 1, { ...block, text: "" });
    setPageBlocks(out);
    setPageFocus({ block: block.id, at: "start" });
  };
  const t = useStore.getState().t;
  switch (choice.kind) {
    case "data": {
      const state = useStore.getState();
      const b = newBlock(
        choice.type,
        block.id,
        catalogueOf(
          state.dataTypes,
          state.pages,
          controlsOf(blocks),
          null,
          quickButtons(state.home),
        ),
      );
      if (!b) return;
      // The name it starts with is kept as the user's own: in the app's language from the start (problem 525).
      for (const key of ["title", "name", "label"])
        if (typeof b[key] === "string") b[key] = catText(t, b[key]);
      const w = catalogueKind(choice.type)?.w ?? 12;
      // A button goes in the page's flow, where buttons one after another share a row (only what they need).
      const at =
        block.at ?? (choice.type === "action" ? null : { row: newRowId(blocks), col: 0, w });
      // Its panel takes the focus (BlockPanel.tsx), and gives it back to the block.
      putInstead({ ...b, ...(at ? { at } : {}) } as unknown as Block, false);
      openBlockPanel(block.id);
      return;
    }
    case "divider":
      return putInstead({ id: block.id, type: "divider", ...(block.at ? { at: block.at } : {}) });
    case "chart":
      return putInstead({ id: block.id, type: "chart", chart: choice.chart });
    case "database":
      return putInstead({
        id: block.id,
        type: "database",
        source: choice.source,
        view: { layout: "table" },
      });
    case "new-database":
      void newDatabase(block.id);
      return;
    case "action":
      return putInstead({
        id: block.id,
        type: "action",
        screen: choice.screen,
        label: choice.label.slice(0, 80),
        ...(choice.shortcut ? { shortcut: choice.shortcut } : {}),
      });
    case "new-chart":
      out.splice(index, 1, { ...block, text: "" });
      setPageBlocks(out);
      newChartForPage(newSpec(t("charts.newTitle")), block.id);
      return;
    case "page":
      emptied();
      void newSubpageBlock(block.id);
      return;
    case "chat":
      emptied();
      void newChatBlock(block.id);
      return;
    case "files":
      emptied();
      choosePageFiles(block.id, choice.accept);
      return;
    case "ai":
      // A placeholder: Boni writing on the page comes later.
      out.splice(index, 1, { ...block, text: "" });
      setPageBlocks(out);
      setPageFocus({ block: block.id, at: "start" });
      toast(t("block.aiSoon"));
      return;
    default:
      out.splice(index, 1, asKind(block, choice.kind, ""));
      setPageBlocks(out);
      setPageFocus({ block: block.id, at: "start" });
  }
}

const HINTS: Partial<Record<TextKind | "divider", string>> = {
  h1: "#",
  h2: "##",
  h3: "###",
  bullet: "-",
  numbered: "1.",
  todo: "[]",
  toggle: ">",
  quote: '"',
  code: "```",
  divider: "---",
};

interface SlashItem {
  group: string;
  label: string;
  /** Its kind's icon (`BlockIcon`), or its own: a collection's emoji. */
  icon: string;
  emoji?: string;
  hint?: string;
  color?: string;
  /** Another word it is found by. */
  also?: string;
  choice: Choice;
}

/**
 * Every block that can go here, in groups, filtered by a query (the "/" menu and the "+" menu share it). `note`: in a
 * row's note, which has no page's chat.
 */
function useBlockItems(query: string, note: boolean): SlashItem[] {
  const t = useStore((s) => s.t);
  const specs = useVisibleCharts();
  const home = useStore((s) => s.home);
  const shortcuts = useStore((s) => s.shortcuts);
  const dataTypes = useStore((s) => s.dataTypes);
  useEffect(() => {
    if (!dataTypes) void loadDataTypes();
  }, []);
  const items = useMemo(() => {
    const write = t("block.write");
    const charts = t("block.charts");
    const buttons = t("block.actions");
    const all: SlashItem[] = [
      ...[...TURN_INTO, "divider" as const].map((k) => ({
        group: write,
        icon: k,
        label: t(`block.kind.${k}`),
        hint: HINTS[k],
        choice: { kind: k },
      })),
      { group: write, icon: "page", label: t("block.kind.page"), choice: { kind: "page" } },
      {
        group: write,
        icon: "image",
        label: t("block.image"),
        choice: { kind: "files", accept: "image/*" },
      },
      { group: write, icon: "files", label: t("block.kind.file"), choice: { kind: "files" } },
      ...CATALOGUE.filter((k) => k.type !== "heading" && k.type !== "text").map(
        (k): SlashItem => ({
          group: catText(t, k.group),
          icon: k.type,
          label: catText(t, k.name),
          choice: { kind: "data", type: k.type },
        }),
      ),
      ...(note
        ? []
        : [
            {
              group: "Boni",
              icon: "chat",
              label: t("block.chat"),
              choice: { kind: "chat" as const },
            },
          ]),
      {
        group: "Boni",
        icon: "ai",
        label: t("block.ai"),
        hint: t("block.soon"),
        choice: { kind: "ai" },
      },
      {
        group: t("block.databases"),
        icon: "new-database",
        also: t("point.kind.collection"),
        label: t("block.newDatabase"),
        choice: { kind: "new-database" },
      },
      ...(dataTypes ?? []).map(
        (d): SlashItem => ({
          group: t("block.databases"),
          icon: "database",
          also: t("point.kind.collection"),
          emoji: d.icon || undefined,
          label: d.name,
          choice: { kind: "database", source: d.id },
        }),
      ),
      { group: charts, icon: "graph", label: t("block.chartNew"), choice: { kind: "new-chart" } },
      ...specs.map(
        (s): SlashItem => ({
          group: charts,
          icon: "graph",
          label: s.title,
          color: toneOf(s.color) ?? ACCENT,
          choice: { kind: "chart", chart: s.id },
        }),
      ),
      ...(home?.components ?? []).flatMap((c): SlashItem[] =>
        c.type === "button"
          ? [
              {
                group: buttons,
                icon: "action",
                label: c.label,
                choice: { kind: "action", screen: c.screen, label: c.label },
              },
            ]
          : [],
      ),
      ...shortcuts.map(
        (s): SlashItem => ({
          group: buttons,
          icon: "action",
          label: s.label,
          choice: { kind: "action", screen: s.screen, label: s.label, shortcut: s.id },
        }),
      ),
    ];
    return blocksFor(all, query);
  }, [query, note, specs, home, shortcuts, dataTypes, t]);
  return items;
}

/** A block of the "/" menu or of the "+" menu; its id is what a screen reader is told is chosen (problem 465). */
function BlockChoice({
  it,
  id,
  at,
  active,
  phone,
  onEnter,
  onPick,
}: {
  it: SlashItem;
  id: string;
  at: number;
  active: boolean;
  /** Under a thumb the key it is written with is of no use (522). */
  phone: boolean;
  onEnter: () => void;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      id={`${id}-${at}`}
      data-i={at}
      className={`menu-item${active ? " active" : ""}`}
      onMouseEnter={onEnter}
      onClick={onPick}
    >
      <span className="menu-icon" aria-hidden="true">
        {it.color ? (
          <span className="swatch" style={{ ["--c" as string]: it.color }} />
        ) : (
          (it.emoji ?? <BlockIcon of={it.icon} />)
        )}
      </span>
      <span className="menu-text">{it.label}</span>
      {it.hint && !phone && <span className="menu-hint">{it.hint}</span>}
    </button>
  );
}

/** The tallest the "/" menu is, and the room left between it and the window's edge or what is over it. */
const SLASH_TALL = 340;
const SLASH_ROOM = 12;
/** Under its line, or over it where there is more room; whole in the window either way (problem 108). */
function besideLine(menu: HTMLElement): CSSProperties {
  const line = menu.offsetParent?.getBoundingClientRect();
  if (!line) return {};
  const seen = menu.closest(".content")?.getBoundingClientRect();
  const under = Math.min(window.innerHeight, seen?.bottom ?? Infinity) - line.bottom - SLASH_ROOM;
  const over = line.top - Math.max(0, seen?.top ?? 0) - SLASH_ROOM;
  const right = Math.min(window.innerWidth, seen?.right ?? Infinity) - 8;
  const left = Math.min(0, right - line.left - menu.offsetWidth);
  const up = under < Math.min(SLASH_TALL, menu.scrollHeight + 2) && over > under;
  return {
    left,
    maxHeight: Math.min(SLASH_TALL, up ? over : under),
    ...(up ? { top: "auto", bottom: "calc(100% + 4px)", transformOrigin: "bottom center" } : {}),
  };
}
/** On the phone, a sheet over the bar on the keyboard, with room for the line being written over it (problem 256). */
function overKeyboard(): CSSProperties {
  const top = barTop();
  return {
    bottom: window.innerHeight - top,
    maxHeight: Math.max(160, Math.min(400, top - 160)),
  };
}

/** The "/" menu: every block that can go here, filtered by what is typed after the "/". */
function SlashMenu({
  query,
  note,
  onPick,
  onClose,
  keys,
}: {
  query: string;
  /** In a row's note. */
  note: boolean;
  onPick: (c: Choice) => void;
  onClose: () => void;
  /** Where the keys are typed (the text's editor): the menu follows them. */
  keys: HTMLElement;
}) {
  const t = useStore((s) => s.t);
  const items = useBlockItems(query, note);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const phone = keys.closest(".m-app");
  const [place, setPlace] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const put = () => setPlace(phone ? overKeyboard() : besideLine(el));
    const scrolled = (e: Event) => e.target !== el && put();
    put();
    if (phone) setOverBar({ el, follow: put });
    else window.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", put);
    return () => {
      setOverBar(null);
      window.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", put);
    };
  }, [phone]);
  // The line being written goes above the sheet, once this is where it goes.
  useLayoutEffect(() => {
    if (phone) caretAboveBar();
  }, [phone, place]);
  useBackLayer(!!phone);
  // Back on the phone is Esc wherever the focus is (core/back.ts), and closes only the menu.
  useEffect(() => {
    if (!phone) return;
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [phone, onClose]);
  useEffect(() => setActive(0), [query]);
  // The keys and the focus stay in the text: it says which of the menu's rows is the chosen one (problem 465).
  const id = useId();
  const chosen = items[active] ? `${id}-${active}` : null;
  useEffect(() => {
    keys.setAttribute("aria-controls", id);
    if (chosen) keys.setAttribute("aria-activedescendant", chosen);
    return () => {
      keys.removeAttribute("aria-controls");
      keys.removeAttribute("aria-activedescendant");
    };
  }, [keys, id, chosen]);
  // The keys stay in the text field: the menu follows them.
  useEffect(() => {
    const el = keys;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = items.length || 1;
        setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
      } else if (e.key === "Enter" && !e.isComposing) {
        e.preventDefault();
        const it = items[active];
        if (it) onPick(it.choice);
        else onClose();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [items, active, onPick, onClose, keys]);
  useEffect(() => {
    box.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  let group = "";
  const menu = (
    <div
      ref={box}
      id={id}
      className={`slash-menu pop-box${phone ? " over-bar" : ""}`}
      style={place}
      role="menu"
      data-boni-action="pages.add_block"
      aria-label={t("block.menuTitle")}
      // A press on it, on a group's name too, leaves the keys in the text.
      onMouseDown={(e) => e.preventDefault()}
    >
      {phone && (
        <div className="m-sheet-head">
          <h2>{t("block.add")}</h2>
          <button
            type="button"
            className="m-icon"
            onClick={onClose}
            aria-label={t("settings.close")}
          >
            <X size={22} strokeWidth={1.8} />
          </button>
        </div>
      )}
      <div className="menu-list">
        {items.length === 0 && <p className="menu-head">{t("block.none")}</p>}
        {items.map((it, i) => {
          const head = it.group !== group;
          group = it.group;
          return (
            <div key={`${it.group}-${it.label}-${i}`}>
              {head && <div className="menu-head">{it.group}</div>}
              <BlockChoice
                it={it}
                id={id}
                at={i}
                active={i === active}
                phone={!!phone}
                onEnter={() => setActive(i)}
                onPick={() => onPick(it.choice)}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
  return phone ? createPortal(menu, phone) : menu;
}

/**
 * The "+" menu (decided 2026-10-24: no "/" to type): the same blocks as the "/" menu, with a box to filter them.
 */
function AddMenu({ note, onPick }: { note: boolean; onPick: (c: Choice) => void }) {
  const t = useStore((s) => s.t);
  const [q, setQ] = useState("");
  const items = useBlockItems(q, note);
  const [active, setActive] = useState(0);
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  // The box is placed (and visible) after it mounts: focus then, so typing filters at once.
  useEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => search.current?.focus()));
    return () => cancelAnimationFrame(id);
  }, []);
  let group = "";
  return (
    <div className="menu-list add-menu" id={id} role="menu" aria-label={t("block.menuTitle")}>
      <input
        className="input add-menu-search"
        placeholder={t("block.search")}
        aria-label={t("block.search")}
        aria-controls={id}
        aria-activedescendant={items[active] ? `${id}-${active}` : undefined}
        ref={search}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const n = items.length || 1;
            setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
          } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            const it = items[active];
            if (it) onPick(it.choice);
          }
        }}
      />
      {items.length === 0 && <p className="menu-head">{t("block.none")}</p>}
      {items.map((it, i) => {
        const head = it.group !== group;
        group = it.group;
        return (
          <div key={`${it.group}-${it.label}-${i}`}>
            {head && <div className="menu-head">{it.group}</div>}
            <BlockChoice
              it={it}
              id={id}
              at={i}
              active={i === active}
              phone={phoneLayout()}
              onEnter={() => setActive(i)}
              onPick={() => onPick(it.choice)}
            />
          </div>
        );
      })}
    </div>
  );
}

/**
 * A block chosen in the "+" menu goes after this one: in its column when its row has several (as in Notion), else
 * after it on a row of its own (a number alone keeps its narrow row to itself).
 */
function addAfter(choice: Choice, block: Block, blocks: Block[]) {
  // Files go after it as pasted ones do; closed without choosing, no line is left.
  if (choice.kind === "files") {
    const from = blocks.findIndex((b) => b.id === block.id);
    const nested = block.at ? [] : withChildren(blocks, from);
    return choosePageFiles((nested[nested.length - 1] ?? block).id, choice.accept);
  }
  const i = blocks.findIndex((b) => b.id === block.id);
  const shared = block.at && colsOf(blocks, block.at.row).length > 1 ? block.at : null;
  const after = block.at ? i + 1 : i + withChildren(blocks, i).length;
  const at = shared ? { at: { row: shared.row, col: shared.col, w: shared.w } } : {};
  const fresh = { ...emptyText(block.at ? 0 : indentOf(block)), ...at } as TextBlock;
  const next = [...blocks];
  next.splice(after, 0, fresh);
  pick(choice, fresh, next, after);
}

/** The card of a chart being created for this page in the side panel, with the editor's preview. */
function NewChartPreview() {
  const panel = useStore((s) => s.panel);
  const forPage = useStore((s) => s.chartForPage);
  const preview = useStore((s) => (s.editPreview?.id === "" ? s.editPreview.state : null));
  if (panel?.kind !== "edit" || !panel.isNew || !forPage) return null;
  return (
    <div className="doc-charts">
      <div className={`doc-chart h-${panel.spec.style.height ?? "m"}`}>
        <ChartCardContent
          title={panel.spec.title}
          color={panel.spec.color}
          style={panel.spec.style}
          state={preview ?? emptyState()}
          className="editing new"
        />
      </div>
    </div>
  );
}

/** No pages yet: what Boni is for, and the first step. */
export function Welcome({ error, after }: { error?: string | null; after?: ReactNode }) {
  const t = useStore((s) => s.t);
  return (
    <div className="content center">
      {error && <p className="form-error">{error}</p>}
      <div className="empty-state welcome">
        <img src="./favicon.png" alt="" width={56} height={56} />
        <h2>{t("welcome.title")}</h2>
        <p>{t("welcome.text")}</p>
        <div className="welcome-actions">
          <button type="button" className="btn primary" onClick={() => void newPage()}>
            <Plus size={15} strokeWidth={2} />
            {t("page.new")}
          </button>
          <button type="button" className="btn" onClick={showChat}>
            {t("welcome.chat")}
          </button>
        </div>
      </div>
      {after}
    </div>
  );
}
