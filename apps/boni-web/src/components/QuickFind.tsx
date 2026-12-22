import { FileText, MessageCircle, RotateCcw, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { whenWords } from "../automations/runWords.ts";
import type { Found as FoundRow, PageInfo, TrashItem } from "../core/agent.ts";
import { useBackLayer } from "../core/back.ts";
import { deviceZone } from "../core/clock.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import {
  agentApi,
  closeTrash,
  moreTrash,
  newPage,
  openCollection,
  openFind,
  openPage,
  openSettings,
  openTitled,
  restoreFromTrash,
  showAutomation,
  toggleInbox,
  useStore,
} from "../store.ts";
import { ActionIcon, useActionIcons } from "./ActionIcon.tsx";
import { useDialogFocus } from "./dialogFocus.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { TrashColumns } from "./TrashColumns.tsx";

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** The words typed, folded: a page is found when its title has every one of them, anywhere and in any order. */
const wordsOf = (q: string) => fold(q).split(/\s+/).filter(Boolean);

/** How long typing pauses before the records are asked for (a person types a word in ~200–300 ms). */
export const FIND_PAUSE_MS = 150;

/** Where a page is: the names of the pages above it. */
function pathOf(p: PageInfo, pages: PageInfo[], untitled: string): string {
  const names: string[] = [];
  const seen = new Set([p.id]);
  for (let at = p.parent; at && !seen.has(at); ) {
    seen.add(at);
    const q = pages.find((x) => x.id === at);
    if (!q) break;
    names.unshift(q.title || untitled);
    at = q.parent;
  }
  return names.join(" / ");
}

/**
 * The actions «Buscar» offers (docs/sistema.md §4.1, F10): each by its name in the list of actions, run as its own
 * control runs it, with the icon its definition gives (`ActionIcon`). Its words are `find.action.<name>`.
 */
export const FIND_ACTIONS: readonly { name: string; run: () => void }[] = [
  { name: "pages.create", run: () => void newPage() },
  { name: "inbox.pending", run: () => toggleInbox(true) },
  // What Boni remembers is a note of «Memoria», written where the owner writes it.
  { name: "memory.save", run: () => openCollection("memory") },
  // «Nueva automatización»: the empty canvas, as «Nueva» of «Automatizaciones» opens it (AU-61).
  { name: "automations.create", run: () => showAutomation(null) },
  { name: "connectors.mail_view", run: () => openSettings(true, "mail") },
  { name: "extensions.enable", run: () => openSettings(true, "extensions") },
];
type Found = { action: (typeof FIND_ACTIONS)[number] } | { page: PageInfo } | { row: FoundRow };

/**
 * Ctrl+K, as Notion's search: a box over the window, the actions, the pages and the records of every collection that
 * match what is typed (every word anywhere in the title, accents and case aside; task 169), arrows and Enter to run or
 * open one, Esc to close. The pages come at once, from this device; the records from the server's index after a pause
 * in the typing, those with the words in their title first, then those with them in their text, the wait shown where
 * they will appear.
 */
