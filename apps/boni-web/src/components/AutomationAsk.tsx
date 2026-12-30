/**
 * «Pedir a Boni» on the screen, phase F19 (docs/automatizaciones.md AU-141): the box where he says what he wants, and the
 * proposal over the draft with each change marked and ticked one by one. Nothing reaches the draft without his
 * «Aceptar» (D-112). The
 * editor (AutomationEditor.tsx) asks the server and holds the proposal; automations/asking.ts compares and words it.
 * Everything a model wrote is painted as plain text (A-01).
 */
import type { Automation } from "@boni/automations";
import { useEffect, useMemo, useRef } from "react";
import {
  type AskedNames,
  type AskedValue,
  askedLines,
  askedLook,
  askedPlaces,
  incompleteWords,
  type Proposal,
  sameSteps,
} from "../automations/asking.ts";
import { citedName, namesOnDemand } from "../automations/cite.ts";
import type { EditorState } from "../automations/state.ts";
import { DO, localeOf, summaryWords } from "../automations/words.ts";
import { useStore } from "../store.ts";
import { useCollectionFields, useCollectionNames } from "./AutomationCanvas.tsx";
import { Modal } from "./AutomationModal.tsx";
import { usePlaces } from "./AutomationPages.tsx";
import { VersionCanvas } from "./AutomationVersions.tsx";
import { AskState, CanDo, enterSends, TEXT_MAX } from "./AutomationWrite.tsx";
import { useKept } from "./Part.tsx";

// ---------------------------------------------------------------- «Pedir a Boni»

/** The box: what he wants changed, the wait, and why there is no proposal. «Cancelar» also while it waits. */
export function AskScreen({
  text,
  busy,
  said,
  onText,
  onAsk,
  onClose,
}: {
  text: string;
  busy: boolean;
  said: string | null;
  onText: (text: string) => void;
  onAsk: () => void;
  onClose: () => void;
}) {
  const t = useStore((s) => s.t);
  const ask = () => {
    if (text.trim() && !busy) onAsk();
  };
  return (
    <Modal
      label={t(DO.askBoni)}
      title={t(DO.askBoni)}
      onClose={onClose}
      className="auto-asked-modal"
    >
      <div className="modal-body">
        <textarea
          className="input auto-asked-text"
          aria-label={t("auto.asked.what")}
          placeholder={t("auto.asked.hint")}
          rows={4}
          maxLength={TEXT_MAX}
          value={text}
          readOnly={busy}
          onChange={(e) => onText(e.target.value)}
          onKeyDown={enterSends(ask)}
        />
        <AskState busy={busy} said={said} />
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t("flows.cancel")}
          </button>
          <button
            type="button"
            className="btn primary"
            data-boni-action="automations.ask"
            disabled={busy || !text.trim()}
            onClick={ask}
          >
            {t(DO.sendAsk)}
          </button>
        </div>
      </div>
    </Modal>
  );
}

/**
 * The proposal over the canvas, in the place of «Versiones»: on the left each change with its box, all ticked, and «Lo
 * que podrá hacer» the draft with the ones ticked; on the right that draft, its new, changed and removed steps marked.
 * `draft`: what he has now; when its steps are others than Boni was asked with, the proposal is «Caducada».
 */
