/**
 * The options of «Se inicia» in «Automatizaciones» (automationsCollection.ts), and which of them only Boni's code fires
 * (AU-220): those have no «Ejecutar», because a run by hand is refused (`startRun`; task 222).
 */
import { createHash } from "node:crypto";
import { TRIGGER_NAMES } from "@boni/agent";
import { BONI_TRIGGER_OWNER } from "@boni/automations";

/** An option's id for what starts a flow: the same for the same words on every read, so a filter keeps working. */
export const triggerId = (words: string): string =>
  `o_disp_${createHash("sha256").update(words).digest("hex").slice(0, 10)}`;

const BY_BONI: ReadonlySet<string> = new Set(
  Object.keys(BONI_TRIGGER_OWNER).map((type) => triggerId(TRIGGER_NAMES[type] ?? type)),
);

/** Whether a row's «Se inicia» is a trigger nobody fires by hand. */
export const startsByBoni = (trigger: unknown): boolean =>
  typeof trigger === "string" && BY_BONI.has(trigger);
