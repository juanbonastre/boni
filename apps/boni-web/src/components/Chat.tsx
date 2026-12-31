import { PERIODS } from "@boni/views";
import {
  ArrowUp,
  ArrowUpRight,
  Brain,
  Check,
  ChevronDown,
  Copy,
  ListChecks,
  ListPlus,
  MessageSquarePlus,
  MousePointerClick,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  ShieldCheck,
  Square,
  Trash2,
  Undo2,
  Workflow,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  type AreaAccuracy,
  type AskPending,
  type ConfirmRow,
  type ConfirmView,
  changeWords,
  type DataType,
  fillTemplate,
  isProposal,
  lowest,
  type Painted,
  type Rejection,
  type Reply,
  type RowsOf,
  type RunAsks,
  type RunDetail,
  type RunSummary,
  reveal,
  type StepWords,
  textOf,
} from "../core/agent.ts";
import { parseNumber } from "../core/answers.ts";
import { useBackLayer } from "../core/back.ts";
import { focusAtEnd } from "../core/caret.ts";
import { today } from "../core/clock.ts";
import { fileName } from "../core/fileName.ts";
import { dayAndTime, localeOf, moment, number } from "../core/format.ts";
import { hasWords, wordsOf } from "../core/formLogic.ts";
import { modelOptions, standInNames } from "../core/modelChoices.ts";
import { pointKey } from "../core/pointing.ts";
import { dayText } from "../core/recordLine.ts";
import { moneyText, refusedWhy, runCopy, runWords, valueText } from "../core/runText.ts";
import { filterOf, litKeys, litNames } from "../core/screenReplies.ts";
import { lineOfTalk, wordsOfTalk } from "../core/talkFound.ts";
import { percent } from "../core/uploads.ts";
import { maybeYear, yearColumn, yearFigure, yearInText } from "../core/years.ts";
import { host, openUrl, phoneLayout, siteOf } from "../host.ts";
import { catText, type T } from "../i18n.ts";
import {
  addFieldOption,
  addOptionRow,
  agentErrorText,
  answerAsk,
  answerInWords,
  answerWithNew,
  answerWithNewOption,
  attachFiles,
  type ChatEntry,
  canAttach,
  canDrop,
  chooseModel,
  confirmPending,
  correctTurn,
  declinePending,
  draftOf,
  dropFiles,
  forgetChatAbout,
  forgetUpload,
  hostPicks,
  isAt,
  type LiveStep,
  leavePageChat,
  leftInCard,
  lightKeys,
  loadConversations,
  loadInbox,
  loadModelChoices,
  loadPageChat,
  loadRunDetail,
  loadRuns,
  modelSilent,
  newConversation,
  openConversation,
  openRecord,
  openRowsOf,
  openSettings,
  openTalkAt,
  openTarget,
  pinConversation,
  proposeFromMail,
  removeConversation,
  renameConversation,
  restoreRejected,
  retryTurn,
  saveTurnAsAutomation,
  screenView,
  sendTurn,
  setDraftText,
  showAudit,
  showInbox,
  showLog,
  showMemory,
  showRun,
  stopTurn,
  talkShown,
  toast,
  toggleChatList,
  togglePointing,
  undoRun,
  unpoint,
  unqueue,
  uploadsOf,
  useStore,
  watchTalk,
  writingInCard,
} from "../store.ts";
import { sendNow, useTalk } from "../talk.ts";
import { stopVoice } from "../voice.ts";
import { ActionIcon } from "./ActionIcon.tsx";
import { AskFile } from "./AskFile.tsx";
import { RenameInput } from "./CollectionTree.tsx";
import {
  Aloud,
  DictationLine,
  Microphone,
  TalkButton,
  useDictating,
  useWoken,
} from "./Dictation.tsx";
import { DraftView } from "./DraftView.tsx";
import { HabitCard } from "./HabitCard.tsx";
import {
  InboxEmpty,
  learningKey,
  MEMORY,
  ProposalCard,
  RequestCard,
  useDayFormat,
  useInboxQueue,
} from "./InboxCards.tsx";
import { InstructionsCard } from "./InstructionsCard.tsx";
import { useCardFocus } from "./inboxFocus.ts";
import { LearningCard } from "./LearningCard.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { OverLimit, overMessage } from "./OverLimit.tsx";
import { Part, useKept } from "./Part.tsx";
import { RunPath } from "./RunPath.tsx";
import { wantsWords } from "./RunProposalCard.tsx";
import { SendText } from "./SendText.tsx";
import { showPlace } from "./talkPlace.ts";
import { MAX_QUERY, useTalks } from "./useTalks.ts";

/**
 * The conversation with Boni's agent (docs/nucleo.md, 7.14; docs/conversacion.md). Everything here is painted by
 * this code from labelled values: text is always text (React escapes it; nothing is HTML, Markdown or a link), what
 * came from outside carries a mark, and a confirmation shows the real values of the call with their origin and the
 * warnings against visual tricks, never a model's summary. Its button changes side every time. On the left, the owner's
 * conversations as other AIs list them; a turn shows its steps as they happen, and «Parar» stops it.
 */
export function ChatView({ compact = false }: { compact?: boolean }) {
  const t = useStore((s) => s.t);
  const chat = useStore((s) => s.chat);
  const live = useStore((s) => s.live);
  // On the phone the list is a drawer the top bar opens.
  const list = useStore((s) => s.chatList);
  const setList = (open: boolean) => toggleChatList(open);
  const first = useStore((s) => s.dataTypes?.find((d) => !d.system)?.name);
  const end = useRef<HTMLDivElement | null>(null);
  const thread = useRef<HTMLDivElement | null>(null);
  const talkAt = useStore((s) => s.talkAt);
  // Files can be dropped where a host sends them (the desktop app, a browser); the phone attaches them (Composer).
  const drops = canDrop();
  const [over, setOver] = useState(false);
  useEffect(() => {
    void loadInbox();
    void loadConversations();
    void loadModelChoices("agent");
  }, []);
  // What is said on other devices comes by itself (task 324).
  useEffect(watchTalk, []);
  // The conversation follows its end while he is there, as he sends, and as another opens; reading further up, what
  // comes below moves nothing (task 324).
  const conversation = useStore((s) => s.conversationId);
  const atEnd = useRef(true);
  const lastSeen = useRef<{ conversation: string | null; mine: string | undefined }>(undefined);
  useEffect(() => {
    // His own, just sent: the last one, with no answer yet.
    const mine = chat.findLast((e) => !e.result && !e.error)?.id;
    const was = lastSeen.current;
    if (was?.conversation !== conversation || (mine && mine !== was.mine)) atEnd.current = true;
    lastSeen.current = { conversation, mine };
    // Opened at what a search found: there, and not at its end. One that failed and was tried again is not shown: its
    // next try is, with the same words.
    const place = talkAt?.conversation === conversation ? talkAt : null;
    const from = place ? chat.findIndex((e) => isAt(e, place)) : -1;
    if (place && from >= 0) {
      const seen = new Set(turnsShown(chat).map((e) => e.id));
      const id = chat.slice(from).find((e) => seen.has(e.id))?.id ?? "";
      const turn = thread.current?.querySelector(`[data-turn="${CSS.escape(id)}"]`);
      if (thread.current && turn) showPlace(thread.current, turn, place);
      atEnd.current = false;
      return talkShown();
    }
    if (atEnd.current) end.current?.scrollIntoView?.({ block: "end" });
  }, [chat, live, conversation, talkAt]);
  // The conversations on the left: folded away or widened by dragging, kept on this device (task 92).
  const [width, setWidth] = useState(listWidth);
  const [folded, setFolded] = useState(() => kept(LIST_FOLDED) === "1");
  const fold = (f: boolean) => {
    setFolded(f);
    keep(LIST_FOLDED, f ? "1" : null);
  };
  const sized = (w: number) => Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, w)));
  const widen = (w: number) => {
    const x = sized(w);
    setWidth(x);
    keep(LIST_WIDTH, String(x));
  };
  // Beside a panel, or in a narrow window, the list gives way to the chat: narrower, then folded to its rail, whose
  // button brings it over the chat. What he chose (its width, folded or not) comes back with the room.
  const layout = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState(Number.POSITIVE_INFINITY);
  const shown = Math.min(width, room - CHAT_MIN);
  const tight = !compact && shown < LIST_MIN;
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!tight) return setPulled(false);
    if (!pulled) return;
    // First of all: Esc puts the list away, never the Bandeja or the conversation under it.
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (s.settingsOpen || s.findOpen || s.trash != null) return;
      // A name being written: its own Esc leaves it as it was.
      if (e.target instanceof Element && e.target.closest(".chat-rename")) return;
      e.preventDefault();
      setPulled(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tight, pulled]);
  useLayoutEffect(() => {
    const el = layout.current;
    if (!el || compact) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, [compact]);
  // A drag follows the pointer it started with, even outside the window; the width is kept once it is let go.
  const dragging = useRef<{ from: number; was: number } | null>(null);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragging.current = { from: e.clientX, was: shown };
  };
  const dragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (d) setWidth(sized(d.was + e.clientX - d.from));
  };
  const dragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragging.current;
    if (!d) return;
    dragging.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    // A press that did not move chooses nothing: the list may be narrower now than the width he chose.
    if (e.clientX !== d.from) widen(d.was + e.clientX - d.from);
  };
  return (
    <div ref={layout} className={`chat-layout${compact ? " compact" : ""}`}>
      {!compact &&
        (folded || tight ? (
          <div className="chat-list-rail">
            <button
              type="button"
              className="icon-btn"
              aria-label={t("chats.show")}
              title={t("chats.show")}
              onClick={() => (tight ? setPulled(true) : fold(false))}
            >
              <PanelLeftOpen size={16} strokeWidth={1.8} />
            </button>
          </div>
        ) : (
          <>
            <Part>
              <ConversationList width={shown} onFold={() => fold(true)} />
            </Part>
            <div
              className="chat-list-grip"
              role="separator"
              aria-orientation="vertical"
              aria-label={t("chats.width")}
              aria-valuenow={shown}
              aria-valuemin={LIST_MIN}
              aria-valuemax={LIST_MAX}
              tabIndex={0}
              onPointerDown={drag}
              onPointerMove={dragMove}
              onPointerUp={dragEnd}
              onPointerCancel={dragEnd}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") widen(shown - 16);
                if (e.key === "ArrowRight") widen(shown + 16);
              }}
            />
          </>
        ))}
      {tight && pulled && (
        <>
          <div className="chat-drawer-scrim" onPointerDown={() => setPulled(false)} />
          <div className="chat-drawer" role="dialog" aria-label={t("chats.title")}>
            <Part>
              <ConversationList onPick={() => setPulled(false)} onFold={() => setPulled(false)} />
            </Part>
          </div>
        </>
      )}
      {compact && list && (
        <>
          {/* The phone's conversations: a drawer from the left over a scrim (Claude's, ChatGPT's); a tap outside or
              Back closes it, and what was the chat's buttons on the desktop is at its foot. */}
          <div className="chat-drawer-scrim" onPointerDown={() => setList(false)} />
          <div className="chat-drawer" role="dialog" aria-label={t("chats.title")}>
            <Part>
              <ConversationList onPick={() => setList(false)} />
            </Part>
            <div className="chat-drawer-foot">
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setList(false);
                  showLog();
                }}
              >
                <ListChecks size={16} strokeWidth={1.8} />
                {t("log.title")}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setList(false);
                  showMemory();
                }}
              >
                <Brain size={16} strokeWidth={1.8} />
                {t("memory.title")}
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setList(false);
                  showAudit({});
                }}
              >
                <ShieldCheck size={16} strokeWidth={1.8} />
                {t("audit.title")}
              </button>
            </div>
          </div>
        </>
      )}
      <div
        className={`chat${compact ? " compact" : ""}${over ? " dropping" : ""}`}
        {...(drops
          ? {
              // Files dropped here go up at once, to his files, and wait on the bar for the message (A-24).
              onDragOver: (e: React.DragEvent) => {
                if (!e.dataTransfer.types.includes("Files")) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
                setOver(true);
              },
              onDragLeave: (e: React.DragEvent) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
              },
              onDrop: (e: React.DragEvent) => {
                if (!e.dataTransfer.files.length) return;
                e.preventDefault();
                setOver(false);
                dropFiles([...e.dataTransfer.files]);
              },
            }
          : {})}
      >
        {over && (
          <div className="chat-drop" aria-hidden="true">
            {t("drop.here")}
          </div>
        )}
        {!compact && (
          <div className="chat-tools">
            <button type="button" className="pill" onClick={showLog}>
              <ListChecks size={14} strokeWidth={1.8} />
              <span>{t("log.title")}</span>
            </button>
            <button type="button" className="pill" onClick={showMemory}>
              <Brain size={14} strokeWidth={1.8} />
              <span>{t("memory.title")}</span>
            </button>
            <button type="button" className="pill" onClick={() => showAudit({})}>
              <ShieldCheck size={14} strokeWidth={1.8} />
              <span>{t("audit.title")}</span>
            </button>
          </div>
        )}
        <div
          ref={thread}
          className="chat-thread"
          aria-live="polite"
          onScroll={(e) => {
            const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
            atEnd.current = scrollHeight - scrollTop - clientHeight < 80;
          }}
        >
          {chat.length === 0 &&
            (compact ? (
              // On the phone an empty chat greets, with things to try (Claude's, ChatGPT's): what any account
              // can ask, and one of its own collections.
              <div className="chat-hello">
                <p className="chat-hello-title">{t("chat.hello")}</p>
                <div className="chat-hello-chips">
                  {[
                    t("chat.try.today"),
                    t("chat.try.tomorrow"),
                    ...(first ? [t("chat.try.count", { name: first })] : []),
                  ].map((x) => (
                    <button
                      key={x}
                      type="button"
                      className="m-chip"
                      onClick={() => void sendTurn(x)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="muted center-note">{t("chat.empty")}</p>
            ))}
          {turnsShown(chat).map((e, i, l) => (
            <Part key={e.id} on={e}>
              <Turn entry={e} last={i === l.length - 1} />
            </Part>
          ))}
          <Part on={live}>
            <Waiting />
          </Part>
          <div ref={end} />
        </div>
        <Part>
          <Composer inWindow={compact} />
        </Part>
      </div>
    </div>
  );
}

/** How long ago a conversation was last used, as the list groups them: today, yesterday, this week, before. */
function groupOf(last: number, now: string): "today" | "yesterday" | "week" | "month" | "older" {
  const day = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d) / 86_400_000;
  };
  const ago = day(now) - day(today(new Date(last)));
  return ago <= 0
    ? "today"
    : ago === 1
      ? "yesterday"
      : ago < 7
        ? "week"
        : ago < 31
          ? "month"
          : "older";
}