export function AskReview({
  proposal,
  draft,
  places,
  onTake,
  onDrop,
  onAgain,
}: {
  proposal: Proposal;
  draft: Automation;
  places: EditorState["places"];
  onTake: (accepted: ReadonlySet<string>) => void;
  onDrop: () => void;
  onAgain: () => void;
}) {
  const t = useStore((s) => s.t);
  const lang = useStore((s) => s.settings.language) === "en" ? "en" : "es";
  const locale = localeOf(lang);
  const collections = useCollectionNames();
  const fieldsOf = useCollectionFields();
  const placeNames = usePlaces(proposal.proposed);
  const { base, proposed } = proposal;
  const lines = useMemo(() => {
    const cited = new Map(
      [base, proposed].map((doc) => [doc, namesOnDemand(t, doc, fieldsOf)] as const),
    );
    const say: AskedNames["say"] = (doc, step) =>
      summaryWords(
        t,
        collections,
        step,
        citedName(doc, step.id, cited.get(doc) ?? (() => undefined)),
        lang,
        placeNames(step),
      );
    return askedLines(
      t,
      { base, proposed },
      { say, fields: fieldsOf, collection: (key) => collections[key] ?? key },
      locale,
    );
  }, [t, base, proposed, collections, fieldsOf, placeNames, lang, locale]);
  /** What he leaves out: everything is in until he unticks it. */
  const [left, setLeft] = useKept<ReadonlySet<string>>("left", new Set());
  const accepted = useMemo(
    () => new Set(lines.map((l) => l.id).filter((id) => !left.has(id))),
    [lines, left],
  );
  const look = useMemo(() => askedLook({ base, proposed }, accepted), [base, proposed, accepted]);
  const boxes = useMemo(() => askedPlaces({ base, proposed }, places), [base, proposed, places]);
  const missing = useMemo(
    () => incompleteWords(t, { base, proposed }, look.result),
    [t, base, proposed, look.result],
  );
  const moved = !sameSteps(base, draft);

  // Esc closes what the canvas has open first (its own listener, before this one), then it is «Descartar», whose
  // notice brings the proposal back: never the app's Esc, which leaves the editor.
  const drop = useRef(onDrop);
  drop.current = onDrop;
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector(".pop-box, .scrim")) return;
      if ((e.target as HTMLElement | null)?.closest?.("input:not([type=checkbox]), textarea"))
        return;
      e.preventDefault();
      drop.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  return (
    <div className="auto-runs auto-vers auto-asked">
      <aside className="auto-runs-list auto-asked-side" aria-label={t("auto.asked.title")}>
        <h2 className="auto-asked-title">{t("auto.asked.title")}</h2>
        <p className="muted auto-asked-said">{proposal.text}</p>
        <fieldset className="auto-asked-changes" disabled={moved}>
          <legend className="sr-only">{t("auto.asked.changes")}</legend>
          {lines.map((l) => (
            <div key={l.id} className="auto-asked-change" data-change={l.mark}>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={!left.has(l.id)}
                  onChange={(e) => {
                    const next = new Set(left);
                    if (e.target.checked) next.delete(l.id);
                    else next.add(l.id);
                    setLeft(next);
                  }}
                />
                <span>{l.text}</span>
              </label>
              {l.values.length > 0 && (
                <dl className="auto-asked-values">
                  {l.values.map((v, i) => (
                    <ValueLine key={`${i}-${v.label}`} value={v} />
                  ))}
                </dl>
              )}
            </div>
          ))}
        </fieldset>
        <CanDo doc={look.result} outside={proposal.outside} />
        {moved && (
          <p className="form-error" role="alert">
            {t("auto.asked.moved")}
          </p>
        )}
        {!moved && missing && (
          <p className="form-error" role="alert">
            {missing}
          </p>
        )}
        <div className="auto-asked-do">
          <button type="button" className="btn small" onClick={onDrop}>
            {t(DO.dropAsked)}
          </button>
          {moved ? (
            <button
              type="button"
              className="btn primary small"
              data-boni-action="automations.ask"
              onClick={onAgain}
            >
              {t(DO.askAgain)}
            </button>
          ) : (
            <button
              type="button"
              className="btn primary small"
              data-boni-action="automations.edit"
              disabled={accepted.size === 0 || missing !== null}
              onClick={() => onTake(accepted)}
            >
              {t(DO.takeAsked)}
            </button>
          )}
        </div>
      </aside>
      <VersionCanvas id={proposal.id} n={null} doc={look.doc} places={boxes} marks={look.marks} />
    </div>
  );
}

/** One value a change touches, with what it was and what it will be; of a new step, only what it will be. */
function ValueLine({ value }: { value: AskedValue }) {
  const t = useStore((s) => s.t);
  const said = (text: string) =>
    value.code && text ? (
      <pre className="auto-asked-source">{text}</pre>
    ) : (
      <span className={text ? "auto-asked-text-of" : "muted"}>{text || t("auto.asked.empty")}</span>
    );
  const side = (word: string, text: string) => (
    <div className="auto-asked-side-of">
      <span className="auto-asked-when">{word}</span>
      {said(text)}
    </div>
  );
  return (
    <div className="auto-asked-value">
      <dt>{value.label}</dt>
      {value.after !== undefined && (
        <dd>
          {value.before === undefined ? (
            said(value.after)
          ) : (
            <>
              {side(t("auto.asked.before"), value.before)}
              {side(t("auto.asked.after"), value.after)}
            </>
          )}
        </dd>
      )}
    </div>
  );
}
