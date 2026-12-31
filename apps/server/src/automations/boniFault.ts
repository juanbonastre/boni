/** How a unit of Boni fails inside a run: a fixed code, never a text of outside. */
import { BAD_ANSWER } from "@boni/agent";
import { StepFault } from "@boni/automations";

/** The fixed codes a Boni unit fails with: what the agent stopped on, never a text of outside. */
export class BoniFault extends StepFault {
  readonly code: string;
  /** `why`: what of a model's answer could not be used, its codes joined by commas (packages/agent `LEFT_WHY`). */
  constructor(code: string, why?: string) {
    // A bad answer always says why, if only that it was none: without it, a check of before judged it (mailAgain.ts).
    const said = why ?? (code === BAD_ANSWER ? "answer" : undefined);
    super(`boni: ${code}`, { code: "other", ...(said ? { detail: { why: said } } : {}) });
    this.code = code;
  }
}
