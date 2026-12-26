// The standing notice of what was typed in a tab that was behind (task 211): over something deleted or changed elsewhere.
import { History, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { DataField, DataValue } from "../core/agent.ts";
import { copyText } from "../core/copyText.ts";
import {
  dropHeld,
  type Held,
  keepAsNewPage,
  loadRecordTitle,
  replaceHeld,
  restoreHeld,
  type State,
  toast,
  typedInRow,
  useStore,
} from "../store.ts";
import { ghostText } from "./DatabaseBlock.tsx";
import { Sure } from "./Sure.tsx";

/** What was typed, in words: an option by its name, a related record by its title. */
export function typedText(
  f: DataField,
  v: DataValue,
  titles: Record<string, string>,
  locale: string,
  /** What a related record is called while its title is not here: never by its id (task 334). */
  unnamed?: string,
): string {
  if (f.type === "checkbox") return v === true ? "✓" : "☐";
  if (Array.isArray(v) || f.type === "relation")
    return (Array.isArray(v) ? v : v ? [String(v)] : [])
      .map(
        (x) =>
          f.options?.find((o) => o.id === x)?.name ??
          (titles[x] || (f.relation ? unnamed : null) || x),
      )
      .join(", ");
  if (v && typeof v === "object") return `${v.amount} ${v.currency}`;
  return ghostText(f, v, locale);
}

interface Written {
  values: Record<string, DataValue>;
  body?: string | undefined;
}
/** The titles this window has of the records a value names, wherever they came. */
function titlesIn(s: State, v: DataValue | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of [v].flat()) {
    if (typeof id !== "string") continue;
    const title =
      s.side?.related?.titles[id] ||
      s.related?.titles[id] ||
      Object.values(s.rows).find((r) => r.titles[id])?.titles[id] ||
      s.recordTitles[id];
    if (title) out[id] = title;
  }
  return out;
}
/** What was written in a row, its properties by their names and then the text, to be pasted anywhere. */
function writtenText(s: State, w: Written): string {
  const locale = s.settings.language === "en" ? "en-GB" : "es-ES";
  const fields = s.dataTypes?.flatMap((d) => d.fields) ?? [];
  const lines = Object.entries(w.values).map(([id, v]) => {
    const f = fields.find((x) => x.id === id);
    return f
      ? `${f.name}: ${typedText(f, v, titlesIn(s, v), locale, s.t("db.aRecord"))}`
      : plainText(v);
  });
  return [lines.filter(Boolean).join("\n"), w.body ?? ""].filter(Boolean).join("\n\n");
}
/** What was typed in a column that is gone, with nothing to read it by. */
const plainText = (v: DataValue): string =>
  v === null || v === undefined || typeof v === "object" ? "" : v === true ? "✓" : String(v);

/** «Copiar lo escrito», and whether it could. */
export async function copyWritten(w: Written) {
  const s = useStore.getState();
  toast(s.t((await copyText(writtenText(s, w))) ? "stale.copied" : "stale.copyFailed"));
}

/** One line for each, under the top bar and in its own room, until the person decides: nothing typed goes by itself. */
export function StaleNotice() {
  const held = useStore((s) => s.held);
  if (!held.length) return null;
  return (
    <div className="stale-notices">
      {held.map((h) => (
        <Line
          key={h.kind === "cell" ? `${h.path} ${h.field} ${JSON.stringify(h.typed)}` : h.path}
          held={h}
        />
      ))}
    </div>
  );
}

function Line({ held: h }: { held: Held }) {
  const t = useStore((s) => s.t);
  const [asked, setAsked] = useState(false);
  const locale = useStore((s) => (s.settings.language === "en" ? "en-GB" : "es-ES"));
  const field = useStore((s) =>
    h.kind === "cell"
      ? s.dataTypes?.flatMap((d) => d.fields).find((f) => f.id === h.field)
      : undefined,
  );
  const titles = useStore(useShallow((s) => titlesIn(s, h.kind === "cell" ? h.typed : undefined)));
  const unnamed =
    h.kind === "cell" && field?.type === "relation"
      ? [h.typed].flat().filter((x): x is string => typeof x === "string" && !titles[x])
      : [];
  useEffect(() => {
    for (const id of unnamed) void loadRecordTitle(id, true);
  }, [unnamed.join()]);
  const column = h.kind === "cell" ? h.column : undefined;
  // As the server called it: that id may be a column of another collection. Kept from before the window opened, its
  // column's name comes with the collections.
  const called = h.kind === "cell" ? h.name || (field?.name ?? column?.name) : undefined;
  if (h.kind === "cell" && called === undefined) return null;
  const what =
    h.kind === "cell"
      ? `${called}: ${(field ? typedText(field, h.typed, titles, locale, t("db.aRecord")) : plainText(h.typed)) || t("auto.value.empty")}`
      : h.title || t("page.untitled");
  const Icon = h.kind === "cell" && !column ? History : Trash2;
  const purged = h.kind !== "cell" && h.purged;
  const moved = h.kind === "cell" ? h.moved : undefined;
  const collection = h.kind === "cell" ? undefined : h.collection;
  const said = column
    ? "db.columnGone"
    : h.kind === "cell"
      ? moved === undefined
        ? "db.changed"
        : moved
          ? "waits.why.moved"
          : "waits.why.other"
      : collection
        ? "waits.why.collection"
        : h.kind === "page"
          ? purged
            ? "page.goneForGood"
            : "page.gone"
          : purged
            ? "db.rowGoneForGood"
            : "db.rowGone";
  // The only copy of what was typed: the cross asks for a second press.
  const typed = h.kind !== "cell" ? !h.away : moved !== undefined;
  /** The properties typed, each by its name, then the text. */
  const copyRow = async () => {
    const w =
      h.kind === "cell" ? { values: { [h.field]: h.typed }, body: undefined } : typedInRow(h);
    if (w) await copyWritten(w);
  };
  const action: [label: string, run: () => unknown] | null =
    h.kind === "cell"
      ? moved === undefined
        ? [column ? "page.restore" : "db.changedReplace", () => replaceHeld(h)]
        : ["stale.copy", copyRow]
      : !purged
        ? ["page.restore", () => restoreHeld(h)]
        : h.kind === "page"
          ? ["stale.asPage", () => keepAsNewPage(h)]
          : typed
            ? ["stale.copy", copyRow]
            : null;
  return (
    <div className="stale-notice" role="alert" data-testid="stale-notice">
      <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
      <span className="stale-text">
        <strong>{t(said, { name: moved ?? "" })}</strong>
        {" · "}
        {what}
      </span>
      <span className="stale-actions">
        {action && !asked && (
          <button type="button" className="btn small" onClick={() => void action[1]()}>
            {t(action[0])}
          </button>
        )}
        {collection && typed && !asked && (
          <button type="button" className="btn ghost small" onClick={() => void copyRow()}>
            {t("stale.copy")}
          </button>
        )}
        {typed ? (
          <Sure
            asked={asked}
            setAsked={setAsked}
            sure={t("stale.dropSure")}
            label={t("queue.dismiss")}
            icon={<X size={14} strokeWidth={1.8} />}
            onSure={async () => dropHeld(h)}
          />
        ) : (
          <button
            type="button"
            className="icon-btn"
            title={t("queue.dismiss")}
            aria-label={t("queue.dismiss")}
            onClick={() => dropHeld(h)}
          >
            <X size={14} strokeWidth={1.8} />
          </button>
        )}
      </span>
    </div>
  );
}
