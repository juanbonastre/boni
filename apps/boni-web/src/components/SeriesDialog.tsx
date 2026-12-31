/**
 * One day of a repeated event about to be changed or deleted, and which ones it is for (task 390, D-143): Boni
 * Calendar's question, with its words (its `ScopeModal`). On the computer and on the phone; Esc leaves all as it was.
 */
import { dayText } from "../core/recordLine.ts";
import { type State, useStore } from "../store.ts";
import { Modal } from "./AutomationModal.tsx";

export function SeriesDialog() {
  const ask = useStore((s) => s.seriesAsk);
  return ask && <Asked ask={ask} />;
}

function Asked({ ask }: { ask: NonNullable<State["seriesAsk"]> }) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language);
  const many = ask.n > 1;
  const title = t(`scope.${ask.kind}${many ? "Many" : "Title"}`);
  const which = [ask.title || t("page.untitled"), ask.day && dayText(ask.day, lang)];
  return (
    <Modal label={title} title={title} className="scope" onClose={() => ask.answer(null)}>
      <div className="modal-body">
        {!many && <p className="scope-which">{which.filter(Boolean).join(" · ")}</p>}
        <p className="muted">{t(many ? "scope.hintMany" : "scope.hint")}</p>
        {ask.past && <p className="muted">{t("scope.keepPast")}</p>}
        <div className="scope-options">
          <button type="button" className="btn" data-first onClick={() => ask.answer("this")}>
            {t(many ? "scope.these" : "scope.this")}
          </button>
          <button type="button" className="btn" onClick={() => ask.answer("following")}>
            {t(many ? "scope.followingMany" : "scope.following")}
          </button>
          <button type="button" className="btn" onClick={() => ask.answer("all")}>
            {t(many ? "scope.allMany" : "scope.all")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
