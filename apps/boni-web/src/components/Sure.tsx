// A button that is pressed twice: for what has no «Deshacer» after it.
import { type ReactNode, useState } from "react";

/**
 * What deletes for good is pressed twice, as there is no «Deshacer» after it (D-73): the first press asks in its own
 * place, and leaving it (another control, a press elsewhere) takes the question back.
 */
export function Sure({
  asked,
  setAsked,
  sure,
  label,
  icon,
  of,
  onSure,
}: {
  asked: boolean;
  setAsked: (on: boolean) => void;
  sure: string;
  label: string;
  /** Alone, with its label as its name; without it the label is its text. */
  icon?: ReactNode;
  /** What it is done to, in its name for a screen reader, where several rows have the same button. */
  of?: string;
  onSure: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={asked ? "btn danger small" : icon ? "icon-btn" : "btn ghost small"}
      aria-busy={busy}
      {...(asked || !icon ? {} : { title: label, "aria-label": label })}
      {...(of ? { "aria-label": `${asked ? sure : label}: ${of}` } : {})}
      onBlur={() => setAsked(false)}
      // Enter held down is one press.
      onKeyDown={(e) => e.repeat && e.key !== "Tab" && e.preventDefault()}
      onClick={(e) => {
        // A double click is one press too: the question was not read yet.
        if (busy || e.detail > 1) return;
        // Safari does not give the focus to what is pressed: without it, nothing would take the question back.
        e.currentTarget.focus();
        if (!asked) return setAsked(true);
        setBusy(true);
        void onSure().finally(() => {
          setBusy(false);
          setAsked(false);
        });
      }}
    >
      {asked ? sure : (icon ?? label)}
    </button>
  );
}
