/**
 * A row as a view of the owner's own draws it (docs/vistas.md §2): Boni's pieces in the order the view says, each with the
 * column its slot has here. Nothing in a view is code, HTML nor a style: a piece this app does not know is not in the list
 * (`ownViewErrors`). Whoever draws the row gives its title and how a value is shown, live or only to be read.
 */
import { amountOf, barPart, isAutomation, type OwnPiece, type OwnViewSpec } from "@boni/views";
import { Star } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { startFromView } from "../automations/pagePress.ts";
import type { DataField, DataRow, DataType, DataValue } from "../core/agent.ts";
import { localeOf, number } from "../core/format.ts";
import { type Calcs, slotFields, wouldPut } from "../ownCalcs.ts";
import { editRowValues, useStore } from "../store.ts";
import { OwnImage } from "./Images.tsx";

const blank = (v: DataValue | undefined) =>
  v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** The grid or the list its rows go in. */
export const ownClass = (spec: OwnViewSpec) =>
  spec.shape === "rows" ? "own-rows" : `own-cards ${spec.size ?? "m"}`;

export function OwnPieces({
  spec,
  slots,
  type,
  row,
  title,
  value,
  calcs,
  still = false,
}: {
  spec: OwnViewSpec;
  slots: Readonly<Record<string, string>>;
  type: DataType;
  row: DataRow;
  title: ReactNode;
  value: (f: DataField) => ReactNode;
  calcs: Calcs;
  /** Only shown: its buttons are not pressed. */
  still?: boolean;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const types = useStore((s) => s.dataTypes);
  const fields = slotFields(spec, slots, type, types);
  /** The column a slot has here, if it is still there and still fits. */
  const fieldOf = (id: string): DataField | undefined => fields.get(id);
  const calcOf = (id: string) => spec.calcs?.find((c) => c.id === id);
  /** What it is called: a column by its name, a calculation by its own. */
  const nameOf = (id: string) => calcOf(id)?.name ?? fieldOf(id)?.name;
  const held = (id: string) => {
    if (calcOf(id)) return calcs.of(row, id);
    const f = fieldOf(id);
    return f ? row.values[f.id] : undefined;
  };
  /** A calculation still waited for: its place says so, and nothing jumps when it comes. */
  const waits = (id: unknown) =>
    typeof id === "string" && !!calcOf(id) && calcs.of(row, id) === undefined;
  const draw = (p: OwnPiece): ReactNode => {
    switch (p.type) {
      case "title":
        return title;
      case "image": {
        const f = fieldOf(p.slot);
        // With no column there is no image to wait for; a row without its own keeps the place, so the cards stay even.
        if (!f) return null;
        const v = held(p.slot);
        const one = Array.isArray(v) ? v[0] : v;
        const of =
          typeof one !== "string" || !one ? null : f.type === "file" ? { sha: one } : { row: one };
        return <OwnImage of={of} height={p.height ?? "m"} />;
      }
      case "value": {
        const calc = calcOf(p.slot);
        if (calc) {
          const v = calcs.of(row, p.slot);
          if (v === null) return null;
          // Its place while it is worked out, so that nothing jumps when it comes.
          const says =
            v === undefined
              ? "…"
              : typeof v === "number"
                ? number(v, 2, localeOf(lang))
                : typeof v === "boolean"
                  ? t(v ? "db.group.yes" : "db.group.no")
                  : v;
          return (
            <div className={`own-value db-card-prop ${p.look ?? ""}`} title={calc.name}>
              {p.named && (
                <span className="db-card-name" aria-hidden="true">
                  {calc.name}
                </span>
              )}
              <span className="db-ro">{says}</span>
            </div>
          );
        }
        const f = fieldOf(p.slot);
        // A box says something also when nobody has touched it.
        if (!f || (blank(row.values[f.id]) && f.type !== "checkbox")) return null;
        return (
          <div className={`own-value db-card-prop ${p.look ?? ""}`} title={f.name}>
            {p.named && (
              <span className="db-card-name" aria-hidden="true">
                {f.name}
              </span>
            )}
            {value(f)}
          </div>
        );
      }
      case "stars": {
        if (waits(p.slot)) return <span className="own-stars">…</span>;
        const n = amountOf(held(p.slot));
        if (n === null) return null;
        const of = p.of ?? 5;
        const on = Math.min(of, Math.max(0, Math.round(n)));
        const says = t("views.stars", { n: number(n, 1, localeOf(lang)), of });
        return (
          <span className="own-stars" role="img" aria-label={says} title={says}>
            {Array.from({ length: of }, (_, i) => (
              <Star key={i} size={14} strokeWidth={1.6} className={i < on ? "on" : undefined} />
            ))}
          </span>
        );
      }
      case "bar": {
        if (waits(p.slot) || waits(p.of))
          return (
            <span className="own-bar">
              <span className="own-bar-line" />
              <span className="own-bar-says">…</span>
            </span>
          );
        const part = barPart(held(p.slot), typeof p.of === "number" ? p.of : held(p.of));
        if (part === null) return null;
        const says = `${Math.round(part * 100)} %`;
        return (
          <span className="own-bar" role="img" aria-label={`${nameOf(p.slot)}: ${says}`}>
            <span className="own-bar-line">
              <span
                style={{ width: `${part * 100}%`, background: `var(--opt-${p.color ?? "blue"})` }}
              />
            </span>
            <span className="own-bar-says">{says}</span>
          </span>
        );
      }
      case "note":
        return <span className={`own-note ${p.look ?? ""}`}>{p.text}</span>;
      case "button": {
        if ("run" in p) {
          const flow = slots[p.run];
          // With none picked there is nothing to press; the conversation shows where it would be.
          if (!still && !isAutomation(flow)) return null;
          return <Start flow={still ? undefined : flow} type={type.id} row={row} label={p.label} />;
        }
        const puts = wouldPut(p.set, fields, type, row, (id) => calcs.of(row, id));
        if (!puts) return null;
        return <Press type={type.id} row={row} label={p.label} puts={still ? "waiting" : puts} />;
      }
      case "line":
        return <span className="own-line" />;
      case "row": {
        const inside = p.pieces.map((x) => draw(x));
        return inside.some(Boolean) ? (
          <div className="own-row">
            {inside.map((x, i) => (
              <Fragment key={i}>{x}</Fragment>
            ))}
          </div>
        ) : null;
      }
    }
  };
  const drawn = (list: readonly OwnPiece[]) =>
    list.map((p, i) => <Fragment key={i}>{draw(p)}</Fragment>);
  if (spec.shape === "cards") return <>{drawn(spec.pieces)}</>;
  // Across the whole width, its images on the left and the rest beside them.
  return (
    <>
      {drawn(spec.pieces.filter((p) => p.type === "image"))}
      <div className="own-beside">{drawn(spec.pieces.filter((p) => p.type !== "image"))}</div>
    </>
  );
}

function Press({
  type,
  row,
  label,
  puts,
}: {
  type: string;
  row: DataRow;
  label: string;
  puts: Exclude<ReturnType<typeof wouldPut>, null>;
}) {
  const t = useStore((s) => s.t);
  const [busy, setBusy] = useState(false);
  const none = typeof puts === "string";
  return (
    <button
      type="button"
      className="btn small own-button"
      // Not `disabled`: the focus stays on it once pressed, when there is nothing more to change.
      aria-disabled={busy || none}
      onClick={() => {
        if (busy || none) return;
        setBusy(true);
        void editRowValues(
          type,
          row.id,
          Object.fromEntries(puts.map((x) => [x.field, x.value])),
          t("views.pressed", { label }),
        ).finally(() => setBusy(false));
      }}
    >
      {label}
    </button>
  );
}

/** A button that starts an automation with its row; one at a time of the same, whatever row it is of. */
function Start({
  flow,
  type,
  row,
  label,
}: {
  flow: string | undefined;
  type: string;
  row: DataRow;
  label: string;
}) {
  // One in a mother's view is of its own collection.
  const key = useStore((s) => s.dataTypes?.find((x) => x.id === (row.type ?? type))?.key);
  const running = useStore((s) => !!flow && !!s.starting[`row:${flow}`]);
  const [asking, setAsking] = useState(false);
  const none = running || asking || !flow || !key;
  return (
    <button
      type="button"
      className="btn small own-button"
      aria-disabled={none}
      aria-busy={running || asking}
      data-boni-action="automations.run"
      onClick={() => {
        if (none) return;
        setAsking(true);
        void startFromView(flow, key, row.id).finally(() => setAsking(false));
      }}
    >
      {label}
    </button>
  );
}

/** Under the rows: which of its calculations fail and why, or that they could not be asked for. */
export function CalcsSaid({ calcs }: { calcs: Calcs }) {
  const t = useStore((s) => s.t);
  if (calcs.missed)
    return (
      <p className="own-calcs-said" role="status">
        {t(`views.calcs.${calcs.missed}`)}{" "}
        <button type="button" className="link-btn" onClick={calcs.again}>
          {t("load.again")}
        </button>
      </p>
    );
  if (!calcs.failed.length) return null;
  return (
    <div className="own-calcs-said" role="status">
      {calcs.failed.map((f) => (
        <p key={f.name}>
          {t(f.limit ? "views.calcs.limit" : "views.calcs.failed", { name: f.name, why: f.why })}{" "}
          {f.limit && (
            <button type="button" className="link-btn" onClick={calcs.again}>
              {t("load.again")}
            </button>
          )}
        </p>
      ))}
    </div>
  );
}

/** What it works out and with which code: he sees it before he saves it, and in «Tus vistas». */
export function CalcsCode({ spec }: { spec: OwnViewSpec }) {
  const t = useStore((s) => s.t);
  if (!spec.calcs?.length) return null;
  return (
    <details className="own-calcs">
      <summary>{t("views.calcs")}</summary>
      <dl>
        {spec.calcs.map((c) => (
          <Fragment key={c.id}>
            <dt>{c.name}</dt>
            <dd>
              <code>{c.code}</code>
            </dd>
          </Fragment>
        ))}
      </dl>
    </details>
  );
}
