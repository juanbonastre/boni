/**
 * A collection someone else of this server shared with this account (docs/datos.md §12.3, D-139): its records with the
 * columns they chose, read again by itself every few seconds, and, as far as they let, adding, ticking, changing and
 * deleting. It stays theirs, in their store: nothing of it is kept on this device, and Boni here does not know it.
 */
import { Database, Plus, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DataField, SharedAt } from "../core/agent.ts";
import { ApiError } from "../core/api.ts";
import { readCell } from "../core/cellInput.ts";
import { shownText } from "../core/cellText.ts";
import { localeOf } from "../core/format.ts";
import { failedOf, type NotLoaded } from "../core/notLoaded.ts";
import {
  draftKey,
  draftOf,
  newDraft,
  type SharedCollection,
  type SharedRow,
  type SharedRows,
  setSharedDraft,
  sharedDraft,
  useSharedDraft,
  useSharedDrafts,
} from "../core/shared.ts";
import { agentApi, loadShared, memoriesKey, toast, useStore } from "../store.ts";
import { LoadFailed } from "./LoadFailed.tsx";
import { Part } from "./Part.tsx";
import { SharedLeft } from "./SharedLeft.tsx";
import { SharedRowForm } from "./SharedRowForm.tsx";
import { NEW, refusedShared, saidAdded, saidValue } from "./sharedWords.ts";
import { ThingIcon } from "./ThingIcon.tsx";
import { LargeHeading } from "./titleInView.tsx";

/** How often what others change is asked for: only its mark, which costs the server nothing while it is the same. */
const EVERY_MS = 15_000;
/** Rows drawn at first, and with each «Ver más». */
const SHOWN = 200;
/** From how many rows on there is something to look for. */
const FINDABLE = 10;
/** The collection with all its rows, asked again while it is on the screen. */
function useSharedRows(at: SharedAt) {
  const { id } = at;
  const owner = at.owner.id;
  const back = useStore((s) => s.back);
  const of = useStore(memoriesKey);
  const [data, setData] = useState<SharedRows | null>(null);
  const [failed, setFailed] = useState<NotLoaded | "gone" | null>(null);
  /** The question whose answer counts: one from before a change made here would undo it on the screen. */
  const asked = useRef(0);
  const mark = useRef<string | null>(null);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    const here = { owner: { id: owner, name: "" }, id };
    try {
      const first = await agentApi.sharedRows(here, { mark: mark.current });
      if (mine !== asked.current) return;
      if (first) {
        const rows = [...first.rows];
        for (let { next } = first; next; ) {
          const more = await agentApi.sharedRows(here, { after: next });
          if (mine !== asked.current) return;
          rows.push(...(more?.rows ?? []));
          next = more?.next ?? null;
        }
        // One made between two of the questions comes in both.
        const once = [...new Map(rows.map((r) => [r.id, r])).values()];
        mark.current = first.mark;
        setData({ ...first, rows: once });
      }
      setFailed(null);
    } catch (e) {
      if (mine !== asked.current) return;
      const gone = e instanceof ApiError && e.status === 404;
      if (gone) {
        mark.current = null;
        void loadShared();
      }
      setFailed(gone ? "gone" : failedOf(e));
    }
  }, [owner, id, of]);
  useEffect(() => {
    void load();
    const look = () => document.visibilityState === "visible" && void load();
    const every = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      asked.current++;
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
    };
  }, [load, back]);
  /** What a change made here leaves on the screen, until the next answer says the same. */
  const now = useCallback((change: (rows: SharedRow[]) => SharedRow[]) => {
    asked.current++;
    mark.current = null;
    setData((d) => d && { ...d, rows: change(d.rows) });
  }, []);
  return { data, failed, load, now };
}

