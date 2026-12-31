/**
 * A row as a view of the owner's own draws it (docs/vistas.md §2): Boni's pieces in the order the view says, each with the
 * column its slot has here. Nothing in a view is code, HTML nor a style: a piece this app does not know is not in the list
 * (`ownViewErrors`). Whoever draws the row gives its title and how a value is shown, live or only to be read.
 */
import { amountOf, barPart, type OwnPiece, type OwnViewSpec, slotTakes } from "@boni/views";
import { Star } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import type { DataField, DataRow, DataType, DataValue } from "../core/agent.ts";
import { localeOf, number } from "../core/format.ts";
import { ownColumnsOf } from "../ownViews.ts";
import { useStore } from "../store.ts";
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
}: {
  spec: OwnViewSpec;
  slots: Readonly<Record<string, string>>;
  type: DataType;
  row: DataRow;
  title: ReactNode;
  value: (f: DataField) => ReactNode;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const types = useStore((s) => s.dataTypes);
  const columns = ownColumnsOf(type, types);
  /** The column a slot has here, if it is still there and still fits. */
  const fieldOf = (id: string): DataField | undefined => {
    const slot = spec.slots.find((s) => s.id === id);
    const c = columns.find((x) => x.id === slots[id]);
    return slot && c && slotTakes(slot.kind, c)
      ? type.fields.find((f) => f.id === c.id)
      : undefined;
  };
  const held = (id: string) => {
    const f = fieldOf(id);
    return f ? row.values[f.id] : undefined;
  };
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
        const part = barPart(held(p.slot), typeof p.of === "number" ? p.of : held(p.of));
        if (part === null) return null;
        const says = `${Math.round(part * 100)} %`;
        return (
          <span className="own-bar" role="img" aria-label={`${fieldOf(p.slot)?.name}: ${says}`}>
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
