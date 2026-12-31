/** The buttons that decide a card of the Bandeja. */
import type { ReactNode } from "react";
import { dismissProposal, useStore } from "../store.ts";

export function DecideButtons({
  id,
  elsewhere,
  between,
  accept,
  acceptLabel,
  acceptBlocked,
  same,
  done,
  reject,
  rejectLabel,
}: {
  id: string;
  /** Another device is taking it at this moment. */
  elsewhere?: boolean;
  /** What else its card offers, between taking it and leaving it («Copiar» of the answer to a mail). */
  between?: ReactNode;
  accept: () => void;
  /** The proposal cannot be taken as it is (an automation's «Caducada», AU-140): only «Rechazar». */
  acceptBlocked?: boolean;
  /** «Enlazar» (task 51) where accepting links the record to an event the calendar already has. */
  acceptLabel?: string;
  /** «Es el mismo» (task 58): the proposal goes into the entry the calendar already has at that moment. */
  same?: { label: string; run: () => void };
  /** "Marcar como hecha": only where the proposal can be made already done. */
  done?: () => void;
  reject: () => void;
  /** «No» of «¿Lo recuerdo?». */
  rejectLabel?: string;
}) {
  const t = useStore((s) => s.t);
  const busy = useStore((s) => s.deciding[id]) ?? (elsewhere ? "accept" : undefined);
  const failed = useStore((s) => s.decideErrors[id]);
  return (
    <>
      {same && (
        <button
          type="button"
          className="btn decide-btn"
          disabled={!!busy || !!failed?.gone}
          onClick={same.run}
        >
          <span className="decide-label">{same.label}</span>
        </button>
      )}
      <button
        type="button"
        className={`btn primary decide-btn${busy === "accept" ? " busy" : ""}`}
        disabled={!!busy || !!failed?.gone || !!acceptBlocked}
        aria-busy={busy === "accept"}
        aria-label={busy === "accept" ? t("inbox.accepting") : undefined}
        data-boni-action="inbox.accept"
        onClick={accept}
      >
        <span className="decide-label">{acceptLabel ?? t("inbox.accept")}</span>
        {busy === "accept" && <span className="spinner" aria-hidden="true" />}
      </button>
      {done && (
        <button
          type="button"
          className={`btn decide-btn${busy === "done" ? " busy" : ""}`}
          disabled={!!busy || !!failed?.gone}
          aria-busy={busy === "done"}
          aria-label={t(busy === "done" ? "inbox.markingDone" : "inbox.done")}
          title={t("inbox.done")}
          onClick={done}
        >
          <span className="decide-label">{t("inbox.doneShort")}</span>
          {busy === "done" && <span className="spinner" aria-hidden="true" />}
        </button>
      )}
      {between}
      <button
        type="button"
        className={`btn decide-btn${busy === "reject" ? " busy" : ""}`}
        disabled={!!busy || !!failed?.gone}
        aria-busy={busy === "reject"}
        aria-label={busy === "reject" ? t("inbox.rejecting") : undefined}
        data-boni-action="inbox.reject"
        onClick={reject}
      >
        <span className="decide-label">{rejectLabel ?? t("inbox.reject")}</span>
        {busy === "reject" && <span className="spinner" aria-hidden="true" />}
      </button>
      {failed && (
        <p className="decide-error" role="alert">
          <span>{failed.text}</span>
          {failed.gone && (
            <button type="button" className="btn ghost small" onClick={() => dismissProposal(id)}>
              {t("inbox.dismiss")}
            </button>
          )}
        </p>
      )}
    </>
  );
}
