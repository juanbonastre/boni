/** «Pedir a Boni» in an automation's editor, and what writing with AI hands to it. */
import type { Automation } from "@boni/automations";
import { Sparkles } from "lucide-react";
import { createContext, useContext } from "react";
import { DO } from "../automations/words.ts";
import { useStore } from "../store.ts";

/** A code proposed, with the draft it was asked over: over other steps it is «Caducada». */
export interface Written {
  source: string;
  base: Automation;
}

/** What the editor gives the canvas and the pieces of a step's view to ask Boni; null where nothing is changed. */
export interface Writer {
  /** The draft as it is now. */
  draft: Automation;
  /** Opens «Pedir a Boni» (AU-141). */
  ask: () => void;
  /** The code proposed for a «Código» or, with `param`, for the expression there; or why there is none, in words. */
  write: (
    step: string,
    param: string | undefined,
    text: string,
  ) => Promise<Written | { said: string }>;
  /** `put` writes the code he takes in its place; every «Sí» it was not given to comes down (AU-188). */
  use: (step: string, put: () => void) => void;
}

export const WriterContext = createContext<Writer | null>(null);

/**
 * «Pedir a Boni» on the bar of «Probar», with what else is done to the whole draft: the header keeps to its own
 * things (AU-62). Nothing where the automation is only looked at, nor in one of Boni's own.
 */
export function AskButton() {
  const writer = useContext(WriterContext);
  const t = useStore((s) => s.t);
  if (!writer) return null;
  return (
    <button
      type="button"
      className="btn small auto-ask-boni"
      data-boni-action="automations.ask"
      onClick={writer.ask}
    >
      <Sparkles size={14} strokeWidth={1.8} aria-hidden />
      <span>{t(DO.askBoni)}</span>
    </button>
  );
}
