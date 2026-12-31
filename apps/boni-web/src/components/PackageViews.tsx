/**
 * The owner's own views of a package before it is installed (docs/vistas.md §7): each drawn with a made-up row, where every
 * value is the name of its slot, with the code of its calculations and what its buttons change. Nothing in it is asked of
 * the server, so no code of the file has run when he says yes. Its words are somebody else's: plain text (A-01).
 */
import type { OwnPiece, OwnSet, OwnViewSpec, SlotKind } from "@boni/views";
import { useMemo } from "react";
import type { PackagePlan } from "../automations/packages.ts";
import type { DataRow, DataType, DataValue } from "../core/agent.ts";
import type { T } from "../i18n.ts";
import type { Calcs } from "../ownCalcs.ts";
import { useStore } from "../store.ts";
import { CalcsCode, OwnPieces, ownClass } from "./OwnView.tsx";

/** The kind of column each slot is drawn over. */
const COLUMN: Readonly<Record<SlotKind, string>> = {
  any: "text",
  image: "file",
  number: "number",
  text: "text",
  date: "date",
  option: "select",
  check: "checkbox",
  automation: "text",
};
/** Its calculations are not worked out here: their place shows that they wait. */
const NONE: Calcs = { of: () => undefined, failed: [], missed: null, again: () => undefined };

const flat = (pieces: readonly OwnPiece[]): OwnPiece[] =>
  pieces.flatMap((p) => (p.type === "row" ? flat(p.pieces) : [p]));

function sampleOf(spec: OwnViewSpec, title: string): { type: DataType; row: DataRow } {
  const pieces = flat(spec.pieces);
  const values: Record<string, DataValue> = { title };
  const texts = new Set(
    pieces.flatMap((p) =>
      p.type === "button" && "set" in p
        ? Object.values(p.set).filter((x) => typeof x === "string")
        : [],
    ),
  );
  for (const s of spec.slots)
    values[s.id] =
      s.kind === "number" ? 3 : s.kind === "check" ? false : s.kind === "image" ? null : s.name;
  // A bar shows more or less half of its whole.
  for (const p of pieces)
    if (p.type === "bar") {
      if (typeof p.of === "string") values[p.of] = 5;
      else values[p.slot] = p.of * 0.6;
    }
  return {
    row: { id: "sample", values, updated: 0 },
    type: {
      id: "sample",
      name: "",
      icon: "",
      titleField: "title",
      level: "visible",
      rules: [],
      rowUi: { open: false, hidden: [], related: false, folded: [], widths: {}, views: [] },
      fields: [
        { id: "title", name: title, type: "text" },
        ...spec.slots.map((s) => ({
          id: s.id,
          name: s.name,
          type: COLUMN[s.kind],
          ...(s.kind === "option"
            ? { options: [...texts].map((name) => ({ id: name, name })) }
            : {}),
        })),
      ],
    },
  };
}

function Drawn({ spec }: { spec: OwnViewSpec }) {
  const t = useStore((s) => s.t);
  const title = t("auto.pack.views.title");
  const { type, row } = useMemo(() => sampleOf(spec, title), [spec, title]);
  const slots = Object.fromEntries(spec.slots.map((s) => [s.id, s.id]));
  return (
    <div className={`${ownClass(spec)} inside`} style={{ ["--cards" as string]: 1 }}>
      <div className="own-item">
        <OwnPieces
          spec={spec}
          slots={slots}
          type={type}
          row={row}
          calcs={NONE}
          still
          title={<strong className="own-title">{title}</strong>}
          value={(f) => <span className="db-ro">{f.name}</span>}
        />
      </div>
    </div>
  );
}

/** What a button puts in a slot, in words. */
function putWords(t: T, spec: OwnViewSpec, to: OwnSet): string {
  if (typeof to === "boolean") return t(to ? "db.group.yes" : "db.group.no");
  if (typeof to !== "object") return typeof to === "string" ? `«${to}»` : String(to);
  if ("today" in to) return t("auto.pack.views.today");
  return spec.calcs?.find((c) => c.id === to.calc)?.name ?? to.calc;
}

export function PlanViews({ views }: { views: NonNullable<PackagePlan["views"]> }) {
  const t = useStore((s) => s.t);
  if (!views.length) return null;
  const nameOf = (spec: OwnViewSpec, id: string) => spec.slots.find((s) => s.id === id)?.name ?? id;
  return (
    <>
      <h4>{t("auto.pack.part.views")}</h4>
      <p className="muted small">{t("auto.pack.views.note")}</p>
      <ul className="auto-pack-plan">
        {views.map((v) => (
          <li key={v.name}>
            <span>{v.name}</span>
            {v.same ? (
              <span className="muted small">{t("auto.pack.views.same", { name: v.as })}</span>
            ) : (
              <>
                {v.as !== v.name && (
                  <span className="muted small">{t("auto.pack.fn.as", { name: v.as })}</span>
                )}
                <Drawn spec={v.spec} />
                {flat(v.spec.pieces).map((p, i) =>
                  p.type === "button" ? (
                    <span key={`${i}:${p.label}`} className="muted small">
                      {"run" in p
                        ? t("auto.pack.views.starts", { label: p.label })
                        : t("auto.pack.views.sets", {
                            label: p.label,
                            list: Object.entries(p.set)
                              .map(
                                ([id, to]) => `${nameOf(v.spec, id)} = ${putWords(t, v.spec, to)}`,
                              )
                              .join(", "),
                          })}
                    </span>
                  ) : null,
                )}
                <CalcsCode spec={v.spec} />
              </>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
