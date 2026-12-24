// The standing notice of what was typed in a tab that was behind (task 211): over something deleted or changed elsewhere.
import { History, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { DataField, DataValue } from "../core/agent.ts";
import { copyText } from "../core/copyText.ts";
import {
  dropHeld,
  type Held,
  keepAsNewPage,
  replaceHeld,
  restoreHeld,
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
): string {
  if (f.type === "checkbox") return v === true ? "✓" : "☐";
  if (Array.isArray(v) || f.type === "relation")
    return (Array.isArray(v) ? v : v ? [String(v)] : [])
      .map((x) => f.options?.find((o) => o.id === x)?.name ?? titles[x] ?? x)
      .join(", ");
  if (v && typeof v === "object") return `${v.amount} ${v.currency}`;
  return ghostText(f, v, locale);
}

/** What was typed in a column that is gone, with nothing to read it by. */
const plainText = (v: DataValue): string =>
  v === null || v === undefined || typeof v === "object" ? "" : v === true ? "✓" : String(v);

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
  const rows = useStore((s) => s.rows);
  const titles = Object.assign({}, ...Object.values(rows).map((r) => r.titles)) as Record<
    string,
    string
  >;
  const column = h.kind === "cell" ? h.column : undefined;
  // Kept from before the window opened: its column's name comes with the collections.
  if (h.kind === "cell" && !field && !column) return null;
  const what =
    h.kind === "cell"
      ? `${field?.name ?? column?.name ?? ""}: ${(field ? typedText(field, h.typed, titles, locale) : plainText(h.typed)) || t("auto.value.empty")}`
      : h.title || t("page.untitled");
  const Icon = h.kind === "cell" && !column ? History : Trash2;
  const purged = h.kind !== "cell" && h.purged;
  const said = column
    ? "db.columnGone"
    : h.kind === "cell"
      ? "db.changed"
      : h.kind === "page"
        ? purged
          ? "page.goneForGood"
          : "page.gone"
        : purged
          ? "db.rowGoneForGood"
          : "db.rowGone";
  // The only copy of what was typed: the cross asks for a second press.
  const typed = h.kind !== "cell" && !h.away;
  /** The properties typed, each by its name, then the text. */
  const copyRow = async () => {
    const w = typedInRow(h);
    if (!w) return;
    const fields = useStore.getState().dataTypes?.flatMap((d) => d.fields) ?? [];
    const lines = Object.entries(w.values).map(([id, v]) => {
      const f = fields.find((x) => x.id === id);
      return f ? `${f.name}: ${typedText(f, v, titles, locale)}` : plainText(v);
    });
    const text = [lines.join("\n"), w.body ?? ""].filter(Boolean).join("\n\n");
    toast(t((await copyText(text)) ? "stale.copied" : "stale.copyFailed"));
  };
  const action: [label: string, run: () => unknown] | null =
    h.kind === "cell"
      ? [column ? "page.restore" : "db.changedReplace", () => replaceHeld(h)]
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
        <strong>{t(said)}</strong>
        {" · "}
        {what}
      </span>
      <span className="stale-actions">
        {action && !asked && (
          <button type="button" className="btn small" onClick={() => void action[1]()}>
            {t(action[0])}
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
