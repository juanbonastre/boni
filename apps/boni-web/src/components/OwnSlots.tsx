/** Which column of a collection fills each slot of a view of his own: the settings' «Huecos» and a drawing's (docs/vistas.md). */
import { newId } from "@boni/entities";
import {
  isAutomation,
  keepSlots,
  type OwnUse,
  type OwnViewSpec,
  type SlotKind,
  slotTakes,
} from "@boni/views";
import { useEffect, useRef, useState } from "react";
import { loadPageLinks } from "../automations/pagePress.ts";
import type { DataType } from "../core/agent.ts";
import { rowStarts } from "../core/pageLinks.ts";
import { ownColumnsOf, splitOwn, useOwnViews } from "../ownViews.ts";
import { askYourViews, useStore } from "../store.ts";
import { MenuRow, MenuSep } from "./Popover.tsx";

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
  const links = useStore((s) => s.pageLinks);
  const starts = spec.slots.some((s) => s.kind === "automation");
  useEffect(() => {
    if (starts) void loadPageLinks();
  }, [starts]);
  /** What may fill a slot: the columns that fit, or the automations that ask for a row of it and nothing else. */
  const fitting = (kind: SlotKind): { id: string; name: string }[] =>
    kind === "automation"
      ? rowStarts(links, type.key ?? "").flatMap(({ automation: a }) =>
          a.inputs.length === 1 ? [{ id: a.id, name: a.name }] : [],
        )
      : columns.filter((c) => slotTakes(kind, c));
  return (
    <div className="own-slots">
      {spec.slots.map((s) => {
        const fit = fitting(s.kind);
        const auto = s.kind === "automation";
        // Not known yet, or with no connection: what it has stays in sight, and nothing is said to be missing.
        const none = !auto
          ? "views.slotNoColumn"
          : links
            ? "views.slotNoAutomation"
            : "views.slotNone";
        const lost = auto && isAutomation(slots[s.id]) && !fit.some((c) => c.id === slots[s.id]);
        return (
          <label key={s.id}>
            <span>{s.name}</span>
            <select
              className="input"
              value={lost || fit.some((c) => c.id === slots[s.id]) ? slots[s.id] : ""}
              onChange={(e) => {
                const now = Object.fromEntries(
                  Object.entries(slots).filter(
                    ([k]) => k !== s.id && spec.slots.some((x) => x.id === k),
                  ),
                );
                if (e.target.value) now[s.id] = e.target.value;
                onSlots(keepSlots(spec, slots, now));
              }}
            >
              <option value="">{t(fit.length ? "views.slotNone" : none)}</option>
              {lost && <option value={slots[s.id]}>{links ? t("views.slotLost") : "…"}</option>}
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

/**
 * Under the slots of a place: its view in «Tus vistas», and «Solo aquí» when others use it too, which leaves this place
 * with a view of its own, the same until it is changed.
 */
export function OnlyHere({
  type,
  own,
  onOwn,
  close,
}: {
  /** Shuts the menu it is in. */
  close: () => void;
  type: string;
  own: OwnUse;
  onOwn: (own: OwnUse) => void;
}) {
  const t = useStore((s) => s.t);
  const { list } = useOwnViews();
  const [busy, setBusy] = useState(false);
  const copy = useRef(newId("e"));
  const v = list?.find((x) => x.id === own.view);
  if (!v) return null;
  const split = async () => {
    setBusy(true);
    const done = await splitOwn(v, own, type, copy.current, onOwn);
    setBusy(false);
    if (done) close();
  };
  return (
    <>
      <MenuSep />
      {(v.uses ?? 0) > 1 && (
        <MenuRow
          label={t("views.split")}
          sub={t("views.splitWhy", { n: v.uses ?? 0 })}
          disabled={busy}
          onClick={() => void split()}
        />
      )}
      <MenuRow
        label={t("views.see", { name: v.name })}
        onClick={() => {
          close();
          askYourViews(v.id);
        }}
      />
    </>
  );
}
