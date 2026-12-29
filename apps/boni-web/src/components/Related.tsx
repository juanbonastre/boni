import { ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { RelatedGroup } from "../core/agent.ts";
import { titleShown } from "../core/fileName.ts";
import {
  askRelated,
  moreRelated,
  openRow,
  openRowBeside,
  relatedAgain,
  relatedAsked,
  toggleRelated,
  toggleRelatedGroup,
  useStore,
} from "../store.ts";
import { useBeside, type useOpenRow } from "./beside.ts";
import { putQuietly, useOnScreen } from "./useOnScreen.ts";

/** How often what points to an open row is asked for again when it did not come. */
const AGAIN_MS = 10_000;

/**
 * The titles of what the open row points to; and its «Relacionado» and those titles say what changes, here or
 * elsewhere, while it is open (A-63, task 334): what they were read from is looked at as a page's figures are.
 */
export function useRelated(at: ReturnType<typeof useOpenRow>): Record<string, string> {
  const id = at?.id ?? "";
  const related = at?.related;
  const type = useStore((s) => s.dataTypes?.find((x) => x.id === at?.type));
  const table = useStore((s) => (at ? s.rows[at.type]?.titles : undefined));
  const titles = { ...table, ...related?.titles };
  const again = async () => putQuietly(await relatedAgain(id));
  const made = useOnScreen(again);
  made.current = new Map(related?.made ? [["related", related.made]] : []);
  // Something of theirs written in this window: at once.
  const reads = related?.made?.reads ?? [];
  const of = `${id} ${reads.join()}`;
  const tick = useStore((s) =>
    reads.reduce((n, x) => n + (s.rowTicks[x] ?? 0), reads.length ? s.refreshTick : 0),
  );
  const was = useRef({ of, tick });
  useEffect(() => {
    const before = was.current;
    was.current = { of, tick };
    // It fails with no network: what is on the screen stays, and what changed is heard of again.
    if (before.of === of && tick !== before.tick) void again().catch(() => {});
  }, [of, tick]);
  // The row came to point to a record none of whose names is here (changed elsewhere, an Undo).
  const unnamed = (type?.fields ?? [])
    .filter((f) => f.type === "relation")
    .flatMap((f) => [at?.row?.values[f.id]].flat())
    .filter((x) => typeof x === "string" && titles[x] === undefined)
    .join();
  useEffect(() => {
    if (unnamed && related) void askRelated(id);
  }, [unnamed, !related]);
  // Its answer failed as the row opened: with none, nothing would say what changes, and it is asked for again.
  const lacks = !!at?.row && !related;
  useEffect(() => {
    if (!lacks) return;
    const timer = setInterval(() => void askRelated(id), AGAIN_MS);
    return () => clearInterval(timer);
  }, [lacks, id]);
  return titles;
}

/**
 * A row's «Relacionado» (decided 2026-10-29): what points to it from other collections, made from the relations (a
 * person's projects, movements and debts; a project's tasks and events), where Obsidian's views used to list them.
 * One folded line with the counts, as the properties are (a note opens on its text); open, one group per collection
 * and field, newest first, each row opening its page. Each group folds by its name too (decided 2026-10-30), and the
 * collection keeps what was open for all its rows, on every device.
 */
export function RelatedSection({
  id,
  type,
  groups,
  missing = [],
}: {
  /** The row it is of. */
  id: string;
  type: string;
  groups: RelatedGroup[];
  /** Without network, the collections that may point to it and are not on this device (docs/datos.md DT-46). */
  missing?: readonly string[];
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const ui = useStore((s) => s.dataTypes?.find((x) => x.id === type)?.rowUi);
  const types = useStore((s) => s.dataTypes);
  // From the row beside its table, there too: the table stays.
  const go = useBeside() ? openRowBeside : openRow;
  const open = ui?.related === true;
  const folded = new Set(ui?.folded ?? []);
  const day = (d: string) =>
    new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${d}T12:00:00Z`));
  return (
    <>
      <button
        type="button"
        className={`row-props-toggle row-related-toggle${open ? " open" : ""}`}
        aria-expanded={open}
        onClick={() => toggleRelated(type)}
      >
        <ChevronRight size={14} strokeWidth={2} />
        <span>{t("row.related")}</span>
        <span className="row-related-counts">
          {groups.map((g) => (
            <span key={`${g.type}:${g.field}`}>
              {g.collection} <b>{g.count}</b>
            </span>
          ))}
          {missing.length > 0 && <span>{t("offline.without", { names: missing.join(", ") })}</span>}
        </span>
      </button>
      {open && (
        <div className="row-related">
          {groups.map((g) => {
            const key = `${g.type}:${g.field}`;
            const shut = folded.has(key);
            return (
              <section key={key} className="row-related-group">
                <h4>
                  <button
                    type="button"
                    className={`row-related-head${shut ? "" : " open"}`}
                    aria-expanded={!shut}
                    onClick={() => toggleRelatedGroup(type, key)}
                  >
                    <ChevronRight size={13} strokeWidth={2} />
                    {g.icon && <span aria-hidden="true">{g.icon} </span>}
                    {g.collection}
                    <span className="muted">
                      {" "}
                      · {t("row.relatedVia", { field: g.fieldName })} · {g.count}
                    </span>
                  </button>
                </h4>
                {!shut && (
                  <>
                    <ul data-group={key}>
                      {g.rows.map((r) => (
                        <li key={r.id}>
                          <button
                            type="button"
                            className="row-related-row"
                            onClick={() => void go(g.type, r.id)}
                          >
                            <span className="row-related-title">
                              {titleShown(
                                types?.find((x) => x.id === g.type),
                                r.title,
                              ) || t("page.untitled")}
                            </span>
                            {r.date && <span className="muted">{day(r.date)}</span>}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <MoreRelated id={id} group={g} />
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}

/** What is left of a group, and the press that brings more of it (task 344). */
function MoreRelated({ id, group: g }: { id: string; group: RelatedGroup }) {
  const t = useStore((s) => s.t);
  const [busy, setBusy] = useState(false);
  const at = useRef<HTMLButtonElement>(null);
  const n = g.count - g.rows.length;
  if (n <= 0) return null;
  const key = `${g.type}:${g.field}`;
  // A server from before gives the first fifty whatever it is asked for.
  if (!busy && relatedAsked(id, key) > g.rows.length)
    return <p className="muted small">{t("row.relatedMore", { n })}</p>;
  const more = async () => {
    if (busy) return;
    const list = at.current?.parentElement?.querySelector(`ul[data-group="${CSS.escape(key)}"]`);
    const had = g.rows.length;
    setBusy(true);
    await moreRelated(id, key, had);
    setBusy(false);
    // With the last ones the button goes: the focus is on the first that came, never lost.
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      list?.querySelectorAll<HTMLElement>("button")[had]?.focus({ preventScroll: true });
    });
  };
  return (
    <button
      ref={at}
      type="button"
      className="db-add-row row-related-more"
      aria-busy={busy}
      onClick={() => void more()}
    >
      {busy ? t("db.loading") : t("db.loadMore", { n })}
    </button>
  );
}