export function SharedView({
  owner,
  type,
  mobile = false,
}: {
  owner: number;
  type: string;
  mobile?: boolean;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const of = useStore(memoriesKey);
  const at = useMemo(() => ({ owner: { id: owner, name: "" }, id: type }), [owner, type]);
  const { data, failed, load, now } = useSharedRows(at);
  /** The form open: a record's id, or `NEW`. */
  const [open, setOpen] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [most, setMost] = useState(SHOWN);
  const found = useMemo(() => {
    if (!data) return [];
    const words = plain(query).split(/\s+/).filter(Boolean);
    if (!words.length) return data.rows;
    return data.rows.filter((r) => {
      const said = plain(
        data.collection.fields.map((f) => shownText(f, r.values[f.id] ?? null, {}, lang)).join(" "),
      );
      return words.every((w) => said.includes(w));
    });
  }, [data, query, lang]);
  /** What was written here and has no place of its own on the screen any more. */
  const drafts = useSharedDrafts();
  const left = Object.entries(drafts).filter(([key]) => {
    const d = draftOf(key);
    if (d.of !== of || d.owner !== owner || d.id !== type || d.row === open) return false;
    if (failed === "gone") return true;
    if (!data) return false;
    return d.row === NEW
      ? data.collection.level === "read"
      : !data.rows.some((r) => r.id === d.row);
  });
  const page = "content page-doc shared-page";
  if (!data)
    return (
      <div className={page}>
        <div className="doc">
          {failed === "gone" ? (
            <>
              <p className="shared-none" role="status">
                {t("shared.gone")}
              </p>
              <SharedLeft left={left} />
            </>
          ) : failed ? (
            <LoadFailed failed={failed} again={load} />
          ) : (
            <div
              className="page-loading"
              role="status"
              aria-busy="true"
              aria-label={t("chart.loading")}
            />
          )}
        </div>
      </div>
    );
  const { collection: c, rows } = data;
  const put = (row: SharedRow) =>
    now((all) =>
      all.some((r) => r.id === row.id)
        ? all.map((r) => (r.id === row.id ? row : r))
        : [row, ...all],
    );
  const drop = (id: string) => now((all) => all.filter((r) => r.id !== id));
  const openRow = open === null || open === NEW ? null : rows.find((r) => r.id === open);
  const list = { c, rows: found.slice(0, most), open: setOpen, put, again: load };
  return (
    <div className={page}>
      <div className="doc">
        <LargeHeading>
          <ThingIcon of={c} size={26} none={null} />
          {c.name}
        </LargeHeading>
        <p className="shared-by">{t(`shared.by.${c.level}`, { name: c.owner.name })}</p>
        {failed === "gone" ? (
          <p className="shared-none" role="status">
            {t("shared.gone")}
          </p>
        ) : (
          <>
            {failed && <LoadFailed failed={failed} again={load} />}
            {c.level !== "read" && (
              <QuickAdd c={c} put={put} drop={drop} more={() => setOpen(NEW)} />
            )}
            {rows.length > FINDABLE && (
              <label className="shared-find">
                <Search size={16} strokeWidth={1.8} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  placeholder={t("list.search")}
                  aria-label={t("list.search")}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setMost(SHOWN);
                  }}
                />
              </label>
            )}
            {!found.length ? (
              <p className="shared-none">{t(rows.length ? "find.none" : "shared.empty")}</p>
            ) : mobile ? (
              <SharedList {...list} />
            ) : (
              <SharedTable {...list} />
            )}
            {found.length > most && (
              <button type="button" className="btn small" onClick={() => setMost(most + SHOWN)}>
                {t("shared.more", { n: most, all: found.length })}
              </button>
            )}
          </>
        )}
        <SharedLeft left={left} />
      </div>
      {open !== null && (
        <Part look="over" close={() => setOpen(null)}>
          <SharedRowForm
            key={open}
            c={c}
            row={openRow ?? null}
            isNew={open === NEW}
            draft={draftKey(of, c, open)}
            put={put}
            drop={drop}
            again={load}
            onClose={() => setOpen(null)}
          />
        </Part>
      )}
    </div>
  );
}

/** Without case or accents, for a search. */
const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, () => "")
    .toLowerCase();

interface ListProps {
  c: SharedCollection;
  rows: SharedRow[];
  open: (id: string) => void;
  put: (row: SharedRow) => void;
  again: () => Promise<void>;
}

