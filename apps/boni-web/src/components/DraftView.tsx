/**
 * A view of his own that Boni draws in the conversation (`screen.draft_view`, docs/vistas.md §2.2): with the first rows of
 * its collection, asked for by this app, and saved by nobody but his hand. Read again later, it says whether it was.
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Reply } from "../core/agent.ts";
import {
  type Draft,
  draftOf,
  draftState,
  keepDraft,
  openDraft,
  usedHere,
  useOwnViews,
} from "../ownViews.ts";
import { loadDataTypes, loadTableRows, useStore } from "../store.ts";
import { OwnCards } from "./DatabaseBlock.tsx";
import { LoadFailed } from "./LoadFailed.tsx";
import { OwnSlots } from "./OwnSlots.tsx";
import { CalcsCode } from "./OwnView.tsx";

/** How many rows a drawing shows. */
const SHOWN = 4;

export function DraftView({ reply, caption }: { reply: Reply; caption: ReactNode }) {
  const t = useStore((s) => s.t);
  const types = useStore((s) => s.dataTypes);
  useEffect(() => {
    if (!types) void loadDataTypes();
  }, [types]);
  const d = draftOf(reply, types);
  if (!d && !types) return null;
  if (!d || d === "gone")
    return <p className="reply-opened">{t(d ? "views.draft.gone" : "views.draft.bad")}</p>;
  return <Drawn key={d.id} d={d} caption={caption} />;
}

function Drawn({ d, caption }: { d: Draft; caption: ReactNode }) {
  const t = useStore((s) => s.t);
  const { list } = useOwnViews();
  const [slots, setSlots] = useState(d.slots);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState<string | null>(null);
  // Its rows as a page's table asks for them: the server's, a part of them.
  const key = `draft/${d.type.id}`;
  const got = useStore((s) => s.tables[key]);
  const failed = useStore((s) => s.notLoaded[`table:${key}`]);
  const ask = (again = false) => loadTableRows(key, d.type.id, undefined, [], again);
  useEffect(() => void ask(), [key]);
  const state = draftState(d, list, slots);
  const uses = d.from && !d.from.same ? (list?.find((v) => v.id === d.from?.id)?.uses ?? 0) : 0;
  const name = { name: d.name, type: d.type.name };
  const keep = async (how: "new" | "change" | "place" | "here") => {
    if (busy) return;
    setBusy(true);
    setWhy(await keepDraft(d, how, slots));
    setBusy(false);
    pressed.current = true;
  };
  // The button pressed goes once it is saved: the focus stays in the card, on what there is to press now.
  const foot = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current || busy) return;
    pressed.current = false;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost) foot.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  });
  const button = (label: string, how: "new" | "change" | "place" | "here", main = true) => (
    <button
      type="button"
      className={`btn small${main ? " primary" : ""}`}
      disabled={busy || !list}
      onClick={() => void keep(how)}
    >
      {label}
    </button>
  );
  const kind = d.from ? (d.from.same ? "same" : "change") : "new";
  return (
    <section
      className="draft-view"
      data-boni-action="screen.draft_view"
      aria-label={t(`views.draft.${kind}`, name)}
    >
      <h4>{t(`views.draft.${kind}`, name)}</h4>
      {caption}
      <div className="draft-rows">
        {got?.got ? (
          <OwnCards
            type={d.type}
            rows={got.rows.slice(0, SHOWN)}
            spec={d.spec}
            slots={slots}
            titles={got.titles}
            inside
          />
        ) : failed ? (
          <LoadFailed failed={failed} again={() => ask(true)} />
        ) : (
          <div className="db-loading">{t("chart.loading")}</div>
        )}
      </div>
      {state === "saved" ? (
        <div className="draft-foot" ref={foot}>
          <span className="muted small">{t("views.draft.saved", name)}</span>
          <button type="button" className="btn small" onClick={() => void openDraft(d)}>
            {t("views.open", name)}
          </button>
        </div>
      ) : (
        <>
          {d.spec.slots.length > 0 && (
            // Which automation a button starts is only his to pick: always in sight, also the one it had.
            <details
              className="draft-slots"
              open={d.spec.slots.some((s) => s.kind === "automation") || undefined}
            >
              <summary>{t("views.slots")}</summary>
              <OwnSlots type={d.type} spec={d.spec} slots={slots} onSlots={setSlots} />
            </details>
          )}
          <CalcsCode spec={d.spec} />
          <p className="muted small">
            {t(state === "changed" ? "views.draft.changed" : "views.draft.unsaved")}
            {state !== "changed" &&
              uses > 0 &&
              ` ${t(uses === 1 ? "views.draft.uses.one" : "views.draft.uses", { n: uses })}`}
          </p>
          {why && (
            <p className="draft-why" role="alert">
              {why}
            </p>
          )}
          <div className="draft-foot" ref={foot}>
            {kind === "new" && button(t("views.save"), "new")}
            {kind === "same" && button(t("views.use", name), "place")}
            {kind === "change" && (
              <>
                {state === "new" &&
                  button(
                    uses > 1 ? t("views.changeAll", { n: uses }) : t("views.saveChange"),
                    "change",
                  )}
                {uses > 1 && usedHere(d)
                  ? button(t("views.onlyHere", name), "here", state === "changed")
                  : button(t("views.saveOther"), "new", state === "changed")}
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
