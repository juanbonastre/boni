/**
 * «Memoria» (docs/preferencias.md §4, task 241): what Boni remembers of the owner, in its two parts, «Sobre ti» and
 * «Hechos», each thing whole and with where it comes from, to correct it, move it to the other part or take it out. On
 * top, what a model kept before Boni asked: not used until his «Sí». Its words are plain text (A-01).
 */
import { ArrowLeftRight, MoreHorizontal, Pencil, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { reveal } from "../core/agent.ts";
import { focusAtEnd } from "../core/caret.ts";
import { correctionOf, setCorrection, useCorrectionOf, wordsKey } from "../core/corrections.ts";
import { localeOf, moment } from "../core/format.ts";
import { focusMemory, HANDLE, MAX_MEMORY, type MemoryItem, PARTS } from "../core/memories.ts";
import type { NotLoaded } from "../core/notLoaded.ts";
import {
  changeMemory,
  forgetMemory,
  loadMemories,
  memoriesKey,
  openConversation,
  useStore,
  watchDay,
} from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { MenuRow, PopButton } from "./Popover.tsx";
import { LargeHeading } from "./titleInView.tsx";

/** A menu row's icon. */
const I = { size: 14, strokeWidth: 1.8 } as const;
/** How much of its words a button's name says of the thing it is of. */
const NAMED = 60;
const named = (text: string) =>
  [...text].length > NAMED ? `${[...text].slice(0, NAMED).join("")}…` : text;

const NONE: MemoryItem[] = [];
/** What Boni remembers, read as the screen opens and again when anything changes elsewhere. */
function useMemories() {
  const of = useStore(memoriesKey);
  const read = useStore((s) => (s.memories?.of === of ? s.memories : null));
  const [failed, setFailed] = useState<NotLoaded | "old" | null>(null);
  const again = useCallback(async () => setFailed(await loadMemories()), []);
  useEffect(() => {
    void again();
    return watchDay(again);
  }, [of, again]);
  return { list: read?.list ?? null, gone: read?.gone ?? NONE, failed, again };
}

export function MemoryView() {
  const t = useStore((s) => s.t);
  const { list, gone, failed, again } = useMemories();
  const page = useRef<HTMLDivElement>(null);
  /** The focus on one; with none left, on the screen. */
  const focusOn = (id: string | null) => {
    if (id) focusMemory(id);
    else page.current?.focus();
  };
  // What was taken out elsewhere while he writes on it is where it was, with his words.
  const all = [...(list ?? []), ...gone];
  const asks = all.filter((m) => m.state === "asks");
  const kept = PARTS.map((part) => ({
    part,
    items: all.filter((m) => m.state !== "asks" && m.part === part),
  }));
  const shown = [...asks, ...kept.flatMap((g) => g.items)];
  const rows = (items: MemoryItem[], label: string) => (
    <ul className="memory-list" aria-labelledby={label}>
      {items.map((m) => {
        const at = shown.indexOf(m);
        const beside = shown[at + 1] ?? shown[at - 1];
        return (
          <MemoryRow
            key={m.id}
            m={m}
            gone={gone.includes(m)}
            focusOn={focusOn}
            beside={beside ? beside.id : null}
          />
        );
      })}
    </ul>
  );
  const head = useId();
  return (
    <div className="content page-doc memory-page" ref={page} tabIndex={-1}>
      <div className="doc">
        <LargeHeading>{t("memory.title")}</LargeHeading>
        <p className="memory-help">{t("memory.help")}</p>
        {list ? (
          <>
            {asks.length > 0 && (
              <section className="memory-group">
                <h2 id={`${head}-asks`}>{t("memory.asks")}</h2>
                <p className="memory-help">{t("memory.asksHelp")}</p>
                {rows(asks, `${head}-asks`)}
              </section>
            )}
            {kept.map(({ part, items }) => (
              <section className="memory-group" key={part}>
                <h2 id={`${head}-${part}`}>{t(`memory.part.${part}`)}</h2>
                <p className="memory-help">{t(`memory.partHelp.${part}`)}</p>
                {items.length ? (
                  rows(items, `${head}-${part}`)
                ) : (
                  <p className="memory-none">
                    {t(part === "you" && kept[1]?.items.length ? "memory.none.you" : "memory.none")}
                  </p>
                )}
              </section>
            ))}
          </>
        ) : failed === "old" ? (
          <p className="memory-none" role="status">
            {t("error.serverOld")}
          </p>
        ) : failed ? (
          <LoadFailed failed={failed} again={again} />
        ) : (
          <div className="find-loading" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}

function MemoryRow({
  m,
  gone,
  beside,
  focusOn,
}: {
  m: MemoryItem;
  /** Taken out elsewhere while he was writing on it. */
  gone: boolean;
  /** The one that takes the focus when this one goes. */
  beside: string | null;
  focusOn: (id: string | null) => void;
}) {
  const t = useStore((s) => s.t);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = wordsKey(m.id);
  const edit = useCorrectionOf(key);
  const field = useRef<HTMLTextAreaElement>(null);
  const asks = m.state === "asks";
  const other = m.part === "you" ? "fact" : "you";
  /** One change of it at a time; `then`, once it is done. */
  const run = async (change: () => Promise<string | null>, then: () => void) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const why = await change();
    setBusy(false);
    setError(why);
    if (!why) then();
  };
  const write = () => {
    setError(null);
    // With the words it had, to say so if they change elsewhere while he writes.
    setCorrection(key, correctionOf({ title: m.text, collection: "", values: { was: m.text } }));
    requestAnimationFrame(() => focusAtEnd(field.current));
  };
  const leave = () => {
    setError(null);
    setCorrection(key, null);
    focusOn(gone ? beside : m.id);
  };
  // Open and with nothing written, it has the words it has now, also when they change elsewhere.
  useEffect(() => {
    if (edit && edit.title === edit.values.was && edit.title !== m.text)
      setCorrection(key, correctionOf({ title: m.text, collection: "", values: { was: m.text } }));
  }, [edit, key, m.text]);
  const forget = () =>
    void run(
      () => forgetMemory(m),
      () => focusOn(beside),
    );
  // Put away: the next reading of the list takes it off.
  if (gone && !edit) return null;
  if (edit) {
    const his = edit.title.trim();
    const over = his.length > MAX_MEMORY;
    const save = () => {
      if (gone || !his || over) return field.current?.focus();
      if (his === m.text && !asks) return leave();
      void run(() => changeMemory(m, { text: his }), leave);
    };
    return (
      <li className="memory-item writing" data-memory={m.id}>
        {(gone || edit.values.was !== m.text) && (
          <p className="memory-elsewhere" role="status">
            {gone ? t("memory.goneWriting") : t("memory.elsewhere", { text: reveal(m.text) })}
          </p>
        )}
        <textarea
          ref={field}
          className="input area memory-words"
          aria-label={t("inbox.memory.words")}
          aria-invalid={!his || over || undefined}
          value={edit.title}
          readOnly={busy}
          onChange={(e) => setCorrection(key, { ...edit, title: e.target.value })}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              save();
            } else if (e.key === "Escape") {
              // Esc only leaves the box: what is written is kept, and the screen is not left.
              e.preventDefault();
              e.currentTarget.closest("li")?.querySelector<HTMLElement>(HANDLE)?.focus();
            }
          }}
        />
        {over && (
          <span className="over-limit-count" role="status">
            {t("limit.message", {
              n: his.length.toLocaleString(localeOf(useStore.getState().settings.language)),
              max: MAX_MEMORY.toLocaleString(localeOf(useStore.getState().settings.language)),
            })}
          </span>
        )}
        <Origin m={m} />
        {error && !gone && (
          <p className="memory-error" role="alert">
            {error}
          </p>
        )}
        <div className="memory-actions">
          {!gone && (
            <button
              type="button"
              className="btn primary"
              aria-disabled={busy || !his || over}
              onClick={save}
            >
              {t(asks ? "ask.yes" : "ask.save")}
            </button>
          )}
          <button type="button" className="btn ghost" disabled={busy} onClick={leave}>
            {t("mobile.cancel")}
          </button>
        </div>
      </li>
    );
  }
  return (
    <li className="memory-item" data-memory={m.id} aria-busy={busy}>
      <div className="memory-body">
        <p className="memory-text">{reveal(m.text)}</p>
        <Origin m={m} />
        {m.state === "closed" && <p className="memory-closed">{t("memory.closed")}</p>}
        {error && (
          <p className="memory-error" role="alert">
            {error}
          </p>
        )}
        {asks && (
          <div className="memory-actions">
            <button
              type="button"
              className="btn primary"
              aria-label={`${t("ask.yes")}: ${named(m.text)}`}
              aria-disabled={busy}
              onClick={() =>
                void run(
                  () => changeMemory(m, { text: m.text }),
                  () => focusOn(m.id),
                )
              }
            >
              {t("ask.yes")}
            </button>
            <button
              type="button"
              className="btn"
              aria-label={`${t("ask.no")}: ${named(m.text)}`}
              aria-disabled={busy}
              onClick={forget}
            >
              {t("ask.no")}
            </button>
            <button
              type="button"
              className="btn ghost"
              aria-label={`${t("inbox.memory.change")}: ${named(m.text)}`}
              aria-disabled={busy}
              onClick={write}
            >
              {t("inbox.memory.change")}
            </button>
          </div>
        )}
      </div>
      {!asks && (
        <PopButton
          className="icon-btn memory-more"
          title={t("page.more")}
          name={`${t("page.more")}: ${named(m.text)}`}
          width={240}
          sheet="fit"
          label={<MoreHorizontal size={16} strokeWidth={1.8} />}
        >
          {(close) => (
            <div className="menu-list" role="menu">
              <MenuRow
                icon={<Pencil {...I} />}
                label={t("inbox.memory.change")}
                onClick={() => {
                  close();
                  write();
                }}
              />
              <MenuRow
                icon={<ArrowLeftRight {...I} />}
                label={t("memory.move", { part: t(`memory.part.${other}`) })}
                onClick={() => {
                  close();
                  void run(
                    () => changeMemory(m, { part: other }),
                    () => focusOn(m.id),
                  );
                }}
              />
              <MenuRow
                icon={<X {...I} />}
                label={t("memory.forget")}
                danger
                onClick={() => {
                  close();
                  forget();
                }}
              />
            </div>
          )}
        </PopButton>
      )}
    </li>
  );
}

/** Where it comes from: how it was kept, when, whether he changed it since, and what he had said, there to open. */
function Origin({ m }: { m: MemoryItem }) {
  const t = useStore((s) => s.t);
  const locale = localeOf(useStore((s) => s.settings.language));
  const { how, conversation, said } = m.from;
  const line = [
    // A model's words he said yes to since are his; what waits, or is not used, is still only the model's.
    how && t(`memory.from.${how === "model" && m.state === "used" ? "modelYes" : how}`),
    m.at > 0 && moment(m.at, locale),
    m.changed && t("memory.changedAt", { when: moment(m.changed, locale) }),
  ].filter(Boolean);
  return (
    <div className="memory-from">
      <span>{line.join(" · ")}</span>
      {said &&
        (conversation ? (
          <button
            type="button"
            className="link-btn memory-said-in"
            title={reveal(said)}
            aria-label={`${t("memory.said", { text: named(said) })}. ${t("memory.open")}`}
            onClick={() => void openConversation(conversation)}
          >
            <span className="btn-text">{t("memory.said", { text: reveal(said) })}</span>
          </button>
        ) : (
          <span className="memory-said-in">{t("memory.said", { text: reveal(said) })}</span>
        ))}
    </div>
  );
}
