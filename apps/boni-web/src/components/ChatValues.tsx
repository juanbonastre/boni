/** A value and a call as the conversation and the Bandeja's cards both paint them, with the marks of where it comes from. */
import { PERIODS } from "@boni/views";
import {
  type ConfirmRow,
  type ConfirmView,
  isProposal,
  lowest,
  type Painted,
  type RunAsks,
  reveal,
  textOf,
} from "../core/agent.ts";
import { valueText } from "../core/valueText.ts";
import { catText, type T } from "../i18n.ts";
import { useStore } from "../store.ts";
import { useDayFormat } from "./dayFormat.ts";
import { wantsWords } from "./RunProposalCard.tsx";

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

/** Where a value came from, in words. */
export function provenance(t: T, integrity: string, sources: string[]): string {
  // «Lo escribió el modelo · el modelo» said one thing twice.
  const from = [...new Set(sources)]
    .filter((s) => s !== integrity)
    .map((s) => t(`prov.source.${s}`))
    .join(", ");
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
                // By its name and where it is, never by the id it goes by (D-193).
                <>
                  {reveal(r.detail)}
                  {r.of && <span className="muted small"> · {reveal(r.of)}</span>}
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