/** How wide the conversations' list is on the desktop, and whether it is folded: kept on this device (task 92). */
const LIST_WIDTH = "boni:chatListWidth";
const LIST_FOLDED = "boni:chatListFolded";
const LIST_MIN = 180;
const LIST_MAX = 440;
/** What the chat needs beside the list, the gap between them included: its three buttons and its bar, whole. */
const CHAT_MIN = 330;
const kept = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const keep = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // A private window keeps nothing: it is as it was until the app is closed.
  }
};
const listWidth = () => {
  const n = Number(kept(LIST_WIDTH));
  return n >= LIST_MIN && n <= LIST_MAX ? n : 240;
};

/** The owner's conversations, the latest first, by when they were used (docs/conversacion.md 3.1). */
function ConversationList({
  onPick,
  width,
  onFold,
}: {
  onPick?: () => void;
  width?: number;
  onFold?: () => void;
}) {
  const t = useStore((s) => s.t);
  const all = useStore((s) => s.conversations);
  const failed = useStore((s) => s.notLoaded.conversations);
  const open = useStore((s) => s.conversationId);
  // The conversation Boni is answering in: marked, and not deleted meanwhile; the rest are used as ever.
  const working = useStore((s) =>
    s.chatBusy ? (s.live ? s.live.conversation : s.conversationId) : null,
  );
  const lang = useStore((s) => s.settings.language);
  const [query, setQuery] = useState("");
  // Where it was said, beside the titles: asked again as the list changes, which something said elsewhere does.
  const talks = useTalks(query.trim(), all);
  const said = useMemo(() => new Map(talks.found.map((f) => [f.conversation, f])), [talks.found]);
  /** The one being renamed, with what was typed when that could not be saved. */
  const [editing, setEditing] = useState<{ id: string; typed?: string } | null>(null);
  const groups = useMemo(() => {
    const now = today();
    const words = wordsOf(query);
    const out = new Map<string, typeof shown>();
    const shown = (all ?? []).filter((c) => said.has(c.id) || hasWords(c.title || "", words));
    // The pinned on top (task 63, point 7), then the rest by when they were last used.
    const pinned = shown.filter((c) => c.pinned);
    if (pinned.length) out.set("pinned", pinned);
    for (const c of shown) {
      if (c.pinned) continue;
      const g = groupOf(c.last, now);
      out.set(g, [...(out.get(g) ?? []), c]);
    }
    return [...out.entries()];
  }, [all, query, said]);
  return (
    <nav
      className="chat-list"
      aria-label={t("chats.title")}
      style={width ? { flexBasis: width, width } : undefined}
    >
      <div className="chat-list-head">
        <button
          type="button"
          className="btn chat-new"
          onClick={() => {
            newConversation();
            onPick?.();
            focusComposer();
          }}
        >
          <MessageSquarePlus size={15} strokeWidth={1.8} />
          {t("chats.new")}
        </button>
        {onFold && (
          <button
            type="button"
            className="icon-btn"
            aria-label={t("chats.hide")}
            title={t("chats.hide")}
            onClick={onFold}
          >
            <PanelLeftClose size={16} strokeWidth={1.8} />
          </button>
        )}
      </div>
      <input
        className="input chat-search"
        type="search"
        value={query}
        maxLength={MAX_QUERY}
        placeholder={t("chats.search")}
        aria-label={t("chats.search")}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="chat-groups">
        {all === null && <p className="muted small">{t("chats.loading")}</p>}
        {all?.length === 0 &&
          (failed ? (
            <LoadFailed failed={failed} again={loadConversations} />
          ) : (
            <p className="muted small">{t("chats.none")}</p>
          ))}
        {!!all?.length && !groups.length && !talks.asking && !talks.failed && (
          <p className="muted small" role="status">
            {t("chats.noMatch")}
          </p>
        )}
        {groups.map(([g, items]) => (
          <section key={g} className="chat-group">
            <h3>{g === "pinned" ? t("chats.pinned") : t(`chats.when.${g}`)}</h3>
            {items.map((c) => {
              // Said with whose it is: each row has the same three buttons (task 225, problem 388).
              const named = (act: string) =>
                t("chats.actOn", { act: t(act), title: c.title || t("chats.untitled") });
              const at = said.get(c.id);
              return editing?.id === c.id ? (
                <div key={c.id} className="chat-rename">
                  <RenameInput
                    className="input"
                    name={editing.typed ?? c.title}
                    label={t("chats.rename")}
                    max={120}
                    onDone={(name) => {
                      setEditing(null);
                      if (name && name !== c.title)
                        void renameConversation(c.id, name).then(
                          (ok) => ok || setEditing((now) => now ?? { id: c.id, typed: name }),
                        );
                    }}
                  />
                </div>
              ) : (
                <div key={c.id} className={`chat-item${c.id === open ? " on" : ""}`}>
                  <button
                    type="button"
                    className="chat-item-open"
                    aria-current={c.id === open ? "page" : undefined}
                    onClick={() => {
                      if (at) void openTalkAt({ ...at, words: wordsOfTalk(at, lang) });
                      else void openConversation(c.id);
                      onPick?.();
                    }}
                  >
                    <span className="chat-item-title">{c.title || t("chats.untitled")}</span>
                    {at && <span className="chat-item-said">{lineOfTalk(t, lang, at)}</span>}
                  </button>
                  {c.id === working && (
                    <span
                      className="spinner chat-item-working"
                      role="img"
                      aria-label={t("chats.working")}
                      title={t("chats.working")}
                    />
                  )}
                  <button
                    type="button"
                    className={`icon-btn chat-pin${c.pinned ? " on" : ""}`}
                    title={c.pinned ? t("chats.unpin") : t("chats.pin")}
                    aria-label={named(c.pinned ? "chats.unpin" : "chats.pin")}
                    aria-pressed={c.pinned}
                    onClick={() => void pinConversation(c.id, !c.pinned)}
                  >
                    {c.pinned ? (
                      <PinOff size={13} strokeWidth={1.8} />
                    ) : (
                      <Pin size={13} strokeWidth={1.8} />
                    )}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("chats.rename")}
                    aria-label={named("chats.rename")}
                    onClick={() => {
                      setEditing({ id: c.id });
                    }}
                  >
                    <Pencil size={13} strokeWidth={1.8} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("chats.delete")}
                    aria-label={named("chats.delete")}
                    disabled={c.id === working}
                    onClick={() => void removeConversation(c.id)}
                  >
                    <Trash2 size={13} strokeWidth={1.8} />
                  </button>
                </div>
              );
            })}
          </section>
        ))}
        {talks.asking && (
          <p className="muted small" role="status">
            {t("chats.searching")}
          </p>
        )}
        {talks.more && !talks.asking && <p className="muted small">{t("chats.foundMore")}</p>}
        {talks.failed && (
          <div>
            <p className="muted small">{t("chats.onlyTitles")}</p>
            <LoadFailed failed={talks.failed} again={talks.again} />
          </div>
        )}
      </div>
    </nav>
  );
}

/** The bar to write in: it grows with the text; its button sends, or stops the turn that runs (3.6). */
/**
 * The bar's buttons keep the focus where the owner writes: on a phone the keyboard stays up for the next message (as in
 * other chats), and nothing moves under the finger while it taps.
 */
const keepFocus = (e: React.PointerEvent) => e.preventDefault();
/** «Nueva conversación»: what is typed next goes to its box (at once: a phone raises its keyboard only on the tap). */
export const focusComposer = () =>
  focusAtEnd(document.querySelector<HTMLTextAreaElement>(".chat-composer textarea"));

/** On the phone a notice sits over the box, as tall as its text makes it (styles.css `--composer`). */
function composerTall(box: HTMLFormElement | null) {
  const app = box?.closest<HTMLElement>(".m-app");
  if (!box || !app) return;
  const seen = new ResizeObserver(() =>
    app.style.setProperty("--composer", `${Math.round(box.offsetHeight)}px`),
  );
  seen.observe(box);
  return () => seen.disconnect();
}

