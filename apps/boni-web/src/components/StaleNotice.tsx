// The standing notice of what was typed in a tab that was behind (task 211): over something deleted or changed elsewhere.
import { History, Trash2, X } from "lucide-react";
import type { DataField, DataValue } from "../core/agent.ts";
import { dropHeld, type Held, replaceHeld, restoreHeld, useStore } from "../store.ts";
import { ghostText } from "./DatabaseBlock.tsx";

/** What was typed, in words: an option by its name, a related record by its title. */
function typedText(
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

/** One line for each, under the top bar and in its own room, until the person decides: nothing typed goes by itself. */
export function StaleNotice() {
  const held = useStore((s) => s.held);
  if (!held.length) return null;
  return (
    <div className="stale-notices">
      {held.map((h) => (
        <Line key={h.kind === "cell" ? `${h.path} ${h.field}` : h.path} held={h} />
      ))}
    </div>
  );
}

function Line({ held: h }: { held: Held }) {
  const t = useStore((s) => s.t);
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
  // Kept from before the window opened: its column's name comes with the collections.
  if (h.kind === "cell" && !field) return null;
  const what =
    h.kind === "cell"
      ? `${field?.name ?? ""}: ${(field && typedText(field, h.typed, titles, locale)) || t("auto.value.empty")}`
      : h.title || t("page.untitled");
  const Icon = h.kind === "cell" ? History : Trash2;
  return (
    <div className="stale-notice" role="alert" data-testid="stale-notice">
      <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
      <span className="stale-text">
        <strong>
          {t(h.kind === "cell" ? "db.changed" : h.kind === "page" ? "page.gone" : "db.rowGone")}
        </strong>
        {" · "}
        {what}
      </span>
      <button
        type="button"
        className="btn small"
        onClick={() => void (h.kind === "cell" ? replaceHeld(h) : restoreHeld(h))}
      >
        {t(h.kind === "cell" ? "db.changedReplace" : "page.restore")}
      </button>
      <button
        type="button"
        className="icon-btn"
        title={t("queue.dismiss")}
        aria-label={t("queue.dismiss")}
        onClick={() => dropHeld(h)}
      >
        <X size={14} strokeWidth={1.8} />
      </button>
    </div>
  );
}
