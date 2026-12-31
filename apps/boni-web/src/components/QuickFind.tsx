import {
  CalendarDays,
  Database,
  FileText,
  MessageCircle,
  RotateCcw,
  Search,
  Shapes,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { whenWords } from "../automations/runWords.ts";
import type { FoundOutside, Found as FoundRow, TrashItem } from "../core/agent.ts";
import { useBackLayer } from "../core/back.ts";
import { deviceZone } from "../core/clock.ts";
import { fileName, titleShown } from "../core/fileName.ts";
import { fits, recordFits, sameTogether } from "../core/findOrder.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import { dayText, lineOf, moneyText } from "../core/recordLine.ts";
import { lineOfTalk, type TalkFound, wordsOfTalk } from "../core/talkFound.ts";
import { phoneLayout } from "../host.ts";
import {
  closeTrash,
  emptyTrash,
  findRecords,
  loadDataTypes,
  moreTrash,
  newPage,
  openCollection,
  openConversation,
  openFind,
  openOutside,
  openPage,
  openSettings,
  openTalkAt,
  openTitled,
  purgeFromTrash,
  restoreFromTrash,
  showAutomation,
  showMemory,
  showPackages,
  showTab,
  toggleInbox,
  useStore,
} from "../store.ts";
import { ActionIcon, useActionIcons } from "./ActionIcon.tsx";
import { useDialogFocus } from "./dialogFocus.ts";
import { FIND_PLACES, settingsPlaces } from "./findPlaces.ts";
import { fold, pathOf, wordsOf } from "./findWords.ts";
import { useKeptWords } from "./KeptNote.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { Sure } from "./Sure.tsx";
import { ThingIcon } from "./ThingIcon.tsx";
import { TrashColumns } from "./TrashColumns.tsx";
import { FIND_PAUSE_MS, MAX_QUERY, useTalks } from "./useTalks.ts";

/** So many are listed at most. */
const MAX_SHOWN = 80;
const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");
/** So many conversations at most, after all the rest: Boni's own records never take the place of his (D-93). */
const MAX_TALKS = 10;
const LAST = 5;

/** «Memoria», on the phone in Boni's tab. */
const openMemory = () => {
  if (phoneLayout()) showTab("boni");
  showMemory();
};
/**
 * The actions «Buscar» offers (docs/sistema.md §4.1, F10): each by its name in the list of actions, run as its own
 * control runs it, with the icon its definition gives (`ActionIcon`). Its words are `find.action.<name>`.
 */
export const FIND_ACTIONS: readonly { name: string; run: () => void }[] = [
  { name: "pages.create", run: () => void newPage() },
  { name: "inbox.pending", run: () => (phoneLayout() ? showTab("inbox") : toggleInbox(true)) },
  // What Boni remembers is in «Memoria», which says how to have it remember something.
  { name: "memory.save", run: () => openMemory() },
  // «Nueva automatización»: the empty canvas, as «Nueva» of «Automatizaciones» opens it (AU-61).
  { name: "automations.create", run: () => showAutomation(null) },
  { name: "connectors.mail_view", run: () => openSettings(true, "mail") },
  { name: "extensions.enable", run: () => showPackages() },
  // A month is closed by talking (D-152); «Bancos» has its button, and says what the bank gave.
  { name: "money.month", run: () => openSettings(true, "banks") },
];
/** One thing found: its name and, beside it (under it on the phone), what tells it from another. */
interface Found {
  key: string;
  icon: ReactNode;
  name: string;
  beside?: string;
  /** The action of the list it is, when it is one. */
  action?: string;
  run: () => void;
  /** How well it fits (core/findOrder.ts). */
  fit: number;
}

/**
 * Ctrl+K, as Notion's search: a box over the window (the whole screen on the phone), the actions, Boni's screens, the
 * collections, the pages and the records that match what is typed (every word anywhere in the name, accents and case
 * aside; tasks 169 and 221), the best first, arrows and Enter to run or open one, Esc to close. The records come from the
 * server's index after a pause in the typing, and last the conversations where it was said, each with its line (D-93);
 * the wait is shown where they will appear. The rest at once, from this device. Records of one name are told apart by
 * their day. The events of his external calendars come with them, and open in Boni Calendar (task 386).
 */
export function QuickFind() {
  useBackLayer();
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const pages = useStore((s) => s.pages) ?? [];
  const types = useStore((s) => s.dataTypes);
  const settings = useStore((s) => s.settings);
  const knows = useStore((s) => s.pageLinks?.knows);
  const icons = useActionIcons();
  const phone = phoneLayout();
  const [query, setQuery] = useState("");
  // The one Enter opens: the first, until another is chosen; that one stays chosen as the records come among them.
  const [chosen, setChosen] = useState<string | null>(null);
  // The records found for `q`; `q` differs from what is typed while they are being asked for.
  const [records, setRecords] = useState<{
    q: string;
    rows: FoundRow[];
    /** Events of his external calendars, and those the server has no copy of yet, by name (task 386). */
    external?: readonly FoundOutside[];
    missing?: readonly string[];
    /** The records could not be asked for: that is said, never «Sin resultados» (problem 296). */
    failed?: NotLoaded;
    /** From this device's copy (docs/datos.md §11.5): of when it is, what is not in it, and whether more may come. */
    kept?: { at: number; missing: readonly string[]; more: boolean };
  }>({ q: "", rows: [] });
  const ask = (q: string, n: number) =>
    // Only the answer to what is typed now: a slower one for fewer letters never overwrites it.
    findRecords(
      q,
      (r) => setRecords({ q, ...r }),
      () => asked.current === n,
    ).catch((e) => {
      if (asked.current === n) setRecords({ q, rows: [], failed: failedOf(e) });
    });
  const asked = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const focus = useDialogFocus<HTMLDivElement>(() => openFind(false));
  const typed = query.trim();
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, []);
  useEffect(() => {
    const n = ++asked.current;
    if (!typed) return;
    const timer = setTimeout(() => void ask(typed, n), FIND_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const talks = useTalks(typed);
  const kept = typed && records.q === typed ? records.kept : undefined;
  const searching = !!typed && (records.q !== typed || !!kept?.more || talks.asking);
  const keptWords = useKeptWords(kept?.at ?? null);
  // From the copy, which has no conversation: said with what else is not in it.
  const failed = typed ? (records.failed ?? (kept ? undefined : talks.failed)) : undefined;
  const coming = typed && records.q === typed ? (records.missing ?? []) : [];
  const missing = [...(kept?.missing ?? []), ...(talks.failed ? [t("chats.title")] : [])];
  const found = useMemo((): Found[] => {
    const words = wordsOf(typed);
    const all = [...pages].sort((a, b) => a.position - b.position);
    const pageOf = (p: (typeof all)[number], fit: number): Found => ({
      key: p.id,
      icon: <ThingIcon of={p} size={15} />,
      name: p.title,
      beside: pathOf(p, pages, t("page.untitled")),
      run: () => void openPage(p.id),
      fit,
    });
    // An empty box shows the pages, in their order.
    if (!words.length) return all.slice(0, MAX_SHOWN).map((p) => pageOf(p, 0));
    // The text of an action is looked for as it is typed («nueva pág»).
    const actions = FIND_ACTIONS.flatMap((a): Found[] => {
      const name = t(`find.action.${a.name}`);
      const fit = fits(fold(name), [words.join(" ")]);
      if (fit === null) return [];
      const base = { key: a.name, name, action: a.name, run: a.run, fit };
      return [{ ...base, icon: <ActionIcon name={icons[a.name]} size={15} /> }];
    });
    const places = [...FIND_PLACES, ...settingsPlaces(settings, knows)].flatMap((p): Found[] => {
      const name = t(p.name);
      const also = p.also && t(p.also);
      const fit = fits(fold(name), words) ?? (also ? fits(fold(also), words) : null);
      if (fit === null) return [];
      const beside = join([p.inside && t(p.inside), also]);
      const base = { key: p.name, name, beside, run: p.run, fit };
      return [{ ...base, icon: <p.icon size={15} strokeWidth={1.8} /> }];
    });
    // Boni's own records have no list on the phone; «Mis datos» and «Automatizaciones» are screens, above.
    const collections = (types ?? []).flatMap((d): Found[] => {
      const fit = d.editable || (d.system && phone) ? null : fits(fold(d.name), words);
      if (fit === null) return [];
      const mother = types?.find((x) => x.id === d.parent)?.name;
      const beside = join([t("find.collection"), mother]);
      const base = { key: d.id, name: d.name, beside, run: () => openCollection(d.id), fit };
      return [{ ...base, icon: <ThingIcon of={d} size={15} none={Database} /> }];
    });
    const shown = all.flatMap((p): Found[] => {
      const fit = fits(fold(p.title || t("page.untitled")), words);
      return fit === null ? [] : [pageOf(p, fit)];
    });
    // The records of the last answer while the next is coming, so the list does not jump; a page already listed is
    // not listed twice.
    const listed = new Set(shown.map((p) => p.key));
    const rows = sameTogether(records.rows.filter((r) => !listed.has(r.id))).map((r): Found => {
      const page = r.type === "page" ? pages.find((x) => x.id === r.id) : undefined;
      const fit = recordFits(r, fold(r.title), words);
      if (page) return pageOf(page, fit);
      const line = lineOf(r.title, r.says, lang);
      const { amount, words: said, date } = r.says ?? {};
      // Its day before the rest: what does not fit is cut at its end. A code's line is its name already.
      const more = line.title === r.title ? [amount && moneyText(amount, lang), said] : [];
      return {
        key: r.id,
        icon: r.icon || <FileText size={15} strokeWidth={1.8} />,
        name: titleShown(
          types?.find((d) => d.id === r.type),
          line.title,
        ),
        beside: join([r.collection, date && dayText(date, lang), ...more]),
        run: () => void openTitled(r),
        fit,
      };
    });
    // After the records that fit as well: his own first. They open in Boni Calendar.
    const outside = (records.external ?? []).map((e): Found => {
      const base = { key: e.id, name: e.title, run: () => void openOutside(e.id) };
      const beside = join([dayText(e.day, lang), e.start ?? undefined, e.calendar]);
      const fit = e.inTitle ? (fits(fold(e.title), words) ?? 2) : 3;
      return { ...base, beside, fit, icon: <CalendarDays size={15} strokeWidth={1.8} /> };
    });
    const conversation = (c: { conversation: string; title: string }, at?: TalkFound): Found => ({
      key: c.conversation,
      icon: <MessageCircle size={15} strokeWidth={1.8} />,
      name: c.title || t("chats.untitled"),
      beside: join([t("chats.one"), at && lineOfTalk(t, lang, at)]),
      run: () =>
        void (at
          ? openTalkAt({ ...at, words: wordsOfTalk(at, lang) })
          : openConversation(c.conversation)),
      fit: LAST,
    });
    const saidIn = new Set(talks.found.map((f) => f.conversation));
    // Those found by their title alone first, then where it was said.
    const said = [
      ...talks.titled.filter((c) => !saidIn.has(c.conversation)).map((c) => conversation(c)),
      ...talks.found.map((f) => conversation(f, f)),
    ].slice(0, MAX_TALKS);
    const list = [...actions, ...places, ...shown, ...collections, ...rows, ...outside, ...said]
      .sort((a, b) => a.fit - b.fit)
      .slice(0, MAX_SHOWN);
    // Two that say the same are told apart by when each last changed (379).
    const says = (f: Found) => JSON.stringify([f.name, f.beside ?? ""]);
    const times = new Map<string, number>();
    for (const f of list) times.set(says(f), (times.get(says(f)) ?? 0) + 1);
    return list.map((f) => {
      const at = records.rows.find((r) => r.id === f.key)?.updated;
      if (!at || (times.get(says(f)) ?? 0) < 2) return f;
      const when = whenWords(t, lang === "en" ? "en" : "es", deviceZone(), at, Date.now());
      return { ...f, beside: join([f.beside, when]) };
    });
  }, [
    typed,
    pages,
    types,
    records,
    talks.found,
    talks.titled,
    t,
    lang,
    icons,
    phone,
    settings,
    knows,
  ]);
  const active = Math.max(
    0,
    found.findIndex((f) => f.key === chosen),
  );
  const choose = (i: number) => setChosen(found[i]?.key ?? null);
  useEffect(() => setChosen(null), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const go = (f: Found | undefined) => {
    if (!f) return;
    openFind(false);
    f.run();
  };
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) openFind(false);
      }}
    >
      <div
        className="find-box"
        role="dialog"
        aria-modal="true"
        aria-label={t("find.title")}
        ref={focus}
      >
        <div className="find-input">
          <span className="find-icon">
            <Search size={16} strokeWidth={1.8} />
          </span>
          <input
            // biome-ignore lint/a11y/noAutofocus: the search opens to be typed in
            autoFocus
            data-boni-action="entities.search"
            // The arrows move through the list with the focus here: the one marked is said (464).
            role="combobox"
            aria-expanded={found.length > 0}
            aria-controls="find-list"
            aria-autocomplete="list"
            aria-activedescendant={found[active] ? `find-${active}` : undefined}
            maxLength={MAX_QUERY}
            value={query}
            placeholder={t("find.placeholder")}
            aria-label={t("find.placeholder")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const n = found.length || 1;
                choose((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
              } else if (e.key === "Enter") {
                e.preventDefault();
                go(found[active]);
              }
            }}
          />
          {phone && (
            <button
              type="button"
              className="m-icon"
              onClick={() => openFind(false)}
              title={t("settings.close")}
              aria-label={t("settings.close")}
            >
              <X size={22} strokeWidth={1.8} />
            </button>
          )}
        </div>
        <div
          id="find-list"
          className="find-list"
          ref={list}
          role="listbox"
          aria-label={t("find.title")}
        >
          {found.length === 0 && !searching && !failed && (
            <p className="find-none">{t("find.none")}</p>
          )}
          {found.map((f, i) => (
            <button
              key={f.key}
              id={`find-${i}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              data-i={i}
              data-boni-action={f.action}
              className={`find-row${i === active ? " active" : ""}`}
              onMouseEnter={() => choose(i)}
              onClick={() => go(f)}
            >
              <span className="find-icon">{f.icon}</span>
              <span className={`find-name${f.name ? "" : " untitled"}`}>
                {f.name || t("page.untitled")}
              </span>
              {f.beside && <span className="find-path">{f.beside}</span>}
            </button>
          ))}
          {searching && !failed && (
            <div
              className="find-loading"
              role="status"
              aria-busy="true"
              aria-label={t("chart.loading")}
            />
          )}
        </div>
        {kept && (
          <p className="find-kept muted small" role="status">
            {[
              keptWords,
              ...(missing.length ? [t("offline.without", { names: missing.join(", ") })] : []),
            ].join(" · ")}
          </p>
        )}
        {coming.length > 0 && (
          <p className="find-kept muted small" role="status">
            {t("outside.missing", { names: coming.join(", ") })}
          </p>
        )}
        {failed && (
          <LoadFailed
            failed={failed}
            again={() => Promise.all([ask(typed, asked.current), talks.again()])}
            className="find-failed"
          />
        )}
      </div>
    </div>
  );
}

/** What each kind is called, and its icon when it has none of its own. */
const TRASH_KIND = {
  page: "page.trashPage",
  conversation: "page.trashChat",
  automation: "point.kind.flow",
  collection: "point.kind.collection",
  view: "views.one",
} as const;
const TRASH_ICON = {
  row: FileText,
  page: FileText,
  conversation: MessageCircle,
  automation: Workflow,
  collection: Database,
  view: Shapes,
};
/** An automation's versions and a collection's columns are kept: those two only come back (D-145). */
const forGood = (x: TrashItem) => x.kind !== "automation" && x.kind !== "collection";

/** What is said of something in the trash: where it was (its collection, or what it is) and when it was deleted. */
function TrashWhere({ item }: { item: TrashItem }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const where = item.kind === "row" ? item.collection : t(TRASH_KIND[item.kind]);
  return (
    <span className="find-path trash-where">
      {[
        where,
        ...(item.lost ? [t("page.trashLost")] : []),
        ...(item.deleted ? [whenWords(t, lang, deviceZone(), item.deleted, Date.now())] : []),
      ].join(" · ")}
    </span>
  );
}

/** Something in the trash: what it is, where it was and when it went, «Restaurar» and «Borrar para siempre». */
function TrashRow({ item: p }: { item: TrashItem }) {
  const t = useStore((s) => s.t);
  const purge = useStore((s) => s.trashPurge);
  const [asked, setAsked] = useState(false);
  const Icon = TRASH_ICON[p.kind];
  return (
    <div className="find-row static">
      <span className="find-icon">{p.icon || <Icon size={15} strokeWidth={1.8} />}</span>
      <span className={`find-name${p.title ? "" : " untitled"}`}>
        {(p.kind === "row" ? fileName(p.title) : p.title) ||
          t(p.kind === "conversation" ? "chats.untitled" : "page.untitled")}
      </span>
      {!asked && (
        <>
          <TrashWhere item={p} />
          <button
            type="button"
            className="btn ghost small"
            onClick={() => void restoreFromTrash(p)}
          >
            <RotateCcw size={14} strokeWidth={1.8} />
            {t("page.restore")}
          </button>
        </>
      )}
      {purge && forGood(p) && (
        <Sure
          asked={asked}
          setAsked={setAsked}
          sure={t("trash.purgeSure")}
          label={t("trash.purge")}
          icon={<Trash2 size={15} strokeWidth={1.8} />}
          onSure={() => purgeFromTrash(p)}
        />
      )}
    </div>
  );
}

/**
 * Notion's Trash: everything deleted (pages, rows, conversations, automations, collections), the latest first, each with Restore and, where the
 * server can, deleted for good; «Vaciar» takes them all.
 */
export function TrashDialog() {
  useBackLayer();
  const t = useStore((s) => s.t);
  const trash = useStore((s) => s.trash) ?? [];
  const more = useStore((s) => s.trashNext != null);
  const purge = useStore((s) => s.trashPurge);
  const [asked, setAsked] = useState(false);
  // Esc closes only this, not what is open under it (the conversation, a collection).
  const focus = useDialogFocus<HTMLDivElement>(closeTrash);
  // Not «empty» until the deleted columns are known too.
  const noColumns = useStore((s) => s.trashColumns?.length === 0);
  return (
    <div
      className="find-scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) closeTrash();
      }}
    >
      <div
        className="find-box"
        role="dialog"
        aria-modal="true"
        aria-label={t("page.trash")}
        ref={focus}
      >
        <div className="find-head">
          <h2>{t("page.trash")}</h2>
          {purge && (more || trash.some(forGood)) && (
            <Sure
              asked={asked}
              setAsked={setAsked}
              sure={t("trash.emptySure")}
              label={t("trash.empty")}
              onSure={emptyTrash}
            />
          )}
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
            <TrashRow key={p.id} item={p} />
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