function Composer({ inWindow }: { inWindow: boolean }) {
  const t = useStore((s) => s.t);
  /** Boni answers here: its button stops it. Answering in another conversation, what is written here waits its turn. */
  const here = useStore(
    (s) => s.chatBusy && (s.live ? s.live.conversation === s.conversationId : true),
  );
  // What is being written to this conversation: on its screen and in its window, kept when either closes.
  const draft = useStore(draftOf);
  const text = draft.text;
  const pointed = draft.pointed;
  const pointing = useStore((s) => s.pointing);
  const about = useStore((s) => (screenView(s).kind === "chat" ? s.chatAbout : null));
  const uploads = useStore(uploadsOf);
  const uploading = uploads.some((u) => u.state === "uploading");
  const area = useRef<HTMLTextAreaElement | null>(null);
  // «Adjuntar» (§3.6): the phone's own picker, or the page's file input where the host sends a File (A-24).
  const attach = canAttach();
  const picker = useRef<HTMLInputElement | null>(null);
  // As tall as its text, up to a few lines; then it scrolls.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);
  // While he dictates, the last words are still to come: it is sent once they are there and he has read them (D-124).
  const talking = useDictating();
  // Talking with Boni it goes by itself; touched, it goes now.
  const aloud = useTalk((s) => s.on);
  useWoken();
  const send = () => {
    if (aloud) return sendNow();
    if (!text.trim() || uploading || talking || overMessage(text)) return;
    void sendTurn(text);
    setDraftText("");
  };
  return (
    <form
      ref={composerTall}
      className="chat-composer"
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <ChatMode />
      {/* What was on the screen before the conversation filled it: what he writes is about it (task 351). */}
      {about && (
        <p className="chat-about">
          <span className="chat-chip-text">{t("chat.about", { name: about.name })}</span>
          <button
            type="button"
            className="chat-chip-x"
            onPointerDown={keepFocus}
            onClick={(e) => {
              forgetChatAbout();
              // Pressed by the keyboard, its focus goes on to where he writes; by a finger it never left there.
              if (e.detail === 0) area.current?.focus();
            }}
            title={t("chat.aboutOff")}
            aria-label={t("chat.aboutOff")}
          >
            <X size={12} strokeWidth={2} />
          </button>
        </p>
      )}
      {/* What the owner pointed at for this message (F9): each a reference, taken off with its «×». */}
      {(pointed.length > 0 || uploads.length > 0) && (
        <ul className="chat-pointed" aria-label={t("point.list")}>
          {pointed.map((p) => (
            <li key={pointKey(p.ref)} className="chat-chip">
              {p.file ? (
                // A dropped file is read for the message (files.read, the one list of actions).
                <span className="chat-chip-text" data-boni-action="files.read">
                  {p.title}
                </span>
              ) : (
                <span className="chat-chip-text">{p.title}</span>
              )}
              {p.file && p.file !== "read" && (
                <span className="chat-chip-word">{t(`drop.state.${p.file}`)}</span>
              )}
              <button
                type="button"
                className="chat-chip-x"
                onPointerDown={keepFocus}
                onClick={() => unpoint(pointKey(p.ref))}
                title={t("point.remove")}
                aria-label={`${t("point.remove")}: ${p.title}`}
              >
                <X size={12} strokeWidth={2} />
              </button>
            </li>
          ))}
          {/* A file going up keeps the place its chip will have, with how much has gone (I-15: a percent past 5 s). */}
          {uploads.map((u) => (
            <li
              key={u.key}
              className={`chat-chip upload ${u.state}`}
              aria-busy={u.state === "uploading"}
            >
              <span className="chat-chip-text">{fileName(u.name)}</span>
              <span className="chat-chip-word">
                {u.state === "uploading" ? `${percent(u)} %` : t(`drop.state.${u.state}`)}
              </span>
              {u.state === "uploading" ? (
                <span
                  className="chat-chip-bar"
                  role="progressbar"
                  aria-label={fileName(u.name)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent(u)}
                  style={{ width: `${percent(u)}%` }}
                />
              ) : (
                <button
                  type="button"
                  className="chat-chip-x"
                  onPointerDown={keepFocus}
                  onClick={() => forgetUpload(u.key)}
                  title={t("point.remove")}
                  aria-label={`${t("point.remove")}: ${fileName(u.name)}`}
                >
                  <X size={12} strokeWidth={2} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <DictationLine />
      <textarea
        ref={area}
        value={text}
        rows={1}
        aria-invalid={overMessage(text) || undefined}
        placeholder={t("chat.placeholder")}
        aria-label={t("chat.placeholder")}
        onChange={(e) => setDraftText(e.target.value)}
        onKeyDown={(e) => {
          if (talking && ((e.key === "Enter" && !e.shiftKey) || e.key === "Escape")) {
            e.preventDefault();
            if (e.key === "Enter" && aloud) send();
            else stopVoice();
          } else if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      <div className="chat-composer-row">
        {attach && (
          <>
            <button
              type="button"
              className="icon-btn chat-attach"
              onPointerDown={keepFocus}
              // The system's chooser, opened by the owner's own click (I-32: never a click made by code).
              onClick={() => (hostPicks() ? void attachFiles() : picker.current?.showPicker())}
              title={t("drop.attach")}
              aria-label={t("drop.attach")}
            >
              <Paperclip size={15} strokeWidth={1.8} />
            </button>
            {!hostPicks() && (
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  if (files.length) dropFiles(files);
                }}
              />
            )}
          </>
        )}
        <ModelChip />
        {/* Over a screen there is something to point at: the pointer marks what the message is about. */}
        {inWindow && !phoneLayout() && (
          <button
            type="button"
            className={`icon-btn chat-point${pointing ? " on" : ""}`}
            onPointerDown={keepFocus}
            onClick={togglePointing}
            aria-pressed={pointing}
            title={t("point.start")}
            aria-label={t("point.start")}
          >
            <MousePointerClick size={15} strokeWidth={1.8} />
          </button>
        )}
        <span className="spacer" />
        <OverLimit text={text} />
        <Microphone />
        {here && (
          <button
            type="button"
            className="chat-send stop"
            onPointerDown={keepFocus}
            onClick={stopTurn}
            title={t("chat.stop")}
            aria-label={t("chat.stop")}
          >
            <Square size={13} strokeWidth={2.4} fill="currentColor" />
          </button>
        )}
        {/* While Boni answers, what is written is sent too: it waits its turn. */}
        {!here && !text.trim() && !uploading && !talking && host.speech ? (
          <TalkButton />
        ) : !here || text.trim() ? (
          <button
            type="submit"
            className="chat-send"
            onPointerDown={keepFocus}
            disabled={
              (!text.trim() && !aloud) || uploading || (talking && !aloud) || overMessage(text)
            }
            title={uploading ? t("drop.uploading") : t("chat.send")}
            aria-label={uploading ? t("drop.uploading") : t("chat.send")}
          >
            <ArrowUp size={16} strokeWidth={2.2} />
          </button>
        ) : null}
      </div>
    </form>
  );
}

/**
 * The mode of a conversation opened in a page's chat (D-61): its name over the bar, its page in the hint, while what
 * is written here is answered as that chat answers; its «×» leaves the mode, and the conversation goes on as any.
 */
function ChatMode() {
  const t = useStore((s) => s.t);
  const c = useStore((s) => s.conversations?.find((x) => x.id === s.conversationId));
  const flow = c?.flow ?? "";
  const chat = useStore((s) => (flow ? s.pageChats[flow] : undefined));
  const page = useStore((s) =>
    chat ? (s.pages ?? []).find((p) => p.id === chat.page)?.title : undefined,
  );
  const name = chat?.name || t("pagechat.modeAny");
  const busy = useStore((s) => s.chatBusy);
  useEffect(() => {
    if (flow && chat === undefined) void loadPageChat(flow);
  }, [flow]);
  if (!c || !flow) return null;
  return (
    <div className="chat-mode">
      <span className="chat-chip chat-mode-chip">
        <span className="chat-chip-text" title={page ? t("pagechat.modeOf", { page }) : undefined}>
          {name}
        </span>
        <button
          type="button"
          className="chat-chip-x"
          disabled={busy}
          onPointerDown={keepFocus}
          onClick={() => void leavePageChat(c.id)}
          title={t("pagechat.leave")}
          aria-label={t("pagechat.leave")}
        >
          <X size={12} strokeWidth={2} />
        </button>
      </span>
    </div>
  );
}

/**
 * The model this conversation plans with (AU-242): «El de la cuenta» and the models that answer as «Agente», no tags
 * (in the chat a model is chosen), then those of the owner's own Claude plan, where it is on (D-126). It ends in
 * «Añadir modelo», which opens Ajustes → Modelos, only where «Modelos» can be changed: a personal device that is not
 * the phone (AU-243).
 */
function ModelChip() {
  const t = useStore((s) => s.t);
  const choices = useStore((s) => s.modelChoices.agent);
  const chosen = useStore(
    (s) => s.conversations?.find((c) => c.id === s.conversationId)?.model ?? "",
  );
  const busy = useStore((s) => s.chatBusy);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  // Esc, the phone's Back or a press outside closes the menu and nothing else (task 222, problem 260).
  useBackLayer(open);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      setOpen(false);
      box.current?.querySelector<HTMLElement>(".chat-model-btn")?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  if (!choices) return null;
  const o = modelOptions(choices, chosen, { tags: false });
  // The account's, when the conversation chose nothing or chose what is no longer offered.
  const current = o.models.find((m) => m.value === chosen);
  const own = o.account;
  if (!own && !o.models.length) return null;
  const more = choices.personal && !phoneLayout();
  return (
    <div className="chat-model" ref={box}>
      <button
        type="button"
        className="chat-model-btn"
        disabled={busy}
        aria-expanded={open}
        title={t("chat.model")}
        onClick={() => setOpen(!open)}
      >
        <span>
          {current
            ? current.plan
              ? t("chat.modelPlanChip", { model: current.name })
              : current.name
            : (own ?? t("chat.model"))}
        </span>
        <ChevronDown size={12} strokeWidth={1.8} />
      </button>
      {open && (
        <div className="chat-model-menu" role="menu">
          <button
            type="button"
            role="menuitemradio"
            aria-checked={!current}
            onClick={() => {
              void chooseModel("");
              setOpen(false);
            }}
          >
            <span>{own ?? t("models.noModel")}</span>
            <span className="muted small">{t("chat.modelAccount")}</span>
            {!current && <Check size={13} strokeWidth={2} />}
          </button>
          {o.models.map((m) => (
            <button
              key={m.value}
              type="button"
              role="menuitemradio"
              aria-checked={m === current}
              onClick={() => {
                void chooseModel(m.value);
                setOpen(false);
              }}
            >
              <span>{m.name}</span>
              {m.plan && <span className="muted small">{t("chat.modelPlan")}</span>}
              {m === current && <Check size={13} strokeWidth={2} />}
            </button>
          ))}
          {more && (
            <button
              type="button"
              className="chat-model-more"
              onClick={() => {
                setOpen(false);
                openSettings(true, "models");
              }}
            >
              {t("chat.modelMore")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** What a step is, in the owner's words: its tool's own title, or the kind of step. */
function stepText(t: T, s: LiveStep): string {
  if (s.op === "read") {
    const kind = s.what.replace(/^read:/, "");
    return t(`chat.step.read.${kind}`) === `chat.step.read.${kind}`
      ? t("chat.step.read")
      : t(`chat.step.read.${kind}`);
  }
  if (s.op === "ask") return t("chat.step.ask");
  return (s.words && wordsText(t, s.words)) || s.what;
}

/**
 * A call in the owner's words (docs/conversacion.md §3.5): what it does and on what, by the names he gave things
 * («Buscando «pan» en Tareas»). A tool the app does not word (an extension's) keeps its own title.
 */
function wordsText(t: T, w: StepWords): string | null {
  const a = w.args;
  // A checkbox's value in words («Hecha: no»), not as the code writes it.
  const said = (x: string) => (x === "true" ? t("chat.w.yes") : x === "false" ? t("chat.w.no") : x);
  const where =
    (a.field && a.contains
      ? t("chat.w.contains", { field: a.field, value: a.contains })
      : a.field && a.equals
        ? t("chat.w.where", { field: a.field, value: said(a.equals) })
        : "") + (a.where ? t("chat.w.by", { fields: a.where }) : "");
  const dayIn = (x: string) =>
    dayText(x === "today" ? today() : x, useStore.getState().settings.language) || x;
  switch (w.tool) {
    case "entities.query":
      return a.type ? t("chat.w.query", { type: a.type }) + where : null;
    case "entities.search":
      return a.text
        ? a.type
          ? t("chat.w.searchIn", { text: a.text, type: a.type })
          : t("chat.w.search", { text: a.text })
        : null;
    case "entities.get":
      return a.id ? t("chat.w.get", { title: a.id }) : null;
    case "entities.aggregate":
      if (!a.type) return null;
      return (
        (a.op === "sum" && a.of
          ? t("chat.w.sum", { field: a.of, type: a.type })
          : t("chat.w.count", { type: a.type })) + where
      );
    case "entities.dated":
      return !a.from
        ? null
        : !a.to || a.to === a.from
          ? t("chat.w.day", { day: dayIn(a.from) })
          : t("chat.w.days", { from: dayIn(a.from), to: dayIn(a.to) });
    case "entities.changes":
      return t("chat.w.changes");
    case "pages.read":
      return a.page ? t("chat.w.page", { title: a.page }) : null;
    case "entities.create":
      return a.type
        ? a.title
          ? t("chat.w.createTitled", { title: a.title, type: a.type })
          : t("chat.w.create", { type: a.type })
        : null;
    case "entities.update":
      return a.id ? t("chat.w.update", { title: a.id }) : null;
    case "entities.append":
      return a.id ? t("chat.w.append", { title: a.id }) : null;
    case "entities.delete":
      return a.id ? t("chat.w.delete", { title: a.id }) : null;
    case "schema.describe":
      return t("chat.w.schema");
    case "schema.create_type":
      return a.name ? t("chat.w.createType", { name: a.name }) : null;
    case "schema.add_field":
      return a.name && a.type ? t("chat.w.addField", { name: a.name, type: a.type }) : null;
    case "memory.save":
      return t("chat.w.remember");
    case "notify":
      return t("chat.w.notify");
    // Boni over the screen (F9): what it does there, said while it acts.
    case "screen.open":
      return a.collection || a.record
        ? t("chat.w.open", { what: a.collection ?? a.record ?? "" })
        : a.place
          ? t("chat.w.open", { what: t(`chat.place.${a.place}`) })
          : a.run
            ? t("chat.w.openRun")
            : t("chat.w.openFlow");
    case "screen.filter":
      return a.collection ? t("chat.w.filter", { type: a.collection }) : null;
    case "screen.highlight":
      return t("chat.w.highlight");
    case "screen.scroll":
      return t("chat.w.scroll");
    case "screen.draft_view":
      return a.collection ? t("chat.w.draftView", { type: a.collection }) : null;
    case "views.list":
      return t("chat.w.views");
    case "calendar.free":
      return t("chat.w.free");
    case "server.failures":
      return t("chat.w.failures");
    case "web.search":
      return t("chat.w.web");
    case "web.read":
      return t("chat.w.webPage");
    case "money.month":
    case "money.bring":
    case "money.line":
    case "money.settle":
    case "money.close":
      return t(`chat.w.${w.tool}`);
    default:
      return null;
  }
}

/** What a step found, after it: how many, or its number in the owner's locale. */
function StepFound({ s }: { s: LiveStep }) {
  const t = useStore((x) => x.t);
  const lang = useStore((x) => x.settings.language);
  if (s.n !== undefined)
    return (
      <span className="step-found">
        {" · "}
        {t("chat.w.n", { n: number(s.n, 0, localeOf(lang)) })}
      </span>
    );
  if (s.value !== undefined)
    return (
      <span className="step-found">
        {" · "}
        {maybeYear(s.value) ? s.value : number(s.value, 2, localeOf(lang))}
      </span>
    );
  return null;
}

/** A turn's steps: as they happen (the one going on with its animation), then folded once it answered. */
function Steps({
  steps,
  thinking,
  going,
}: {
  steps: LiveStep[];
  thinking: boolean;
  going: boolean;
}) {
  const t = useStore((s) => s.t);
  const [open, setOpen] = useState(false);
  if (!going && !steps.length) return null;
  if (!going)
    return (
      <div className="turn-steps folded">
        <button
          type="button"
          className="link-btn"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t("chat.steps", { n: steps.length })}
          <ChevronDown size={12} strokeWidth={1.8} />
        </button>
        {open && (
          <ol>
            {steps.map((s) => (
              <li key={s.id} className="done">
                <Check size={12} strokeWidth={2.2} />
                <ActionIcon name={s.words?.icon} size={12} />
                <span>
                  {stepText(t, s)}
                  <StepFound s={s} />
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  return (
    <div className="turn-steps" aria-live="polite">
      <ol>
        {steps.map((s) => (
          <li key={s.id} className={s.done ? "done" : "going"}>
            {s.done ? (
              <Check size={12} strokeWidth={2.2} />
            ) : (
              <span className="step-dot" aria-hidden="true" />
            )}
            <ActionIcon name={s.words?.icon} size={12} />
            <span>
              {stepText(t, s)}
              {s.done && <StepFound s={s} />}
            </span>
          </li>
        ))}
        {thinking && (
          <li className="going">
            <span className="step-dot" aria-hidden="true" />
            {t("chat.planning")}
          </li>
        )}
      </ol>
    </div>
  );
}

/** Whether a turn ended with nothing but its failure (not one he stopped, nor a question he answered in words). */
const failedTurn = (e: ChatEntry) =>
  !!e.error ||
  (e.result?.status === "stopped" &&
    !!e.result.error &&
    e.result.error !== "answered-in-words" &&
    !e.result.error.startsWith("stopped-by-"));
/** Whether trying a failed turn again may work: not when the model's key has no credit, until that changes (task 220). */
const mayWork = (e: ChatEntry) => {
  const code = e.result?.error;
  return failedTurn(e) && !(code?.startsWith("model-") && !modelSilent(code));
};
/**
 * The turns, without the failures that were tried again at once with the same words: only the last try is shown. One
 * that changed something and was not taken back stays, with its «Deshacer lo que hizo».
 */
const turnsShown = (chat: ChatEntry[]) =>
  chat.filter(
    (e, i) => !(failedTurn(e) && !e.result?.changed && chat[i + 1]?.request === e.request),
  );
/** What a button or a flow ran is said as «its name»: tried again where it is, never as a message with its name. */
const RAN = /^«[^»]*»$/;

/** The messages that wait for the turn going on, each its own, with the way to take one back to the bar. */
function Waiting() {
  const t = useStore((s) => s.t);
  const open = useStore((s) => s.conversationId);
  const all = useStore((s) => s.chatQueue);
  return all
    .filter((q) => q.conversation === open)
    .map((q) => (
      <div key={q.id} className="turn turn-waiting">
        <div className="turn-request-row">
          <span className="turn-state">{t("chat.waits")}</span>
          <button
            type="button"
            className="icon-btn"
            title={t("chat.unwait")}
            aria-label={`${t("chat.unwait")}: ${q.request.slice(0, 80)}`}
            onClick={() => unqueue(q.id)}
          >
            <X size={13} strokeWidth={1.8} />
          </button>
          <div className="turn-request">{q.request}</div>
        </div>
      </div>
    ));
}

function Turn({ entry, last }: { entry: ChatEntry; last: boolean }) {
  const t = useStore((s) => s.t);
  const live = useStore((s) => (s.live?.entry === entry.id ? s.live : null));
  const busy = useStore((s) => s.chatBusy);
  const r = entry.result;
  // Editing the message to correct it (§3.1): its text, and the state word when the correction could not go.
  const [edit, setEdit] = useKept<{ text: string; state: string | null } | null>("edit", null);
  const canEdit = !!r?.run && !entry.corrected && !live;
  const editing = edit && edit.text !== entry.request ? edit.text : "";
  useEffect(() => {
    writingInCard(entry.id, `edit:${entry.id}`, editing);
    return () => writingInCard(entry.id, `edit:${entry.id}`, "");
  }, [entry.id, editing]);
  // What this turn proposed that is answered here too: its automations (AU-140), inert until «Abrir borrador», and what
  // it would remember («¿Lo recuerdo?», task 157), and the answer to a mail (D-146).
  const inbox = useStore((s) => s.inbox);
  const proposed = useMemo(
    () =>
      r?.run
        ? inbox.filter((p) =>
            // The same words asked in an earlier turn and still waiting are this turn's question too.
            p.tool === MEMORY
              ? p.run === r.run || r.proposals.includes(p.id)
              : (p.automation || p.reply) && p.run === r.run,
          )
        : [],
    [inbox, r?.run, r?.proposals],
  );
  // «Guardar como automatización» (AU-143): what this turn did, as a draft the canvas opens; the words of a refusal.
  const [saving, setSaving] = useState<{ busy: boolean; state: string | null }>({
    busy: false,
    state: null,
  });
  const saveAsAutomation = (run: string) => {
    setSaving({ busy: true, state: null });
    const name = (entry.request.split("\n")[0] ?? "").trim().slice(0, 80);
    void saveTurnAsAutomation(run, name).then((state) => setSaving({ busy: false, state }));
  };
  return (
    <div className="turn" data-turn={entry.id}>
      {/* What was pointed at for this message (I-33): its chips, as they were sent, painted as text. */}
      {entry.pointed && entry.pointed.length > 0 && (
        <ul className="chat-pointed turn-pointed" aria-label={t("point.sent")}>
          {entry.pointed.map((p) => (
            <li key={pointKey(p.ref)} className="chat-chip sent">
              <span className="chat-chip-text">{p.title}</span>
            </li>
          ))}
        </ul>
      )}
      {edit ? (
        <form
          className="turn-edit"
          onSubmit={(e) => {
            e.preventDefault();
            const text = edit.text.trim();
            if (!text || busy || overMessage(text) || text === entry.request) return;
            void correctTurn(entry.id, text).then((failed) => {
              if (failed === "cannot-undo") setEdit({ text, state: t("chat.cannotUndo") });
              else if (failed === "busy") setEdit({ text, state: t("chat.busyNow") });
              else if (failed === "corrected") setEdit({ text, state: t("chat.corrected") });
              else setEdit(null);
            });
          }}
        >
          <textarea
            className="input"
            value={edit.text}
            aria-invalid={overMessage(edit.text) || undefined}
            rows={Math.min(8, Math.max(2, edit.text.split("\n").length))}
            aria-label={t("chat.edit")}
            ref={(el) => focusAtEnd(el, { preventScroll: true })}
            onChange={(e) => setEdit({ text: e.target.value, state: null })}
            onKeyDown={(e) => {
              if (e.key === "Escape") setEdit(null);
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="turn-edit-actions">
            {edit.state && (
              <span className="turn-state" role="status">
                {edit.state}
              </span>
            )}
            <span className="spacer" />
            <OverLimit text={edit.text} />
            <button type="button" className="btn ghost small" onClick={() => setEdit(null)}>
              {t("chat.editCancel")}
            </button>
            <button
              type="submit"
              className="btn primary small"
              disabled={
                busy ||
                !edit.text.trim() ||
                overMessage(edit.text) ||
                edit.text.trim() === entry.request
              }
            >
              {t("chat.send")}
            </button>
          </div>
        </form>
      ) : (
        <div className="turn-request-row">
          {entry.corrected && <span className="turn-state">{t("chat.corrected")}</span>}
          {canEdit && (
            <button
              type="button"
              className="icon-btn turn-edit-btn"
              // What the planner asks for with «antes te he dicho X, pero es Y» (C1): the same undo of this turn.
              data-boni-action="turns.undo"
              title={t("chat.edit")}
              aria-label={t("chat.edit")}
              disabled={busy}
              onClick={() => setEdit({ text: entry.request, state: null })}
            >
              <Pencil size={13} strokeWidth={1.8} />
            </button>
          )}
          <div className="turn-request">{entry.request}</div>
        </div>
      )}
      <div className="turn-answer">
        {!live && <Steps steps={entry.steps ?? []} thinking={false} going={false} />}
        {r?.replies.map((reply, i) => (
          <ReplyView key={i} reply={reply} />
        ))}
        {r?.pending?.kind === "ask" && (
          <AskBox
            key={r.pending.id}
            entryId={entry.id}
            pending={r.pending}
            state={r.status === "waiting" ? r.error : null}
          />
        )}
        {r?.pending?.kind === "confirm" && (
          <ConfirmCard
            key={r.pending.id}
            entryId={entry.id}
            view={r.pending.view}
            state={r.status === "waiting" ? r.error : null}
          />
        )}
        {/* It waits, and for no answer of his: an hour or another automation (AU-112, AU-119). Its answer comes here. */}
        {r?.status === "waiting" && !r.pending && !live && (
          <p className="turn-stopped">{t(entry.working ? "chat.thinking" : "chat.runWaits")}</p>
        )}
        {/* That it found nothing is its answer, and reads as one, also aloud (D-161). */}
        {r?.notices
          .filter((n) => NOTHING.has(n.code))
          .map((n) => (
            <p key={n.code} className="reply-text">
              {t(`notice.${n.code}`)}
            </p>
          ))}
        {r && <Notices t={t} result={r} />}
        {!live && <Aloud entry={entry} />}
        {/* Done with nothing to say, as an automation that answers nothing (AU-142): never an empty turn. */}
        {!live &&
          r?.status === "done" &&
          !r.replies.length &&
          !r.notices.length &&
          !r.proposals.length && <p className="turn-stopped">{t("chat.doneSilent")}</p>}
        {r?.status === "stopped" &&
          r.error &&
          // Answered in his words (§3.4): the question stays as text, and his words are the turn below.
          r.error !== "answered-in-words" &&
          (r.error.startsWith("stopped-by-") || r.error === "not-saved" ? (
            <p className="turn-stopped">
              {r.error === "not-saved" ? t("agent.error.notSaved") : t("chat.stopped")}
            </p>
          ) : (
            <p className="turn-error">{agentErrorText(t, r.error)}</p>
          ))}
        {entry.error && <p className="turn-error">{entry.error}</p>}
        {/* One that never arrived may have another device's messages under it. */}
        {(last || !r) &&
          !live &&
          !entry.corrected &&
          mayWork(entry) &&
          !RAN.test(entry.request) && (
            <button
              type="button"
              className="btn small turn-retry"
              disabled={busy}
              onClick={() => void retryTurn(entry.id)}
            >
              {t("chat.retry")}
            </button>
          )}
        {r?.run &&
          (r.status === "done" ? r.changed !== false : r.status === "stopped" && r.changed) &&
          !entry.corrected && (
            <button
              type="button"
              className="link-btn turn-undo"
              onClick={() => void undoRun(r.run)}
            >
              <Undo2 size={13} strokeWidth={1.8} />
              {t("chat.undo")}
            </button>
          )}
        {proposed.map((p) => (
          <ProposalCard key={p.id} p={p} />
        ))}
        {r?.run && r.status === "done" && !entry.corrected && !live && (
          <button
            type="button"
            className="link-btn turn-save-automation"
            data-boni-action="automations.create"
            disabled={saving.busy}
            onClick={() => saveAsAutomation(r.run)}
          >
            <Workflow size={13} strokeWidth={1.8} />
            {t("chat.saveAsAutomation")}
          </button>
        )}
        {saving.state && (
          <p className="turn-error" role="status">
            {saving.state}
          </p>
        )}
        {r?.run && (
          <button type="button" className="link-btn turn-trace" onClick={() => showRun(r.run)}>
            {t("log.trace")}
          </button>
        )}
      </div>
      {/* The part still going (3.5): its steps and what it said so far; the answer above fills when it ends. */}
      {live && (
        <div className="turn-live">
          <Steps steps={live.steps} thinking={live.thinking} going />
          {live.replies.map((reply, i) => (
            <ReplyView key={i} reply={reply} />
          ))}
          {live.text && <p className="reply-text">{live.text}</p>}
        </div>
      )}
    </div>
  );
}

/** The notices that stand for an answer that was not said. */
const NOTHING: ReadonlySet<string> = new Set([
  "nothing-found",
  "part-not-found",
  "nothing-to-do",
  "stopped-there",
]);

function Notices({ t, result }: { t: T; result: NonNullable<ChatEntry["result"]> }) {
  const shown = result.notices.filter((n) => n.code !== "denied" && !NOTHING.has(n.code));
  const others = result.instead ?? [];
  if (!shown.length && !others.length) return null;
  return (
    <ul className="turn-notices">
      {/* Another model than the chosen one answered, and why (task 133). */}
      {others.map((x) => {
        const [model, of] = standInNames(x.model, x.of);
        return (
          <li key={`${x.model} ${x.of}`}>
            {t("turn.instead", { model, of, why: refusedWhy(t, x.why) })}
          </li>
        );
      })}
      {shown.map((n, i) => (
        <li key={i}>
          {n.code === "proposals" ? (
            <button type="button" className="link-btn" onClick={showInbox}>
              {t("notice.proposals", { n: n.n ?? 1 })}
            </button>
          ) : n.in?.length ? (
            <Where code={n.code} names={n.in} left={(n.n ?? 0) - n.in.length} />
          ) : (
            t(`notice.${n.code}`)
          )}
        </li>
      ))}
    </ul>
  );
}

/** Where the turn put what he said, when its answer does not say it (D-128): by the names he gave, as plain text. */
function Where({ code, names, left }: { code: string; names: string[]; left: number }) {
  const t = useStore((s) => s.t);
  const said = names.map((n) => t("notice.where.name", { name: n })).join(", ");
  return (
    <>
      {t(`notice.${code}`, {
        where: left > 0 ? t("notice.where.more", { where: said, n: left }) : said,
      })}
    </>
  );
}

/**
 * A value as text, with a mark when it came from outside (an e-mail, a page) or from a model; `plain` when the block
 * around it already carries the mark (a list, a table or a chart of outside values: once, not on every cell); `year`:
 * whether its number is known to be a year, or not to be (core/years.ts).
 */
export function ValueText({
  p,
  plain = false,
  year = null,
}: {
  p: Painted;
  plain?: boolean;
  year?: boolean | null;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  if (isProposal(p)) return <span className="val-proposal">{t("chat.inInbox")}</span>;
  const integrity = lowest(p);
  const cls =
    integrity === "external" && !plain ? "val-ext" : integrity === "model" ? "val-model" : "val";
  return (
    <span className={cls} title={integrity === "external" ? t("chat.fromOutside") : undefined}>
      {textOf(p, (v) => valueText(v, lang, year))}
    </span>
  );
}

/**
 * A number that is a name (a chart's label, a group's heading, an option to choose: a year) is written as it is, «2026»
 * (AU-222).
 */
export const labelOf = (p: Painted): Painted =>
  p.t === "v" && typeof p.value === "number" ? { ...p, value: String(p.value) } : p;

/** A figure as a table's foot writes it («1.234,5», two decimals at most), a year as it is; the rest, as `ValueText`. */
function NumberText({
  p,
  plain = false,
  year = null,
}: {
  p: Painted;
  plain?: boolean;
  year?: boolean | null;
}) {
  const lang = useStore((s) => s.settings.language);
  if (p.t === "v" && typeof p.value === "number")
    return (
      <span className={lowest(p) === "external" && !plain ? "val-ext" : "val"}>
        {(year ?? maybeYear(p.value)) ? p.value : number(p.value, 2, localeOf(lang))}
      </span>
    );
  return <ValueText p={p} plain={plain} year={year} />;
}

const fieldsOf = (spec: Painted | undefined): string[] | null => {
  if (!spec) return null;
  const v = textOf(spec);
  return v
    ? v
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : null;
};

const HIDDEN_FIELDS = new Set(["id", "type"]);
/** The fields of a record a block shows: the given ones, or all but its id and type. */
const shownFields = (fields: string[] | null, rec: Record<string, Painted>) =>
  fields ?? Object.keys(rec).filter((k) => !HIDDEN_FIELDS.has(k));
/** The painted leaves a block shows of its items: the shown fields of a record, or the value itself. */
const shownLeaves = (items: Painted[], fields: string[] | null): Painted[] =>
  items.flatMap((p) =>
    p.t === "rec"
      ? shownFields(fields, p.fields).flatMap((f) => (p.fields[f] ? [p.fields[f] as Painted] : []))
      : p.t === "list"
        ? shownLeaves(p.items, fields)
        : [p],
  );
/** Whether every shown value of a block came from outside: then the block carries the mark once (decided 2026-11-02). */
const allOutside = (items: Painted[], fields: string[] | null = null) => {
  const leaves = shownLeaves(items, fields);
  return leaves.length > 0 && leaves.every((l) => lowest(l) === "external");
};

const TRUSTED = new Set(["own", "imported", "user"]);
/** The record an item points to: its id and type as the code wrote them (a model's or outside text never opens anything). */
function recordOf(item: Painted): { type: string; id: string } | null {
  if (item.t !== "rec") return null;
  const id = item.fields.id;
  const type = item.fields.type;
  if (id?.t !== "v" || type?.t !== "v") return null;
  if (typeof id.value !== "string" || typeof type.value !== "string") return null;
  if (!TRUSTED.has(id.integrity) || !TRUSTED.has(type.integrity)) return null;
  return { type: type.value, id: id.value };
}

/** Of each field of a list's or a table's records, whether its numbers are years: worked out once for the whole column. */
function yearsOf(items: Painted[], types: readonly DataType[] | null) {
  const at = items.map(recordOf).find((x) => x !== null)?.type;
  const type = types?.find((x) => at !== undefined && (x.key === at || x.id === at));
  const known = new Map<string, boolean | null>();
  return (f: string): boolean | null => {
    if (!known.has(f)) known.set(f, yearColumn(items, f, type));
    return known.get(f) ?? null;
  };
}

/**
 * A list item: its shown fields as text, « · » between them (not the group's); one that points to a record gets a
 * small ↗ button after its text that opens it (decided 2026-11-02: not the whole line as a link), and a mail also one
 * that proposes its tasks to the inbox (task 30).
 */
function ListItem({
  item,
  fields,
  group,
  plain,
  yearOf,
}: {
  item: Painted;
  fields: string[] | null;
  group: string;
  plain: boolean;
  yearOf: (field: string) => boolean | null;
}) {
  const t = useStore((s) => s.t);
  const at = recordOf(item);
  const mail = useStore((s) =>
    at
      ? !!s.dataTypes?.some(
          (x) => (x.key === at.type || x.id === at.type || x.name === at.type) && x.view === "mail",
        )
      : false,
  );
  const [proposing, setProposing] = useState(false);
  const body =
    item.t === "rec" ? (
      shownFields(fields, item.fields)
        .filter((f) => f !== group && item.fields[f])
        .map((f, i) => (
          <span key={f}>
            {i > 0 && <span className="reply-sep"> · </span>}
            <ValueText p={item.fields[f] as Painted} plain={plain} year={yearOf(f)} />
          </span>
        ))
    ) : (
      <ValueText p={item} plain={plain} />
    );
  return (
    <li>
      {body}
      {at && (
        <button
          type="button"
          className="reply-open"
          title={t("chat.openRecord")}
          aria-label={t("chat.openRecord")}
          onClick={() => void openRecord(at.type, at.id)}
        >
          <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
      {at && mail && (
        <button
          type="button"
          className="reply-open"
          data-boni-action="connectors.mail_propose"
          title={t("chat.proposeTask")}
          aria-label={t("chat.proposeTask")}
          aria-busy={proposing}
          disabled={proposing}
          onClick={() => {
            setProposing(true);
            void proposeFromMail(at.id).finally(() => setProposing(false));
          }}
        >
          {proposing ? (
            <span className="spinner" aria-hidden="true" />
          ) : (
            <ListPlus size={13} strokeWidth={2} aria-hidden="true" />
          )}
        </button>
      )}
    </li>
  );
}

/**
 * A figure of the answer that a block's numbers gave (D-08, docs/sistema.md §4.6 point 7): a click opens its page
 * and the rows it is, counted with the page's values it was read with.
 */
function FigureRows({ of, children }: { of: RowsOf; children: ReactNode }) {
  const t = useStore((s) => s.t);
  return (
    <button
      type="button"
      className="reply-figure-rows"
      title={t("chat.rows")}
      onClick={() => void openRowsOf(of)}
    >
      {children}
    </button>
  );
}

/**
 * What the internet answered (D-121): what was asked, the answer as plain words from outside, and its pages. A page opens
 * outside, by a tap of his only; its site is said by the code, from the address, never by the page.
 */
function WebReply({ reply }: { reply: Reply }) {
  const t = useStore((s) => s.t);
  const { query, answer, sources } = reply.data;
  const pages = (sources?.t === "list" ? sources.items : []).flatMap((s) => {
    const url = s.t === "rec" && s.fields.url ? textOf(s.fields.url) : "";
    const site = siteOf(url);
    return site
      ? [{ url, site, title: (s.t === "rec" && s.fields.title && textOf(s.fields.title)) || site }]
      : [];
  });
  return (
    <div className="reply-web" data-boni-action="web.search">
      <div className="reply-caption">
        {t("chat.web.asked", { query: query ? textOf(query) : "" })}
      </div>
      <p className="reply-text reply-ext" title={t("chat.fromOutside")}>
        {answer ? textOf(answer) : ""}
      </p>
      <ul aria-label={t("chat.web.pages")}>
        {pages.map((p) => (
          <li key={p.url}>
            <button
              type="button"
              className="link-btn"
              title={p.url}
              onClick={() => void openUrl(p.url)}
            >
              {p.title}
            </button>
            {p.title !== p.site && <span className="muted small">{p.site}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The web page Boni read (D-154): its title, as plain words from outside, and its site, said by the code from the address.
 * What it says is the reply after it, written by who read it.
 */
function PageReply({ reply }: { reply: Reply }) {
  const t = useStore((s) => s.t);
  const { address, title, whole } = reply.data;
  const url = address ? textOf(address) : "";
  const site = siteOf(url);
  if (!site) return null;
  const name = (title && textOf(title)) || site;
  return (
    <div className="reply-web" data-boni-action="web.read">
      <div className="reply-caption">{t("chat.page.read")}</div>
      <button type="button" className="link-btn" title={url} onClick={() => void openUrl(url)}>
        {name}
      </button>
      {name !== site && <span className="muted small"> {site}</span>}
      {whole?.t === "v" && whole.value === false && (
        <p className="muted small">{t("chat.page.start")}</p>
      )}
    </div>
  );
}

function ReplyView({ reply }: { reply: Reply }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const dataTypes = useStore((s) => s.dataTypes);
  const d = reply.data;
  const caption = d.caption ? <div className="reply-caption">{textOf(d.caption)}</div> : null;
  switch (reply.component) {
    case "text": {
      const template = d.template ? textOf(d.template) : "";
      const slots = { a: d.a, b: d.b, c: d.c, d: d.d };
      // A slot that is a block's figure lists its rows on a click (D-08): which one, by what it holds.
      const slotKey = (p: Painted) =>
        (Object.keys(slots) as (keyof typeof slots)[]).find((k) => slots[k] === p);
      const filled = fillTemplate(template, slots);
      const words = (
        <p className="reply-text">
          {filled.map((part, i, parts) => {
            if ("text" in part) return <span key={i}>{part.text}</span>;
            const k = slotKey(part.slot);
            const of = k ? reply.rows?.[k] : undefined;
            const [last, next] = [parts[i - 1], parts[i + 1]];
            const year = yearInText(part.slot, {
              before: last && "text" in last ? last.text : "",
              after: next && "text" in next ? next.text : "",
              counted: Boolean(of),
            });
            return of ? (
              <FigureRows key={i} of={of}>
                <ValueText p={part.slot} year={year} />
              </FigureRows>
            ) : (
              <ValueText key={i} p={part.slot} year={year} />
            );
          })}
        </p>
      );
      // Only a value, and there is none («calendar.free» with nothing to tell him apart): nothing to show.
      if (filled.length && filled.every((x) => !("text" in x ? x.text : textOf(x.slot)).trim()))
        return null;
      // A text he is to send himself (DT-55): apart from what Boni says, with its buttons.
      if (d.copy?.t !== "v" || d.copy.value !== true) return words;
      return (
        <div className="reply-send">
          {words}
          <div className="reply-send-ways">
            <SendText
              small
              text={filled.map((x) => ("text" in x ? x.text : textOf(x.slot))).join("")}
            />
          </div>
        </div>
      );
    }
    case "number": {
      const year = d.value
        ? yearFigure(d.value, {
            unit: d.unit && textOf(d.unit),
            title: d.caption && textOf(d.caption),
            counted: Boolean(reply.rows?.value),
          })
        : null;
      return (
        <div className="reply-number">
          {caption}
          <span className="reply-figure">
            {d.value && reply.rows?.value ? (
              <FigureRows of={reply.rows.value}>
                <NumberText p={d.value} year={year} />
              </FigureRows>
            ) : d.value ? (
              <NumberText p={d.value} year={year} />
            ) : (
              "—"
            )}
            {d.unit ? <span className="reply-unit"> {textOf(d.unit)}</span> : null}
          </span>
        </div>
      );
    }
    case "list": {
      const items = d.items?.t === "list" ? d.items.items : d.items ? [d.items] : [];
      const group = d.group ? textOf(d.group) : "";
      const fields = fieldsOf(d.fields);
      const outside = allOutside(items, fields);
      const yearOf = yearsOf(items, dataTypes);
      // One section per value of the group field, in the items' order (what came first matters most).
      const sections: { key: string; items: Painted[] }[] = [];
      for (const item of items) {
        const g = group && item.t === "rec" ? item.fields[group] : undefined;
        const key = g ? textOf(labelOf(g), (x) => valueText(x, lang)) : "";
        const s = sections.find((x) => x.key === key);
        if (s) s.items.push(item);
        else sections.push({ key, items: [item] });
      }
      return (
        <div
          className={`reply-list${outside ? " reply-ext" : ""}`}
          title={outside ? t("chat.fromOutside") : undefined}
        >
          {caption}
          {sections.map((s, si) => (
            <div key={si} className="reply-section">
              {s.key && (
                <div className="reply-group">
                  {s.key} · {s.items.length}
                </div>
              )}
              <ul>
                {s.items.map((item, i) => (
                  <ListItem
                    key={i}
                    item={item}
                    fields={fields}
                    group={group}
                    plain={outside}
                    yearOf={yearOf}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    }
    case "open": {
      // What Boni opened on the screen (F9), said in the code's words: the opening itself happened once, when the
      // turn came (`screenActs`), never when the conversation is read again; what it may not open, unsaid.
      const target = openTarget(reply, dataTypes);
      const what = !target
        ? null
        : target.kind === "place"
          ? t(`chat.place.${target.place}`)
          : target.kind === "collection"
            ? target.type.name
            : target.kind === "run"
              ? t("chat.aRun")
              : target.kind === "automation"
                ? t("chat.aFlow")
                : (target.title ?? t("inbox.element"));
      return what ? (
        <p className="reply-opened">
          {t(target?.map ? "chat.openedMap" : "chat.opened", { what })}
          {caption}
        </p>
      ) : null;
    }
    case "filter": {
      // A collection Boni opened filtered (F9): said, never saved; the bar over it takes it away or keeps it.
      const f = filterOf(reply, dataTypes);
      return f ? (
        <p className="reply-opened">
          {t("chat.filtered", { what: f.type.name })}
          {caption}
        </p>
      ) : null;
    }
    case "draft_view":
      return <DraftView reply={reply} caption={caption} />;
    case "highlight":
    case "scroll": {
      // What Boni lit or brought into view (F9), by name, with «Ver» to light it again (the same action).
      const keys = litKeys(reply);
      if (!keys.length) return null;
      const names = litNames(reply);
      const what =
        names.length > 3
          ? t("chat.litMore", { what: names.slice(0, 3).join(", "), n: names.length - 3 })
          : names.join(", ") || t("chat.litThings", { n: keys.length });
      const scroll = reply.component === "scroll";
      return (
        <p className="reply-opened">
          {t(scroll ? "chat.scrolled" : "chat.lit", { what })}{" "}
          {/* The action by its name, each its own (the parity test reads them literally). */}
          {scroll ? (
            <button
              type="button"
              className="link-btn small"
              data-boni-action="screen.scroll"
              onClick={() => lightKeys(keys, true)}
            >
              {t("chat.litAgain")}
            </button>
          ) : (
            <button
              type="button"
              className="link-btn small"
              data-boni-action="screen.highlight"
              onClick={() => lightKeys(keys)}
            >
              {t("chat.litAgain")}
            </button>
          )}
          {caption}
        </p>
      );
    }
    case "web":
      return <WebReply reply={reply} />;
    case "page":
      return <PageReply reply={reply} />;
    case "asked":
      // A question of the turn, answered (§3.4, rule 3): it stays as text, with what the owner chose; answered in his own
      // words, those are the turn after it.
      return (
        <div className="reply-asked">
          {d.prompt ? (
            <span className="muted">
              <ValueText p={d.prompt} />
            </span>
          ) : null}
          {d.answer ? (
            <span className="reply-asked-answer">
              <AskedAnswer answer={d.answer} control={d.control} />
            </span>
          ) : null}
        </div>
      );
    case "run": {
      // A run drawn in the conversation, with «Ampliar» to the map (task 92): only one a tool gave (the code's own
      // value, I-29), never a model's word nor text from outside.
      const id =
        d.run?.t === "v" && d.run.integrity === "own" && typeof d.run.value === "string"
          ? d.run.value
          : null;
      return id ? <RunPath run={id} caption={caption} /> : null;
    }
    case "chart": {
      const outside = allOutside([d.labels, d.values].filter((x): x is Painted => Boolean(x)));
      return (
        <div
          className={`reply-chart${outside ? " reply-ext" : ""}`}
          title={outside ? t("chat.fromOutside") : undefined}
        >
          {caption}
          <ReplyChart d={d} plain={outside} />
        </div>
      );
    }
    case "table": {
      const rows = d.rows?.t === "list" ? d.rows.items : [];
      const first = rows.find((r) => r.t === "rec");
      const fields =
        fieldsOf(d.fields) ??
        (first?.t === "rec"
          ? Object.keys(first.fields).filter((k) => k !== "id" && k !== "type")
          : []);
      const outside = allOutside(rows);
      const yearOf = yearsOf(rows, dataTypes);
      return (
        <div
          className={`reply-table${outside ? " reply-ext" : ""}`}
          title={outside ? t("chat.fromOutside") : undefined}
        >
          {caption}
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  {fields.map((f) => (
                    <th key={f}>{f}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {r.t === "rec" ? (
                      fields.map((f) => (
                        <td key={f}>
                          {r.fields[f] ? (
                            <ValueText
                              p={r.fields[f] as Painted}
                              plain={outside}
                              year={yearOf(f)}
                            />
                          ) : null}
                        </td>
                      ))
                    ) : (
                      <td colSpan={Math.max(1, fields.length)}>
                        <ValueText p={r} plain={outside} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }
  }
}

/**
 * What the owner answered, as text (§3.4, rule 3): yes or no, «Guardar» or «Descartar», «Ninguna» for no box ticked, and
 * anything else as its value reads (a day in his language, a file by its name, several joined).
 */
function AskedAnswer({ answer, control }: { answer: Painted; control?: Painted }) {
  const t = useStore((s) => s.t);
  const c = control?.t === "v" && control.integrity === "own" ? control.value : null;
  if (answer.t === "v" && typeof answer.value === "boolean") {
    const yes = answer.value;
    return (
      <span className="val">
        {c === "rehearsal" ? t(yes ? "ask.save" : "ask.notNow") : t(yes ? "ask.yes" : "ask.no")}
      </span>
    );
  }
  if (answer.t === "list" && !answer.items.length)
    return <span className="val">{t("ask.none")}</span>;
  if (answer.t === "v" && typeof answer.value === "number") return <NumberText p={answer} />;
  return <ValueText p={answer} />;
}

/**
 * A question's card (docs/conversacion.md §3.4): its control, and a free way out where it makes sense (rule 2):
 * «Nueva…» among rows or a property's options, «Otra…» among the rest; yes or no and a rehearsal have none. What
 * it shows the server checks again when it is answered (rule 3a): changed since, it comes back made again, «Ha
 * cambiado», with nothing answered.
 */
function AskBox({
  entryId,
  pending,
  state,
}: {
  entryId: string;
  pending: AskPending;
  /** The answer's word, while it still waits: "changed" (made again), "wrong-answer". */
  state: string | null;
}) {
  const t = useStore((s) => s.t);
  const c = pending.control;
  return (
    <div className="ask" data-control={c}>
      <p className="ask-prompt">
        <ValueText p={pending.prompt} />
        {state === "changed" && <span className="turn-state ask-state">{t("ask.changed")}</span>}
      </p>
      {state === "wrong-answer" && <p className="turn-error">{t("ask.wrong")}</p>}
      {c === "choice" || c === "several" ? (
        <Choices entryId={entryId} pending={pending} several={c === "several"} />
      ) : c === "yesno" ? (
        <YesNo entryId={entryId} />
      ) : c === "rehearsal" ? (
        <Rehearsal entryId={entryId} pending={pending} />
      ) : c === "file" ? (
        <FileAnswer entryId={entryId} question={pending.id} closed={pending.closed === true} />
      ) : (
        <Typed entryId={entryId} card={pending.id} control={c} closed={pending.closed === true} />
      )}
    </div>
  );
}

/** What he had half written in a card goes to the bar when the card goes, answered on another device (task 324). */
function useLeftWords(entryId: string, card: string, words: string) {
  const now = useRef(words);
  now.current = words;
  useEffect(() => {
    writingInCard(entryId, card, words);
    return () => writingInCard(entryId, card, "");
  }, [entryId, card, words]);
  useEffect(() => () => leftInCard(entryId, card, now.current), [entryId, card]);
}

/** The property a question over categories names, from the schema the app has: its options, as the column's menu. */
function askField(
  types: readonly DataType[] | null,
  f: AskPending["field"],
): { type: string; field: string; name: string } | null {
  if (!f || !types) return null;
  const def = types.find((x) => x.id === f.type);
  const field = def?.fields.find((x) => x.id === f.field);
  return def && field && !def.system && !def.readOnly
    ? { type: def.id, field: field.id, name: field.name }
    : null;
}

/**
 * «Otra…», «Nueva…» or «Más…» open: the line to write in. «Otra…» ends the question with his words (the
 * next turn); «Nueva…» makes the row or adds the option; «Más…» finds one of the property's other options.
 */
type Out = { kind: "other" | "new" | "more"; text: string; saving: boolean };

function OutPill({
  kind,
  out,
  setOut,
  label,
}: {
  kind: Out["kind"];
  out: Out | null;
  setOut: (o: Out | null) => void;
  label: string;
}) {
  const busy = useStore((s) => s.chatBusy);
  return (
    <button
      type="button"
      className={`pill ask-out${out?.kind === kind ? " on" : ""}`}
      disabled={busy}
      aria-expanded={out?.kind === kind}
      onClick={() => setOut(out?.kind === kind ? null : { kind, text: "", saving: false })}
    >
      {label}
    </button>
  );
}

function OutLine({
  out,
  setOut,
  label,
  placeholder,
  submit,
}: {
  out: Out;
  setOut: (o: Out | null) => void;
  label: string;
  placeholder?: string;
  submit: () => void;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  return (
    <form
      className="ask-text"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <input
        type="text"
        value={out.text}
        maxLength={out.kind === "other" ? 500 : 200}
        aria-label={label}
        placeholder={placeholder}
        ref={(el) => focusAtEnd(el, { preventScroll: true })}
        onChange={(e) => setOut({ ...out, text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOut(null);
        }}
      />
      {out.kind !== "more" && (
        <button type="submit" className="btn" disabled={busy || out.saving || !out.text.trim()}>
          {out.saving ? t("ask.saving") : out.kind === "new" ? t("ask.add") : t("ask.answer")}
        </button>
      )}
    </form>
  );
}

/**
 * Choose one, or several with boxes (§3.4): among the plan's options, rows of a collection («Nueva…» makes one) or a
 * property's options («Más…» finds the others, «Nueva…» adds one). Several end with «Responder», or «Ninguna».
 */
function Choices({
  entryId,
  pending,
  several,
}: {
  entryId: string;
  pending: AskPending;
  several: boolean;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  // The types read from the store, the field worked out here: a selector that makes a new object each time would
  // render without end.
  const types = useStore((s) => s.dataTypes);
  const field = askField(types, pending.field);
  const kind = pending.field ? null : newRowType(pending.options, types);
  const [out, setOut] = useKept<Out | null>(`out:${pending.id}`, null);
  useLeftWords(entryId, pending.id, out && out.kind !== "more" ? out.text : "");
  // Several: the boxes ticked, and what «Nueva…» or «Más…» added (rows by id, options by name).
  const [ticked, setTicked] = useKept<ReadonlySet<number>>(`ticked:${pending.id}`, new Set());
  const [rows, setRows] = useKept<{ id: string; title: string }[]>(`rows:${pending.id}`, []);
  const [names, setNames] = useKept<string[]>(`names:${pending.id}`, []);
  const shown = pending.options.map((o) => textOf(o));
  // An automation's question (AU-222) takes only its own options: no way out.
  const closed = pending.closed === true;
  const others = (closed ? [] : (pending.field?.names ?? [])).filter(
    (n) => !shown.includes(n) && !names.includes(n),
  );
  const found = out?.kind === "more" ? findNames(others, out.text) : [];
  const pick = (name: string) => {
    if (several) {
      setNames((l) => [...l, name]);
      setOut(null);
    } else void answerAsk(entryId, { option: name });
  };
  const submitOut = async () => {
    if (!out?.text.trim() || busy || out.saving) return;
    if (out.kind === "other") return void answerInWords(entryId, out.text);
    if (out.kind === "more") return found[0] !== undefined ? pick(found[0]) : undefined;
    setOut({ ...out, saving: true });
    try {
      if (!several) {
        if (field) await answerWithNewOption(entryId, out.text);
        else if (kind) await answerWithNew(entryId, kind.id, out.text);
        return;
      }
      if (field) {
        const name = await addFieldOption(field.type, field.field, out.text);
        if (name) {
          setNames((l) => (l.includes(name) ? l : [...l, name]));
          setOut(null);
        }
      } else if (kind) {
        const id = await addOptionRow(kind.id, out.text);
        if (id) {
          setRows((l) => [...l, { id, title: out.text.trim() }]);
          setOut(null);
        }
      }
    } finally {
      setOut((o) => (o?.saving ? { ...o, saving: false } : o));
    }
  };
  const toggle = (i: number) =>
    setTicked((s) => {
      const next = new Set(s);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  const count = ticked.size + rows.length + names.length;
  const canNew = !closed && (!!field || !!kind);
  return (
    <>
      {several ? (
        <div className="ask-boxes">
          {pending.options.map((o, i) => (
            <label key={i} className="ask-box">
              <input
                type="checkbox"
                checked={ticked.has(i)}
                disabled={busy}
                onChange={() => toggle(i)}
              />
              <ValueText p={labelOf(o)} />
            </label>
          ))}
          {rows.map((r) => (
            <label key={`r:${r.id}`} className="ask-box">
              <input
                type="checkbox"
                checked
                disabled={busy}
                onChange={() => setRows((l) => l.filter((x) => x.id !== r.id))}
              />
              <span className="val">{r.title}</span>
            </label>
          ))}
          {names.map((n) => (
            <label key={`o:${n}`} className="ask-box">
              <input
                type="checkbox"
                checked
                disabled={busy}
                onChange={() => setNames((l) => l.filter((x) => x !== n))}
              />
              <span className="val">{n}</span>
            </label>
          ))}
        </div>
      ) : null}
      <div className="ask-options">
        {several ? (
          <>
            <button
              type="button"
              className="pill"
              disabled={busy || count === 0}
              onClick={() =>
                void answerAsk(entryId, {
                  choices: [...ticked].sort((a, b) => a - b),
                  ...(rows.length ? { records: rows.map((r) => r.id) } : {}),
                  ...(names.length ? { options: names } : {}),
                })
              }
            >
              {count ? t("ask.answerN", { n: count }) : t("ask.answer")}
            </button>
            <button
              type="button"
              className="pill ask-none"
              disabled={busy || count > 0}
              onClick={() => void answerAsk(entryId, { choices: [] })}
            >
              {t("ask.none")}
            </button>
          </>
        ) : (
          pending.options.map((o, i) => (
            <button
              key={i}
              type="button"
              className="pill"
              data-option
              disabled={busy}
              onClick={() => void answerAsk(entryId, { choice: i })}
            >
              <ValueText p={labelOf(o)} />
            </button>
          ))
        )}
        {others.length > 0 && (
          <OutPill kind="more" out={out} setOut={setOut} label={t("ask.more")} />
        )}
        {canNew && <OutPill kind="new" out={out} setOut={setOut} label={t("ask.new")} />}
        {!closed && <OutPill kind="other" out={out} setOut={setOut} label={t("ask.other")} />}
      </div>
      {out && (
        <OutLine
          out={out}
          setOut={setOut}
          label={
            out.kind === "other"
              ? t("ask.other")
              : out.kind === "new"
                ? t("ask.new")
                : t("ask.more")
          }
          placeholder={
            out.kind === "new"
              ? (field?.name ?? kind?.name)
              : out.kind === "more"
                ? t("ask.find")
                : undefined
          }
          submit={() => void submitOut()}
        />
      )}
      {out?.kind === "more" && (
        <div className="ask-options ask-found">
          {found.map((n) => (
            <button key={n} type="button" className="pill" disabled={busy} onClick={() => pick(n)}>
              <span className="val">{n}</span>
            </button>
          ))}
          {!found.length && <span className="muted small">{t("ask.notFound")}</span>}
        </div>
      )}
    </>
  );
}

/** A property's other options that hold what the owner typed (any case, any accent), the first twelve. */
function findNames(names: readonly string[], text: string): string[] {
  const words = wordsOf(text);
  return names.filter((n) => hasWords(n, words)).slice(0, 12);
}

/** Yes or no (§3.4): two buttons and no free way out (rule 2). */
function YesNo({ entryId }: { entryId: string }) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  return (
    // Neither is the plan's first: no tint on «Sí».
    <div className="ask-options even">
      <button
        type="button"
        className="pill"
        disabled={busy}
        onClick={() => void answerAsk(entryId, { yes: true })}
      >
        {t("ask.yes")}
      </button>
      <button
        type="button"
        className="pill"
        disabled={busy}
        onClick={() => void answerAsk(entryId, { yes: false })}
      >
        {t("ask.no")}
      </button>
    </div>
  );
}

/** Words, a number or a day (§3.4); a number or a day also has «Otra…», unless the question is `closed` (AU-222). */
function Typed({
  entryId,
  card,
  control,
  closed,
}: {
  entryId: string;
  card: string;
  control: "text" | "number" | "date";
  closed: boolean;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  const lang = useStore((s) => s.settings.language);
  const [text, setText] = useKept(`text:${card}`, "");
  const [bad, setBad] = useState(false);
  const [out, setOut] = useKept<Out | null>(`out:${card}`, null);
  useLeftWords(entryId, card, out?.text || (control === "date" ? "" : text));
  const value = control === "number" ? parseNumber(text, lang) : null;
  // Something written is enough to answer: a number that is not one says so (a disabled button would make Enter do
  // nothing, with no word why).
  const ready = text.trim() !== "";
  const submit = () => {
    if (busy) return;
    if (control === "number") {
      if (value === null) return setBad(text.trim() !== "");
      return void answerAsk(entryId, { number: value });
    }
    if (!text.trim()) return;
    void answerAsk(entryId, control === "date" ? { date: text } : { text });
  };
  return (
    <>
      <form
        className="ask-text"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {/* Never a password field: Boni does not ask for secrets here (docs/nucleo.md, 7.5). */}
        <input
          type={control === "date" ? "date" : "text"}
          inputMode={control === "number" ? "decimal" : undefined}
          aria-label={
            control === "number" ? t("ask.number") : control === "date" ? t("ask.date") : undefined
          }
          aria-invalid={bad || undefined}
          value={text}
          maxLength={control === "date" ? undefined : control === "number" ? 40 : 500}
          onChange={(e) => {
            setText(e.target.value);
            setBad(false);
          }}
        />
        <button type="submit" className="btn" disabled={busy || !ready}>
          {t("ask.answer")}
        </button>
        {control !== "text" && !closed && (
          <span className="ask-options">
            <OutPill kind="other" out={out} setOut={setOut} label={t("ask.other")} />
          </span>
        )}
      </form>
      {bad && <p className="turn-error">{t("ask.badNumber")}</p>}
      {out && (
        <OutLine
          out={out}
          setOut={setOut}
          label={t("ask.other")}
          submit={() => {
            if (out.text.trim() && !busy) void answerInWords(entryId, out.text);
          }}
        />
      )}
    </>
  );
}

/**
 * A file (§3.4: upload it or drop it): it goes up as one dropped on the conversation, or attached on the phone, does,
 * a row of his files, and that row is the answer. The phone chooses with its own picker and has nothing to drop on.
 * Where the device cannot send a file, it says so; «Otra…» stays, unless the question is an automation's (`closed`,
 * AU-222), which takes only a file.
 */
function FileAnswer({
  entryId,
  question,
  closed,
}: {
  entryId: string;
  question: string;
  closed: boolean;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  const [out, setOut] = useKept<Out | null>(`out:${question}`, null);
  useLeftWords(entryId, question, out?.text ?? "");
  return (
    <>
      <AskFile question={question} busy={busy} answer={(file) => answerAsk(entryId, { file })}>
        {!closed && <OutPill kind="other" out={out} setOut={setOut} label={t("ask.other")} />}
      </AskFile>
      {out && (
        <OutLine
          out={out}
          setOut={setOut}
          label={t("ask.other")}
          submit={() => {
            if (out.text.trim() && !busy) void answerInWords(entryId, out.text);
          }}
        />
      )}
    </>
  );
}

/**
 * A rehearsal (§3.4): what the rest of the turn would write, each with its card's rows, folded until «Revisar»;
 * «Guardar» does it (a confirmation still asks), «Descartar» does nothing of it. No free way out (rule 2).
 */
function Rehearsal({ entryId, pending }: { entryId: string; pending: AskPending }) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  const [open, setOpen] = useState(false);
  const would = pending.would ?? [];
  return (
    <>
      <p className="muted small">{t("ask.would", { n: would.length })}</p>
      {open && (
        <ol className="ask-would">
          {would.map((w, i) => (
            <li key={i}>
              <h4>
                {w.view.title}
                {w.decision !== "allow" && (
                  <span className="turn-state">
                    {" · "}
                    {w.decision === "confirm" ? t("ask.willAsk") : t("ask.toInbox")}
                  </span>
                )}
              </h4>
              <CallRows view={w.view} />
            </li>
          ))}
        </ol>
      )}
      <div className="ask-options">
        <button
          type="button"
          className="pill"
          disabled={busy}
          onClick={() => void answerAsk(entryId, { save: true })}
        >
          {t("ask.save")}
        </button>
        <button
          type="button"
          className="pill ask-out"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? t("ask.hide") : t("ask.review")}
        </button>
        <button
          type="button"
          className="pill ask-out"
          disabled={busy}
          onClick={() => void answerAsk(entryId, { save: false })}
        >
          {t("ask.notNow")}
        </button>
      </div>
    </>
  );
}

/**
 * The collection «Nueva…» makes a row of: only when every option is a row of one collection of the owner's that he can
 * write to, read from the ids and types the code wrote (never the model's text).
 */
export function newRowType(
  options: readonly Painted[],
  types: readonly DataType[] | null,
): DataType | null {
  if (!options.length || !types) return null;
  const at = options.map(recordOf);
  const first = at[0]?.type;
  if (!first || at.some((x) => x?.type !== first)) return null;
  const def = types.find((x) => x.key === first || x.id === first || x.name === first);
  return def && !def.system && !def.readOnly ? def : null;
}

/** An argument's name for the owner: by its name when it is a known one ("Asunto"), else by its role ("Para"). */
function argLabel(t: T, arg: string, role: string): string {
  const byName = t(`argname.${arg}`);
  if (byName !== `argname.${arg}`) return byName;
  const byRole = t(`arg.${role}`);
  return byRole !== `arg.${role}` ? byRole : arg;
}

/** An argument's own name when there is one («Colección» of a block to add), else null. */
function knownArg(t: T, arg: string): string | null {
  const k = `argname.${arg}`;
  const v = t(k);
  return v !== k ? v : null;
}
/**
 * A block's setting as the owner reads it (the card of pages.add_block and pages.change_block): its kind («Cifra»), what it
 * counts and its period by their names, and where pages.move_block puts one; anything else as it is.
 */
function blockValue(t: T, r: { arg: string; role: string; value: string }): string {
  if (r.arg === "where" && r.role === "option") return knownArg(t, `where.${r.value}`) ?? r.value;
  if (r.role !== "definition") return r.value;
  const k =
    r.arg === "block.type"
      ? `block.kind.${r.value === "graph" ? "chart" : r.value}`
      : r.arg === "block.measure"
        ? `argname.block.measure.${r.value}`
        : r.arg === "block.action"
          ? `argname.block.action.${r.value}`
          : null;
  if (r.arg === "block.period") {
    const p = PERIODS.find((o) => o.value === r.value);
    if (p) return catText(t, p.label);
  }
  const v = k ? t(k) : null;
  return v && v !== k ? v : r.value;
}

/** "values.autor" -> "autor": a record's field without a name from the schema. */
const fieldKey = (arg: string) => (arg.includes(".") ? arg.slice(arg.indexOf(".") + 1) : null);
/** What a row is, with no name from the schema: a proposal among several («proposals.0») is «Propuesta», never its place. */
const rowName = (t: T, r: { arg: string; role: string }): string =>
  (r.role === "proposal" ? null : fieldKey(r.arg)) ?? argLabel(t, r.arg, r.role);

/** What an extension's function would change (task 93, D-52): its rows by their names, never by their keys. */
const FUNCTION_ROWS = new Set([
  "cambios.nombre",
  "cambios.resumen",
  "cambios.nuevas",
  "cambios.cambiadas",
  "cambios.preguntas",
]);
/** A row of what a function would change, by its name («Nuevas»); null for any other row. */
export const functionRowName = (t: T, arg: string): string | null =>
  FUNCTION_ROWS.has(arg) ? t(`inbox.row.${arg}`) : null;

/** "Enviar correo" -> "enviar correo", for the middle of a sentence. */
const lower = (s: string) => (s ? s[0]?.toLowerCase() + s.slice(1) : s);

/** Where a value came from, in words. */
function provenance(t: T, integrity: string, sources: string[]): string {
  const from = [...new Set(sources)].map((s) => t(`prov.source.${s}`)).join(", ");
  return from ? `${t(`prov.${integrity}`)} · ${from}` : t(`prov.${integrity}`);
}

export function Marks({ marks }: { marks: string[] }) {
  const t = useStore((s) => s.t);
  if (!marks.length) return null;
  return (
    <ul className="confirm-marks">
      {marks.map((m) => {
        const [kind, extra] = m.split(":");
        return (
          <li key={m} className="mark-warn">
            {t(`mark.${kind}`, { domain: extra ?? "" })}
          </li>
        );
      })}
    </ul>
  );
}

/** What a run's proposal would change, as its card in the Bandeja says it, with the titles of its first rows. */
function AskedOf({ asks }: { asks: RunAsks }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const types = useStore((s) => s.dataTypes);
  const left = asks.counts.reduce((n, c) => n + c.n, 0) - asks.rows.length;
  const rows = asks.rows.map((x) => `«${x}»`).join(", ");
  return (
    <>
      {reveal(wantsWords(t, lang, asks, (key) => types?.find((d) => d.key === key)?.name))}
      {rows && (
        <span className="muted small">
          {" · "}
          {reveal(rows)}
          {left > 0 && ` ${t("confirm.asks.more", { n: left })}`}
        </span>
      )}
    </>
  );
}

/** A new collection's columns, one per line: its name, its kind as a table's menu says it and, a list, its options. */
function NewColumns({ columns }: { columns: NonNullable<ConfirmRow["columns"]> }) {
  const t = useStore((s) => s.t);
  return (
    <ul className="confirm-columns">
      {columns.map((c) => (
        <li key={c.name}>
          {reveal(c.name)}
          <span className="muted small">
            {" · "}
            {t(`db.col.kinds.${c.type}`)}
            {c.options?.length ? `: ${reveal(c.options.join(", "))}` : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The rows of a call painted from its real arguments: shared by confirmations and the inbox. */
export function CallRows({ view }: { view: ConfirmView }) {
  const t = useStore((s) => s.t);
  const fmt = useDayFormat();
  // «Ejecutar automatización» (AU-142): which one, by its name alone, never «Elemento» and its id.
  const whichOne = (r: { arg: string }) => view.tool === "automations.run" && r.arg === "id";
  // A month closed by talking (D-152): what each is in words, never the number or the id it goes by.
  const inWords = view.tool.startsWith("money.");
  // A date it is given is said as the day and the hour it is, never as the number the automation takes.
  const dated = (r: ConfirmRow) => view.tool === "automations.run" && !r.detail && r.when;
  return (
    <dl className="confirm-rows">
      {view.rows.map((r, i) => (
        // A card of several changes repeats its arguments (two values of one page): the place keeps each apart.
        // biome-ignore lint/suspicious/noArrayIndexKey: the rows are painted once, in the order the server gave
        <div key={`${r.arg}:${i}`} className="confirm-row">
          <dt>
            {r.name ??
              (whichOne(r) ? t("argname.automation") : null) ??
              functionRowName(t, r.arg) ??
              (r.role === "definition" || inWords ? knownArg(t, r.arg) : null) ??
              rowName(t, r)}
          </dt>
          <dd>
            <div className={`confirm-value${r.integrity === "external" ? " ext" : ""}`}>
              {r.empty ? (
                <span className="muted">{t("confirm.empty")}</span>
              ) : r.detail ? (
                <>
                  {reveal(r.detail)}
                  {r.role !== "type" && !whichOne(r) && !inWords && (
                    <span className="muted small"> {reveal(r.value)}</span>
                  )}
                </>
              ) : r.asks ? (
                <AskedOf asks={r.asks} />
              ) : r.columns ? (
                <NewColumns columns={r.columns} />
              ) : r.box ? (
                t(r.value === "true" ? "inbox.yes" : "inbox.no")
              ) : r.when && dated(r) ? (
                `${fmt.full(r.when.day)}${r.when.start ? `, ${r.when.start}` : ""}`
              ) : (
                reveal(blockValue(t, r))
              )}
              {r.when && !dated(r) && (
                <span className="muted small">
                  {" · "}
                  {fmt.long(r.when.day)}
                  {r.when.start ? `, ${r.when.start}` : ""}
                </span>
              )}
              {r.word && <span className="small"> · {t(`inbox.state.${r.word}`)}</span>}
            </div>
            {!r.empty && (
              <div className="confirm-prov muted small">
                {provenance(t, r.integrity, r.sources)}
              </div>
            )}
            <Marks marks={r.marks} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A confirmation: on its own surface with only the code's components; the accept button changes side every
 * time and only answers after a moment, so it is not accepted out of habit (docs/nucleo.md, 7.5).
 */
function ConfirmCard({
  entryId,
  view,
  state,
}: {
  entryId: string;
  view: ConfirmView;
  /** Why it is asked again: nothing was done with the answer he gave (task 276). */
  state: string | null;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.chatBusy);
  const flip = useStore((s) => s.confirmFlip);
  const [armed, setArmed] = useState(false);
  // A search's phrase is his to change before it goes out (D-121): what he leaves is what is sent, and nothing else.
  const phrase = view.tool === "web.search" ? view.rows.find((r) => r.arg === "query") : undefined;
  const asked = phrase?.value;
  const [query, setQuery] = useKept("query", asked ?? "");
  const said = query.trim();
  const changed = asked !== undefined && said !== asked ? said : "";
  useEffect(() => {
    writingInCard(entryId, `query:${entryId}`, changed);
    return () => writingInCard(entryId, `query:${entryId}`, "");
  }, [entryId, changed]);
  useEffect(() => {
    setArmed(false);
    const timer = setTimeout(() => setArmed(true), 700);
    return () => clearTimeout(timer);
  }, [view]);
  const accept = (
    <button
      key="accept"
      type="button"
      className="btn primary"
      disabled={busy || !armed || (asked !== undefined && !said)}
      onClick={() => void confirmPending(entryId, changed || undefined)}
    >
      {t("confirm.accept", { action: lower(view.title) })}
    </button>
  );
  const cancel = (
    <button
      key="cancel"
      type="button"
      className="btn"
      disabled={busy}
      onClick={() => void declinePending(entryId)}
    >
      {t("confirm.cancel")}
    </button>
  );
  return (
    <section
      className={`confirm-card${view.tool === "web.read" ? " whole" : ""}`}
      aria-label={t("confirm.label")}
    >
      <h3>
        {t("confirm.title", { action: view.title })}
        {state === "changed" && <span className="turn-state ask-state">{t("ask.changed")}</span>}
      </h3>
      {state === "card-expired" && (
        <p className="turn-error" role="status">
          {t("confirm.expired")}
        </p>
      )}
      {state === "confirm-on-a-personal-device" && (
        <p className="turn-error" role="status">
          {t("mail.error.personal-device-only")}
        </p>
      )}
      {phrase === undefined ? (
        <CallRows view={view} />
      ) : (
        <div>
          <textarea
            className="input confirm-query"
            rows={2}
            maxLength={500}
            aria-label={t("argname.query")}
            value={query}
            disabled={busy}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!changed && (
            <>
              <div className="confirm-prov muted small">
                {provenance(t, phrase.integrity, phrase.sources)}
              </div>
              <Marks marks={phrase.marks} />
            </>
          )}
        </div>
      )}
      <div className={`confirm-actions${flip ? " flipped" : ""}`}>
        {flip ? [cancel, accept] : [accept, cancel]}
      </div>
    </section>
  );
}

export function InboxView() {
  const t = useStore((s) => s.t);
  const queue = useInboxQueue();
  const learning = useStore((s) => s.cellNotices);
  const instructions = useStore((s) => s.instructionNotices);
  const habits = useStore((s) => s.habitNotices);
  const list = useRef<HTMLDivElement>(null);
  const focus = useCardFocus(list);
  useEffect(() => {
    void loadInbox();
  }, []);
  return (
    <div className="agent-page" ref={list} {...focus}>
      <p className="muted small">{t("inbox.help")}</p>
      {queue.length + learning.length + instructions.length + habits.length === 0 && <InboxEmpty />}
      {queue.map((x) =>
        "p" in x ? (
          <ProposalCard key={x.p.id} p={x.p} wide />
        ) : (
          <RequestCard key={x.r.id} r={x.r} />
        ),
      )}
      {instructions.map((c) => (
        <Part key={c.id} on={c}>
          <InstructionsCard c={c} />
        </Part>
      ))}
      {learning.map((c) => (
        <Part key={learningKey(c)} on={c}>
          <LearningCard c={c} />
        </Part>
      ))}
      {habits.map((c) => (
        <Part key={c.situation} on={c}>
          <HabitCard c={c} />
        </Part>
      ))}
    </div>
  );
}

/** A reading that found nothing to do and changed nothing (decided 2026-10-22: grouped, not one line each). */
const quiet = (r: RunSummary) =>
  r.status === "done" &&
  (r.what?.kind === "mail" || r.what?.kind === "measure" || r.what?.kind === "review") &&
  !r.changed &&
  !(r.proposals && Object.values(r.proposals).some((n) => n > 0));

/** The Registro's entries: one per run, quiet readings in a row as one group. */
type LogEntry = { run: RunSummary } | { quiet: RunSummary[] } | { rejected: Rejection };
function logEntries(runs: RunSummary[], rejected: Rejection[] = []): LogEntry[] {
  const out: LogEntry[] = [];
  // What he refused goes between the runs, where it was.
  const refused = [...rejected].sort((a, b) => b.at - a.at);
  const until = (at: number) => {
    while (refused[0] && refused[0].at >= at) out.push({ rejected: refused.shift() as Rejection });
  };
  for (const r of runs) {
    until(r.started);
    const last = out.at(-1);
    if (quiet(r) && last && "quiet" in last) last.quiet.push(r);
    else out.push(quiet(r) ? { quiet: [r] } : { run: r });
  }
  until(Number.NEGATIVE_INFINITY);
  // A single quiet reading is an entry like any other.
  return out.map((e) =>
    "quiet" in e && e.quiet.length === 1 ? { run: e.quiet[0] as RunSummary } : e,
  );
}

/** What a run was, in the owner's words (made from the server's `what`; an older server gives only the origin). */
function runTitle(t: T, r: RunSummary): string {
  const w = r.what;
  switch (w?.kind) {
    case "request":
      return w.text ? t("log.what.request", { text: w.text }) : t("log.origin.turn");
    case "mail":
      return t("log.what.mail", { subject: w.subject });
    case "measure":
      return t("log.what.measure", { subject: w.subject });
    case "review":
      return t("log.what.review");
    case "accepted":
      return r.alone ? t("log.what.alone") : t("log.what.accepted");
    case "test":
      return t("log.what.test", { name: w.flow });
    case "flow":
      return w.flow;
    default:
      return t(`log.origin.${r.origin}`);
  }
}

/** What came of it: its proposals, what it changed, or nothing; a stopped run says so. */
function runResult(t: T, r: RunSummary): string {
  const parts: string[] = [];
  if (r.what?.kind === "mail") {
    if (r.what.from) parts.push(t("log.from", { from: r.what.from }));
    if (r.what.account) parts.push(t("log.account", { account: r.what.account }));
  }
  if (r.status.startsWith("stopped")) parts.push(t("log.status.stopped"));
  else if (r.status !== "done" && r.status !== "proposed")
    parts.push(t(`log.status.${r.status.split(":")[0]}`));
  const p = r.proposals;
  if (p)
    for (const k of ["pending", "accepted", "rejected", "stale"] as const)
      if (p[k] > 0) parts.push(t(`log.result.${k}`, { n: p[k] }));
  const changes = r.changes ?? [];
  for (const c of changes)
    parts.push(`${changeWords(t, c)}${c.undone ? ` ${t("log.change.undone")}` : ""}`);
  if ((r.changed ?? 0) > changes.length)
    parts.push(t("log.change.more", { n: (r.changed ?? 0) - changes.length }));
  if (r.what && quiet(r)) parts.push(t("log.result.nothing"));
  if (!r.what && !parts.length) parts.push(t(`log.status.${r.status.split(":")[0]}`));
  return parts.join(" · ");
}

/** Undo only where there is something to undo (an older server does not say: then as before). */
const undoable = (r: RunSummary) =>
  (r.status === "done" || r.status.startsWith("stopped")) &&
  (r.changed === undefined ||
    (r.changes ?? []).some((c) => !c.undone) ||
    (r.changed ?? 0) > (r.changes ?? []).length);

/**
 * «Acierto» (docs/fiabilidad.md §3.3): per area, Boni's last decisions (alone, asked, left) and, of the ones alone,
 * how many the owner kept as they were; by level of confidence on a click. What earns an area its «Solo».
 */
function Accuracy({ t, areas, lang }: { t: T; areas: AreaAccuracy[]; lang: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const num = new Intl.NumberFormat(lang === "en" ? "en-GB" : "es-ES", {
    maximumFractionDigits: 1,
  });
  const name = (area: string) => {
    const key = `accuracy.area.${area}`;
    const s = t(key);
    return s === key ? area : s;
  };
  return (
    <section className="log-accuracy" aria-label={t("accuracy.title")}>
      <h3>{t("accuracy.title")}</h3>
      <ul>
        {areas.map((a) => (
          <li key={a.area} className="log-area">
            <span className="log-area-name">{name(a.area)}</span>
            <span className="log-area-line muted small">
              {t("accuracy.line", {
                total: a.total,
                done: a.done,
                asked: a.asked,
                nothing: a.nothing,
              })}{" "}
              ·{" "}
              {a.judged
                ? t("accuracy.judged", {
                    right: a.right,
                    judged: a.judged,
                    pct: Math.round((100 * a.right) / a.judged),
                  })
                : t("accuracy.judged.none")}
            </span>
            {a.judged > 0 && (
              <button
                type="button"
                className="link-btn small"
                aria-expanded={open === a.area}
                onClick={() => setOpen(open === a.area ? null : a.area)}
              >
                {t("accuracy.levels")}
              </button>
            )}
            {open === a.area && (
              <ul className="log-levels muted small">
                {a.levels
                  .filter((l) => l.judged > 0)
                  .map((l) => (
                    <li key={l.from}>
                      {t("accuracy.level", {
                        from: num.format(l.from),
                        to: num.format(l.to),
                        right: l.right,
                        judged: l.judged,
                      })}
                    </li>
                  ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LogView() {
  const t = useStore((s) => s.t);
  const runs = useStore((s) => s.runs);
  const failed = useStore((s) => s.notLoaded.runs);
  const rejected = useStore((s) => s.refusals);
  const auto = useStore((s) => s.autoAccept);
  const accuracy = useStore((s) => s.accuracy);
  const lang = useStore((s) => s.settings.language);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null | "loading">(null);
  const [groups, setGroups] = useState<Set<string>>(new Set());
  const when = (at: number) => moment(at, localeOf(lang));
  const toggle = (id: string) => {
    if (open === id) return setOpen(null);
    setOpen(id);
    setDetail("loading");
    void loadRunDetail(id).then(setDetail);
  };
  const line = (r: RunSummary) => (
    <li key={r.id} className="log-run">
      <div className="list-row">
        <button
          type="button"
          className="link-btn list-main small log-head"
          aria-expanded={open === r.id}
          onClick={() => toggle(r.id)}
        >
          <span className="log-title">{runTitle(t, r)}</span>
          <span className="log-result muted">
            {when(r.started)} · {runResult(t, r)}
          </span>
        </button>
        {/* A stopped run may have left changes (a limit stopped it after some): it can be undone too. */}
        {undoable(r) && (
          <button type="button" className="btn ghost" onClick={() => void undoRun(r.id)}>
            <Undo2 size={13} strokeWidth={1.8} />
            {t("chat.undo")}
          </button>
        )}
      </div>
      {open === r.id && <RunSteps t={t} detail={detail} />}
    </li>
  );
  return (
    <div className="agent-page">
      {runs.length === 0 &&
        rejected.length === 0 &&
        (failed ? (
          <LoadFailed failed={failed} again={loadRuns} />
        ) : (
          <p className="muted center-note">{t("log.empty")}</p>
        ))}
      {/* What Boni ran is here; what he changed by hand is «Auditoría»'s, a click away (task 222, problem 310). */}
      <p className="log-mine">
        <button
          type="button"
          className="link-btn small"
          onClick={() => showAudit({ who: "user:" })}
        >
          {t("log.mine")}
        </button>
      </p>
      {auto && auto.decided > 0 && (
        <p className="muted small log-measure">
          {t(auto.would > 0 ? "log.autoAccept" : "log.autoAccept.none", { ...auto })}
        </p>
      )}
      {accuracy.length > 0 && <Accuracy t={t} areas={accuracy} lang={lang} />}
      <ul className="log-list">
        {logEntries(runs, rejected).map((e) => {
          if ("run" in e) return line(e.run);
          if ("rejected" in e)
            return (
              <li key={`no-${e.rejected.id}`} className="log-run">
                <div className="list-row">
                  <div className="log-head list-main small">
                    <span className="log-title">
                      {t("log.what.rejected")} · «{e.rejected.title || t("page.untitled")}»
                    </span>
                    <span className="log-result muted">
                      {when(e.rejected.at)}
                      {e.rejected.collection ? ` · ${e.rejected.collection}` : ""}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn ghost"
                    aria-label={`${t("page.restore")}: ${e.rejected.title || t("page.untitled")}`}
                    onClick={(press) => {
                      // Its line goes: the keyboard stays in the list, on the next one.
                      const all = press.currentTarget.closest("ul");
                      const at = press.currentTarget.closest("li")?.previousElementSibling;
                      void restoreRejected(e.rejected.id).then(() => {
                        if (document.activeElement !== document.body) return;
                        const next = at?.isConnected
                          ? at.nextElementSibling
                          : all?.firstElementChild;
                        (next ?? at)?.querySelector<HTMLElement>("button, a[href]")?.focus();
                      });
                    }}
                  >
                    <Undo2 size={13} strokeWidth={1.8} />
                    {t("page.restore")}
                  </button>
                </div>
              </li>
            );
          const first = e.quiet[0] as RunSummary;
          const last = e.quiet.at(-1) as RunSummary;
          const shown = groups.has(first.id);
          return (
            <li key={`quiet-${first.id}`} className="log-run log-quiet">
              <button
                type="button"
                className="link-btn small log-head"
                aria-expanded={shown}
                onClick={() =>
                  setGroups((g) => {
                    const n = new Set(g);
                    if (n.has(first.id)) n.delete(first.id);
                    else n.add(first.id);
                    return n;
                  })
                }
              >
                <span className="log-title">{t("log.quiet", { n: e.quiet.length })}</span>
                <span className="log-result muted">
                  {when(last.started)} – {when(first.started)}
                </span>
              </button>
              {shown && <ul className="log-list log-group">{e.quiet.map(line)}</ul>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * A run step by step («Recorrido», task 52; decided 2026-11-03: how the data moves, seen in a diagram
 * like n8n's): the diagram of its steps on top, each step with the policy's decision and what the
 * models said in it, then what it read, changed, proposed and decided, and the models it called. All text from the
 * journal and the audit; «Copiar» puts it in the clipboard to paste in a chat.
 */
function RunSteps({ t, detail }: { t: T; detail: RunDetail | null | "loading" }) {
  const lang = useStore((s) => s.settings.language);
  if (detail === "loading") return <p className="muted small log-detail">{t("log.loading")}</p>;
  if (!detail) return <p className="muted small log-detail">{t("log.noDetail")}</p>;
  // Its words, as the map's card and «Copiar» say them (core/runText.ts): the drawing is the map's (task 90).
  const money = (usd: number) => moneyText(lang, usd);
  const w = runWords(t, detail, money);
  const copy = () => {
    // Pasted somewhere else, «Hoy» would say nothing.
    const when = dayAndTime(detail.started, localeOf(lang));
    void navigator.clipboard
      .writeText(runCopy(t, detail, w, when))
      .then(() => toast(t("log.copied")));
  };
  return (
    <div className="log-detail small trace">
      <div className="trace-tools">
        {/* Its drawing: the map, with the way it went lit (docs/sistema.md §4.4; task 90). */}
        <button type="button" className="link-btn small" onClick={() => showRun(detail.id)}>
          <Workflow size={13} strokeWidth={1.8} />
          {t("log.trace")}
        </button>
        <button type="button" className="link-btn small" onClick={copy}>
          <Copy size={13} strokeWidth={1.8} />
          {t("log.copy")}
        </button>
      </div>
      {detail.request !== null && <p className="log-request">{detail.request}</p>}
      <ol className="log-steps">
        {w.steps.map((s, i) => (
          <li
            key={s.id}
            id={`trace-step-${s.id}`}
            className={detail.steps[i]?.error ? "log-step failed" : "log-step"}
          >
            <span className="log-step-what">{s.name}</span>{" "}
            <span className="muted">— {s.line}</span>
            {s.desc && <span className="log-step-desc muted">{s.desc}</span>}
            {s.answers.map((a, k) => (
              <details key={`${s.id}-${k}`} className="trace-answer">
                <summary>{t("log.answer")}</summary>
                <pre>{a}</pre>
              </details>
            ))}
          </li>
        ))}
      </ol>
      <TraceBlock name={t("log.read")} items={w.read} />
      <TraceBlock name={t("log.did")} items={w.did} />
      <TraceBlock name={t("log.proposed")} items={w.proposed} />
      <TraceBlock name={t("log.decisions")} items={w.decided} />
      <TraceBlock name={t("log.models")} items={w.models} />
    </div>
  );
}

function TraceBlock({ name, items }: { name: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="trace-block">
      <span className="trace-name">{name}</span>
      <ul>
        {items.map((x, i) => (
          <li key={`${i}-${x.slice(0, 20)}`}>{x}</li>
        ))}
      </ul>
    </div>
  );
}

const numberIn = (p: Painted | undefined): number | null =>
  p?.t === "v" && typeof p.value === "number" && Number.isFinite(p.value) ? p.value : null;

/**
 * A chart in an answer: numbers the tools gave, one per label (never the model's own), as bars across (they fit a
 * phone and their labels never turn), or as a line when it asks for one. Labels and values are painted as text.
 */
function ReplyChart({ d, plain = false }: { d: Record<string, Painted>; plain?: boolean }) {
  const labels = d.labels?.t === "list" ? d.labels.items : [];
  const values = d.values?.t === "list" ? d.values.items : [];
  const unit = d.unit ? textOf(d.unit) : "";
  const points = labels.slice(0, 40).flatMap((label, i) => {
    const p = values[i];
    const v = numberIn(p);
    return v === null || !p ? [] : [{ label: labelOf(label), p, v }];
  });
  if (!points.length) return null;
  const max = Math.max(...points.map((x) => Math.abs(x.v)), 0) || 1;
  if (d.kind && textOf(d.kind) === "line" && points.length > 1) {
    const lo = Math.min(...points.map((x) => x.v), 0);
    const hi = Math.max(...points.map((x) => x.v), 0);
    const span = hi - lo || 1;
    const xy = points.map((x, i) => [
      (i / (points.length - 1)) * 100,
      36 - ((x.v - lo) / span) * 32,
    ]);
    const first = points[0];
    const last = points[points.length - 1];
    return (
      <div className="reply-line">
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
          <polyline points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
        </svg>
        <div className="reply-line-ends">
          {first && (
            <span>
              <ValueText p={first.label} plain={plain} /> ·{" "}
              <NumberText p={first.p} plain={plain} year={false} />
            </span>
          )}
          {last && (
            <span>
              <ValueText p={last.label} plain={plain} /> ·{" "}
              <NumberText p={last.p} plain={plain} year={false} />
              {unit && ` ${unit}`}
            </span>
          )}
        </div>
      </div>
    );
  }
  return (
    <ul className="reply-bars">
      {points.map((x, i) => (
        <li key={i}>
          <span className="reply-bar-label">
            <ValueText p={x.label} plain={plain} />
          </span>
          <span className="reply-bar-track">
            <span
              className={`reply-bar${x.v < 0 ? " neg" : ""}`}
              style={{ width: `${Math.max(2, (Math.abs(x.v) / max) * 100)}%` }}
            />
          </span>
          <span className="reply-bar-value">
            <NumberText p={x.p} plain={plain} year={false} />
            {unit && ` ${unit}`}
          </span>
        </li>
      ))}
    </ul>
  );
}