export function QuickFind() {
  useBackLayer();
  const t = useStore((s) => s.t);
  const pages = useStore((s) => s.pages) ?? [];
  const icons = useActionIcons();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  // The records found for `q`; `q` differs from what is typed while they are being asked for.
  const [records, setRecords] = useState<{
    q: string;
    rows: FoundRow[];
    /** The records could not be asked for: that is said, never «Sin resultados» (problem 296). */
    failed?: NotLoaded;
  }>({ q: "", rows: [] });
  const ask = (q: string, n: number) =>
    agentApi
      .dataSearch(q)
      .then((rows) => ({ q, rows }))
      .catch((e) => ({ q, rows: [], failed: failedOf(e) }))
      .then((r) => {
        // Only the answer to what is typed now: a slower one for fewer letters never overwrites it.
        if (asked.current === n) setRecords(r);
      });
  const asked = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const typed = query.trim();
  useEffect(() => {
    const n = ++asked.current;
    if (!typed) return;
    const timer = setTimeout(() => void ask(typed, n), FIND_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const searching = !!typed && records.q !== typed;
  const failed = typed ? records.failed : undefined;
  const found = useMemo(() => {
    const words = wordsOf(typed);
    const all = [...pages].sort((a, b) => a.position - b.position);
    // What can be done, while typing: the pages are what an empty box shows.
    const q = words.join(" ");
    const actions: Found[] = q
      ? FIND_ACTIONS.filter((a) => fold(t(`find.action.${a.name}`)).includes(q)).map((action) => ({
          action,
        }))
      : [];
    const has = (title: string) => {
      const f = fold(title);
      return words.every((w) => f.includes(w));
    };
    const shown = words.length ? all.filter((p) => has(p.title || t("page.untitled"))) : all;
    // The records of the last answer while the next is coming, so the list does not jump; a page already listed is
    // not listed twice.
    const listed = new Set(shown.map((p) => p.id));
    const rows = words.length ? records.rows.filter((r) => !listed.has(r.id)) : [];
    return [
      ...actions,
      ...shown.map((page) => ({ page })),
      ...rows.filter((r) => r.inTitle).map((row) => ({ row })),
      ...rows.filter((r) => !r.inTitle).map((row) => ({ row })),
    ].slice(0, 80);
  }, [typed, pages, records, t]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const go = (f: Found | undefined) => {
    if (!f) return;
    openFind(false);
    if ("action" in f) f.action.run();
    else if ("row" in f) void openTitled(f.row);
    else void openPage(f.page.id);
  };
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) openFind(false);
      }}
    >
      <div className="find-box" role="dialog" aria-label={t("find.title")}>
        <div className="find-input">
          <Search size={16} strokeWidth={1.8} />
          <input
            // biome-ignore lint/a11y/noAutofocus: the search opens to be typed in
            autoFocus
            data-boni-action="entities.search"
            value={query}
            placeholder={t("find.placeholder")}
            aria-label={t("find.placeholder")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const n = found.length || 1;
                setActive((a) => (a + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(found[active]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                openFind(false);
              }
            }}
          />
        </div>
        <div className="find-list" ref={list} role="listbox" aria-label={t("nav.pages")}>
          {found.length === 0 && !searching && !failed && (
            <p className="find-none">{t("find.none")}</p>
          )}
          {found.map((f, i) => {
            if ("action" in f) {
              return (
                <button
                  key={f.action.name}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  data-i={i}
                  data-boni-action={f.action.name}
                  className={`find-row${i === active ? " active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(f)}
                >
                  <span className="find-icon">
                    <ActionIcon name={icons[f.action.name]} size={15} />
                  </span>
                  <span className="find-name">{t(`find.action.${f.action.name}`)}</span>
                </button>
              );
            }
            if ("row" in f) {
              const r = f.row;
              const page = r.type === "page" ? pages.find((x) => x.id === r.id) : undefined;
              const path = page ? pathOf(page, pages, t("page.untitled")) : r.collection;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  data-i={i}
                  className={`find-row${i === active ? " active" : ""}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => go(f)}
                >
                  <span className="find-icon">
                    {r.icon || <FileText size={15} strokeWidth={1.8} />}
                  </span>
                  <span className={`find-name${r.title ? "" : " untitled"}`}>
                    {r.title || t("page.untitled")}
                  </span>
                  {path && <span className="find-path">{path}</span>}
                </button>
              );
            }
            const p = f.page;
            const path = pathOf(p, pages, t("page.untitled"));
            return (
              <button
                key={p.id}
                type="button"
                role="option"
                aria-selected={i === active}
                data-i={i}
                className={`find-row${i === active ? " active" : ""}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => go(f)}
              >
                <span className="find-icon">
                  {p.icon || <FileText size={15} strokeWidth={1.8} />}
                </span>
                <span className={`find-name${p.title ? "" : " untitled"}`}>
                  {p.title || t("page.untitled")}
                </span>
                {path && <span className="find-path">{path}</span>}
              </button>
            );
          })}
          {searching && !failed && (
            <div
              className="find-loading"
              role="status"
              aria-busy="true"
              aria-label={t("chart.loading")}
            />
          )}
        </div>
        {failed && (
          <LoadFailed
            failed={failed}
            again={() => ask(typed, asked.current)}
            className="find-failed"
          />
        )}
      </div>
    </div>
  );
}

/** What is said of something in the trash: where it was (its collection, or what it is) and when it was deleted. */
function TrashWhere({ item }: { item: TrashItem }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const where =
    item.kind === "row"
      ? item.collection
      : t(item.kind === "page" ? "page.trashPage" : "page.trashChat");
  return (
    <span className="find-path trash-where">
      {[
        where,
        ...(item.lost ? [t("page.trashLost")] : []),
        whenWords(t, lang, deviceZone(), item.deleted, Date.now()),
      ].join(" · ")}
    </span>
  );
}

/** Notion's Trash: everything deleted (pages, rows, conversations), the latest first, each with Restore. */
export function TrashDialog() {
  const t = useStore((s) => s.t);
  const trash = useStore((s) => s.trash) ?? [];
  const more = useStore((s) => s.trashNext != null);
  const focus = useDialogFocus<HTMLDivElement>();
  // Not «empty» until the deleted columns are known too.
  const noColumns = useStore((s) => s.trashColumns?.length === 0);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Only this: Esc must not also leave what is open under it (the conversation, a collection).
      e.preventDefault();
      e.stopImmediatePropagation();
      closeTrash();
    };
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, []);
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeTrash();
      }}
    >
      <div className="find-box" role="dialog" aria-label={t("page.trash")} ref={focus}>
        <div className="find-head">
          <h2>{t("page.trash")}</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={closeTrash}
            title={t("settings.close")}
            aria-label={t("settings.close")}
          >
            <X size={16} strokeWidth={1.8} />
          </button>
        </div>
        <div className="find-list">
          <TrashColumns />
          {trash.length === 0 && noColumns && <p className="find-none">{t("page.trashEmpty")}</p>}
          {trash.map((p) => (
            <div key={p.id} className="find-row static">
              <span className="find-icon">
                {p.icon ||
                  (p.kind === "conversation" ? (
                    <MessageCircle size={15} strokeWidth={1.8} />
                  ) : (
                    <FileText size={15} strokeWidth={1.8} />
                  ))}
              </span>
              <span className={`find-name${p.title ? "" : " untitled"}`}>
                {p.title || t(p.kind === "conversation" ? "chats.untitled" : "page.untitled")}
              </span>
              <TrashWhere item={p} />
              <button
                type="button"
                className="btn ghost small"
                onClick={() => void restoreFromTrash(p)}
              >
                <RotateCcw size={14} strokeWidth={1.8} />
                {t("page.restore")}
              </button>
            </div>
          ))}
          {more && (
            <button type="button" className="btn ghost small" onClick={() => void moreTrash()}>
              {t("page.trashMore")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
