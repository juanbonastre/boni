import { randomBytes } from "node:crypto";

/**
 * What a trigger gives its plan by name, as the translation to an automation reads it (docs/automatizaciones.md
 * AU-225): the names a form asks for (`manual`) and `today` (a schedule).
 */

/** The names a manual trigger's form gives the plan (each the user's text). */
export function manualInputs(trigger: unknown): string[] {
  const t = trigger as { manual?: unknown; inputs?: unknown } | null;
  if (!t?.manual || !Array.isArray(t.inputs)) return [];
  return t.inputs
    .map((i) => (i && typeof i === "object" ? (i as { name?: unknown }).name : null))
    .filter((n): n is string => typeof n === "string" && /^[a-z][a-z0-9_]{0,30}$/.test(n));
}

/** The names a run by hand binds for this trigger; null: only a record of its own starts it. */
export function runnableNames(trigger: unknown): string[] | null {
  const t = trigger as { manual?: unknown; schedule?: unknown } | null;
  if (t?.manual === true) return manualInputs(trigger);
  if (t?.schedule && typeof t.schedule === "object") return ["today"];
  return null;
}

/** A new page chat's id: its name in ASCII words and a few random letters («resumen-diario-3fa9c1»). */
export function newAutomationId(name: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "flujo";
  return `${base}-${randomBytes(3).toString("hex")}`;
}