/** The kinds a name can be typed for at once; any other is written in the form. */
const TYPED = new Set(["text", "longtext", "number", "url", "email", "phone"]);

/** A record by its name alone, as a list is written; with more columns, the rest in the form. */
function QuickAdd({
  c,
  put,
  drop,
  more,
}: {
  c: SharedCollection;
  put: (row: SharedRow) => void;
  drop: (id: string) => void;
  more: () => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const key = draftKey(useStore(memoriesKey), c, NEW);
  const draft = useSharedDraft(key);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = c.fields.find((f) => f.id === c.title);
  // One with an amount asks first whether it was spent or earned, as its owner's does (D-144): in the form.
  const quick = !!field && TYPED.has(field.type) && !c.signed;
  const typed = field ? draft?.typed[field.id] : undefined;
  const words = typeof typed === "string" ? typed : "";
  const write = (text: string) => {
    if (!field) return;
    setError(null);
    const had = sharedDraft(key) ?? newDraft(c, null);
    const { [field.id]: _, ...rest } = had.typed;
    setSharedDraft(key, {
      ...had,
      typed: text ? { ...rest, [field.id]: text } : rest,
    });
  };
  const add = async () => {
    if (busy || !field || !draft || !words.trim()) return input.current?.focus();
    // More of it was written in the form: it goes whole, from there.
    if (Object.keys(draft.typed).length > 1 || draft.body) return more();
    const read = readCell(field, words, { lang });
    if (!read.ok) return more();
    setBusy(true);
    try {
      const row = await agentApi.addSharedRow(c, {
        id: draft.id,
        values: { [field.id]: read.value },
      });
      setSharedDraft(key, null);
      if (row) put(row);
      saidAdded(c, row, drop);
    } catch (e) {
      setError(refusedShared(t, e, c));
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };
  return (
    <div className="shared-add">
      {quick && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <input
            ref={input}
            className="input"
            value={words}
            enterKeyHint="done"
            placeholder={t(c.level === "write" ? "shared.add" : "shared.propose")}
            aria-label={t(c.level === "write" ? "shared.add" : "shared.propose")}
            aria-invalid={!!error}
            readOnly={busy}
            onChange={(e) => write(e.target.value)}
          />
          <button type="submit" className="btn primary" aria-disabled={busy || !words.trim()}>
            <Plus size={15} strokeWidth={2} />
            {t(c.level === "write" ? "shared.addDo" : "shared.proposeDo")}
          </button>
        </form>
      )}
      {(!quick || c.fields.length > 1 || c.text) && (
        <button type="button" className="btn" onClick={more}>
          {t(quick ? "shared.addMore" : c.level === "write" ? "shared.add" : "shared.propose")}
        </button>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A box ticked where it is; it goes back when it could not be. */
function Tick({
  c,
  row,
  f,
  put,
  again,
}: Pick<ListProps, "c" | "put" | "again"> & { row: SharedRow; f: DataField }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const [going, setGoing] = useState<boolean | null>(null);
  const was = row.values[f.id] === true;
  const name = saidValue(titleOf(c), row.values[c.title], localeOf(lang)) || t("page.untitled");
  const tick = async () => {
    if (going !== null || c.level === "read") return;
    setGoing(!was);
    try {
      const now = await agentApi.saveSharedRow(c, row.id, {
        values: { [f.id]: !was },
        // Not ticked is no value, or a no.
        was: { [f.id]: was ? [true] : [null, false] },
      });
      if (now) put(now);
      else toast(t("shared.proposed", { name: c.owner.name }));
    } catch (e) {
      toast(refusedShared(t, e, c));
      if (e instanceof ApiError) await again();
    } finally {
      setGoing(null);
    }
  };
  return (
    <input
      type="checkbox"
      className="blk-check"
      checked={going ?? was}
      disabled={c.level === "read"}
      aria-label={`${f.name}: ${name}`}
      onChange={() => void tick()}
    />
  );
}
const titleOf = (c: SharedCollection): DataField =>
  c.fields.find((f) => f.id === c.title) ?? { id: c.title, name: "", type: "text" };

function RowName({ c, row }: { c: SharedCollection; row: SharedRow }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const half = draftKey(useStore(memoriesKey), c, row.id) in useSharedDrafts();
  return (
    <>
      {saidValue(titleOf(c), row.values[c.title], localeOf(lang)) || t("page.untitled")}
      {half && <span className="shared-half">{t("shared.half")}</span>}
    </>
  );
}

function SharedTable({ c, rows, open, put, again }: ListProps) {
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  const rest = c.fields.filter((f) => f.id !== c.title);
  const number = (f: DataField) => ["number", "money", "duration"].includes(f.type);
  return (
    <div className="shared-table-box">
      <table className="shared-table">
        <thead>
          <tr>
            <th>{titleOf(c).name}</th>
            {rest.map((f) => (
              <th key={f.id} className={number(f) ? "num" : undefined}>
                {f.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} data-shared-row={r.id}>
              <td>
                <button type="button" className="shared-name" onClick={() => open(r.id)}>
                  <RowName c={c} row={r} />
                </button>
              </td>
              {rest.map((f) => (
                <td key={f.id} className={number(f) ? "num" : undefined}>
                  {f.type === "checkbox" ? (
                    <Tick c={c} row={r} f={f} put={put} again={again} />
                  ) : (
                    <span className="shared-value">{saidValue(f, r.values[f.id], locale)}</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** On the phone: the first box to tick, the name and the rest of what it says under it. */
function SharedList({ c, rows, open, put, again }: ListProps) {
  const lang = useStore((s) => s.settings.language);
  const locale = localeOf(lang);
  const box = c.fields.find((f) => f.type === "checkbox");
  const rest = c.fields.filter((f) => f.id !== c.title && f.type !== "checkbox");
  return (
    <ul className="m-group shared-list">
      {rows.map((r) => {
        const sub = rest
          .map((f) => saidValue(f, r.values[f.id], locale))
          .filter(Boolean)
          .join(" · ");
        const done = !!box && r.values[box.id] === true;
        return (
          <li key={r.id} className="m-item" data-shared-row={r.id}>
            {box && (
              <span className="shared-tick">
                <Tick c={c} row={r} f={box} put={put} again={again} />
              </span>
            )}
            <button type="button" className="m-item-main" onClick={() => open(r.id)}>
              <span className={`m-item-title${done ? " done" : ""}`}>
                <RowName c={c} row={r} />
              </span>
              {sub && <span className="m-item-sub">{sub}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Whose it is and its name, on the top bar. */
export function SharedCrumbs() {
  const t = useStore((s) => s.t);
  const view = useStore((s) => s.view);
  const c = useSharedWithMe().find(
    (x) => view.kind === "shared" && x.owner.id === view.owner && x.id === view.type,
  );
  return (
    <span className="crumbs">
      <span className="crumb-part">
        <span className="crumb">{t("shared.section")}</span>
        <span className="crumb-sep">/</span>
      </span>
      <span className="crumb current">{c?.name ?? ""}</span>
    </span>
  );
}

const NONE: SharedCollection[] = [];
/**
 * What others share with this account; none of another account. One that is not shared any more stays while something
 * written there was not saved: it is the way to it.
 */
export function useSharedWithMe(): SharedCollection[] {
  const of = useStore(memoriesKey);
  const list = useStore((s) => (s.shared?.of === of ? s.shared.list : NONE));
  const drafts = useSharedDrafts();
  return useMemo(() => {
    const all = [...list];
    for (const [key, { c }] of Object.entries(drafts))
      if (draftOf(key).of === of && !all.some((x) => x.id === c.id && x.owner.id === c.owner.id))
        all.push(c);
    return all;
  }, [list, drafts, of]);
}
export const SharedIcon = ({ c, size }: { c: SharedCollection; size: number }) => (
  <ThingIcon of={c} size={size} none={Database} className="page-icon" />
);
