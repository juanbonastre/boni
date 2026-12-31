/**
 * «Valores» of a list, in its column's menu (tasks 40 and 219): each value with its colour, its name in place, a grip
 * that moves it and the cross that takes it out (from the rows that have it too, with «Deshacer»), and a new one by its
 * name. Saved at once, as Notion's.
 */
import { MAX_NAME } from "@boni/entities";
import { X } from "lucide-react";
import { useState } from "react";
import type { DataField, DataType } from "../core/agent.ts";
import { colorVar, OPTION_COLORS, optionColorName } from "../core/optionColor.ts";
import { movedTo } from "../core/viewColumns.ts";
import { changeColumn, removeOption, toast, useStore } from "../store.ts";
import { useReorder } from "./reorder.ts";
import { MoveGrip } from "./ViewProps.tsx";

export function ListValues({ type, field }: { type: DataType; field: DataField }) {
  const t = useStore((s) => s.t);
  // The values as the server has them now (each save reloads the collections).
  const options = useStore(
    (s) =>
      s.dataTypes?.find((x) => x.id === type.id)?.fields.find((f) => f.id === field.id)?.options ??
      field.options ??
      [],
  );
  const [fresh, setFresh] = useState("");
  /** The value whose colours are open. */
  const [coloring, setColoring] = useState<string | null>(null);
  // Each with its colour (one Boni Calendar gave it too), or the one it is seen in: one taken out or moved leaves the
  // others theirs.
  const kept = (): { id: string; name: string; color: string }[] =>
    options.map((o) => ({
      id: o.id,
      name: o.name,
      color: o.color ?? optionColorName(options, o.id),
    }));
  const save = (next: { id?: string; name: string; color?: string }[]) =>
    changeColumn(type.id, field.id, { options: next, was: kept() });
  const rename = async (id: string, was: string, box: HTMLInputElement) => {
    const name = box.value.trim();
    if (name === was) return;
    if (!name) toast(t("db.col.optionEmpty"));
    else if (await save(kept().map((x) => (x.id === id ? { ...x, name } : x)))) return;
    // Refused: the box says the name it has.
    box.value = was;
  };
  const ids = options.map((o) => o.id);
  const move = (id: string, to: string) => void save(movedTo(kept(), id, to));
  const drag = useReorder(ids, move);
  return (
    <>
      {options.map((o, i) => {
        const color = optionColorName(options, o.id);
        return (
          <div key={o.id} className={`menu-movable ${drag.mark(o.id)}`} {...drag.place(o.id)}>
            <div className="menu-option">
              <MoveGrip
                name={o.name}
                before={ids[i - 1]}
                after={ids[i + 1]}
                move={(to) => move(o.id, to)}
                {...drag.grab(o.id)}
              />
              <button
                type="button"
                className="icon-btn tiny"
                aria-label={t("db.col.optionColor", { name: o.name })}
                title={t("db.col.optionColor", { name: o.name })}
                aria-expanded={coloring === o.id}
                onClick={() => setColoring(coloring === o.id ? null : o.id)}
              >
                <span className="db-dot" style={{ ["--c" as string]: colorVar(color) }} />
              </button>
              <input
                className="menu-input"
                // Its saved name, whoever changed it.
                key={o.name}
                aria-label={t("db.col.optionName", { name: o.name })}
                defaultValue={o.name}
                maxLength={MAX_NAME}
                onBlur={(e) => void rename(o.id, o.name, e.currentTarget)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
              />
              <button
                type="button"
                className="icon-btn tiny"
                aria-label={t("db.col.removeOption", { name: o.name })}
                title={t("db.col.removeOption", { name: o.name })}
                onClick={() =>
                  void removeOption(
                    type.id,
                    field.id,
                    o.name,
                    kept().filter((x) => x.id !== o.id),
                    kept(),
                  )
                }
              >
                <X size={12} strokeWidth={2} />
              </button>
            </div>
            {coloring === o.id && (
              <div
                className="menu-colors"
                role="radiogroup"
                aria-label={t("db.col.optionColor", { name: o.name })}
              >
                {OPTION_COLORS.map((c) => (
                  <input
                    key={c}
                    type="radio"
                    name={`color-${o.id}`}
                    aria-label={t(`db.color.${c}`)}
                    title={t(`db.color.${c}`)}
                    className="menu-color"
                    style={{ ["--c" as string]: colorVar(c) }}
                    checked={c === color}
                    onChange={() =>
                      void save(kept().map((x) => (x.id === o.id ? { ...x, color: c } : x)))
                    }
                    // Chosen with the pointer, done; the arrows go on trying them.
                    onClick={(e) => e.detail > 0 && setColoring(null)}
                  />
                ))}
              </div>
            )}
          </div>
        );
      })}
      <input
        className="menu-input"
        aria-label={t("db.col.addOption")}
        placeholder={t("db.col.addOption")}
        value={fresh}
        maxLength={MAX_NAME}
        onChange={(e) => setFresh(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !fresh.trim()) return;
          e.preventDefault();
          void save([...kept(), { name: fresh.trim() }]).then((ok) => ok && setFresh(""));
        }}
      />
    </>
  );
}
