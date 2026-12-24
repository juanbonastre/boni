/**
 * The automations of Settings › Decisiones (docs/automatizaciones.md AU-209): each published cell with how often he
 * accepts what it asks, or how much of what it saves he leaves, the same count as in its step (`learnedWords`); and his
 * last answer to its suggestion or its pause, with «Deshacer». «Abrir» goes to the cell. Never a «Sí» here.
 */
import { useRef, useState } from "react";
import { COUNT_FROM, columnWord, learnedWords } from "../automations/connections.ts";
import { answerCell, cellOf, takeBackCell } from "../automations/learned.ts";
import type { LearnedCell } from "../core/agent.ts";
import type { T } from "../i18n.ts";
import { openSettings, showAutomation, useStore } from "../store.ts";

/** Those with something to say: a count (from 5, as in the step), a pause or an answer to undo. */
export const shownCells = (cells: readonly LearnedCell[] | null): readonly LearnedCell[] =>
  cells?.filter((c) => c.decided >= COUNT_FROM || c.paused !== null || c.undo) ?? [];

export function LearnedCells() {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const all = useStore((s) => s.learnedCells);
  const mayAnswer = useStore((s) => s.mayAnswerCells);
  const cells = shownCells(all);
  if (!cells.length) return null;
  const day = new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "es-ES", { dateStyle: "medium" });
  return (
    <section aria-labelledby="decisions-automations">
      <h4 className="models-sub" id="decisions-automations">
        {t("decisions.automations")}
      </h4>
      {cells.map((c) => (
        <CellRow
          key={[c.automation, c.step, c.collection, c.action].join("|")}
          t={t}
          c={c}
          mayAnswer={mayAnswer}
          when={(at) => day.format(new Date(at))}
        />
      ))}
    </section>
  );
}

function CellRow({
  t,
  c,
  mayAnswer,
  when,
}: {
  t: T;
  c: LearnedCell;
  mayAnswer: boolean;
  when: (at: number) => string;
}) {
  const [busy, setBusy] = useState(false);
  const open = useRef<HTMLButtonElement>(null);
  const title = t("inbox.learn.title", {
    name: c.name || t("inbox.run.unnamed"),
    step: c.stepName || t("auto.value.empty"),
    collection: c.collectionName,
  });
  const action = columnWord(t, c.action);
  const said = learnedWords(t, c.mode, { ...c, paused: c.paused !== null });
  const answer =
    c.paused !== null
      ? t("decisions.cell.paused", { when: when(c.paused) })
      : c.undo === "undecline" && c.declined !== null
        ? t("decisions.cell.declined", { when: when(c.declined) })
        : c.undo === "repause" && c.lifted !== null
          ? t("decisions.cell.unpaused", { when: when(c.lifted) })
          : "";
  // One button whose word changes with the cell, so the focus stays on it after each press.
  const undo = c.undo;
  const press =
    c.paused !== null
      ? { word: t("inbox.learn.unpause"), run: () => answerCell(c, "unpause") }
      : undo
        ? { word: t("toast.undo"), run: () => takeBackCell(c, undo) }
        : null;
  const label = (word: string) => `${word} · ${title} · ${action}`;
  return (
    <div className="setting" data-learned={c.mode}>
      <div className="setting-label">
        <span>{title}</span>
        <span className="muted small">{[action, ...said].join(" · ")}</span>
        {answer && <span className="muted small">{answer}</span>}
      </div>
      <div className="setting-control with-gap">
        {press && mayAnswer && (
          <button
            type="button"
            className="btn small"
            aria-label={label(press.word)}
            aria-busy={busy}
            data-boni-action="automations.learn"
            onClick={async (e) => {
              if (busy) return;
              const pressed = e.currentTarget;
              setBusy(true);
              await press.run();
              setBusy(false);
              // Undone, a «No» leaves nothing to press: the focus goes to «Abrir» instead of being lost.
              requestAnimationFrame(() => {
                if (!pressed.isConnected) open.current?.focus();
              });
            }}
          >
            {press.word}
          </button>
        )}
        <button
          ref={open}
          type="button"
          className="btn small"
          aria-label={label(t("inbox.learn.open"))}
          data-boni-action="automations.read"
          onClick={() => {
            openSettings(false);
            showAutomation(c.automation, undefined, cellOf(c));
          }}
        >
          {t("inbox.learn.open")}
        </button>
      </div>
    </div>
  );
}
