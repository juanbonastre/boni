/** Which column of a collection fills each slot of a view of his own: the settings' «Huecos» and a drawing's (docs/vistas.md). */
import { type OwnViewSpec, slotTakes } from "@boni/views";
import type { DataType } from "../core/agent.ts";
import { ownColumnsOf } from "../ownViews.ts";
import { useStore } from "../store.ts";

export function OwnSlots({
  type,
  spec,
  slots,
  onSlots,
}: {
  type: DataType;
  spec: OwnViewSpec;
  slots: Readonly<Record<string, string>>;
  onSlots: (slots: Record<string, string>) => void;
}) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  const columns = ownColumnsOf(type, types);
  return (
    <div className="own-slots">
      {spec.slots.map((s) => {
        const fit = columns.filter((c) => slotTakes(s.kind, c));
        return (
          <label key={s.id}>
            <span>{s.name}</span>
            <select
              className="input"
              value={fit.some((c) => c.id === slots[s.id]) ? slots[s.id] : ""}
              onChange={(e) => {
                const { [s.id]: _was, ...rest } = slots;
                onSlots(e.target.value ? { ...rest, [s.id]: e.target.value } : rest);
              }}
            >
              <option value="">{t(fit.length ? "views.slotNone" : "views.slotNoColumn")}</option>
              {fit.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        );
      })}
    </div>
  );
}
