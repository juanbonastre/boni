/**
 * The Bandeja's card of what Boni proposes by how he takes its calls while a situation of his goes on (docs/situaciones.md
 * §5, D-180): that they wait for its end, that they come as a notice, or that he looks at what tells of it. «Sí» is his
 * rule from then on, in sight in Ajustes › Situaciones; «No», never proposed again. Nothing changes until he answers.
 */
import { Lightbulb } from "lucide-react";
import { useState } from "react";
import type { HabitCard as Card } from "../core/agent.ts";
import { answerHabit, openSettings, useStore } from "../store.ts";

export function HabitCard({ c }: { c: Card }) {
  const t = useStore((s) => s.t);
  const [busy, setBusy] = useState(false);
  const signs = c.habit === "signs";
  const answer = async (yes: boolean) => {
    setBusy(true);
    const done = await answerHabit(c, yes);
    setBusy(false);
    if (done && yes && signs) openSettings(true, "situations");
  };
  return (
    <section className="card inbox-card habit-card" data-kind={c.habit}>
      <p className="inbox-kind">
        <Lightbulb size={12} strokeWidth={1.8} aria-hidden="true" />
        {t("inbox.kind.suggested")}
      </p>
      <header className="inbox-card-head">
        <h3>{t(`inbox.habit.${c.habit}`, { name: c.name })}</h3>
      </header>
      {!signs && <p className="inbox-what muted">{t("inbox.habit.where")}</p>}
      <div className="inbox-actions">
        {([true, false] as const).map((yes) => (
          <button
            key={String(yes)}
            type="button"
            className={yes ? "btn primary decide-btn" : "btn decide-btn"}
            disabled={busy}
            aria-busy={busy}
            onClick={() => void answer(yes)}
          >
            <span className="decide-label">
              {t(!yes ? "inbox.learn.no" : signs ? "inbox.habit.review" : "inbox.habit.yes")}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
