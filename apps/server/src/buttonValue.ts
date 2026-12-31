/**
 * What a page's button gives a field of the record it makes or changes (D-60): the same reading when a model writes the
 * button (pageActions.ts) and each time it is pressed (buttons.ts).
 */
import type { FieldDef } from "@boni/entities";
import type { ButtonArg } from "@boni/views";

/** A value of the button as a field of the record takes it; null when it cannot be one. */
export function asField(f: FieldDef, v: ButtonArg): unknown {
  switch (f.type) {
    case "number":
    case "duration": {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      return Number.isFinite(n) ? n : null;
    }
    case "money": {
      const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
      // The same default the store's other writers give an amount that names no currency (calendarStore.ts).
      return Number.isFinite(n) ? { amount: n, currency: "EUR" } : null;
    }
    case "checkbox":
      return typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : null;
    case "multiselect":
      return [String(v)];
    case "relation":
      return f.relation?.many ? [String(v)] : String(v);
    default:
      return typeof v === "boolean" ? null : String(v);
  }
}
