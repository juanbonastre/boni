/**
 * The functions of «Funciones» as an automation runs with them (docs/automatizaciones.md AU-147): the living ones of
 * the account's store, and a draft with its copy of those it calls. A leaf: service.ts opens every draft through it
 * and functions.ts, which keeps and tests them, needs service.ts.
 */
import {
  type Automation,
  type FunctionDoc,
  parseFunctionDoc,
  withFunctions,
  withoutFunctions,
} from "@boni/automations";
import type { UserStore } from "@boni/store";

/** A kept function, read back; one the code of today no longer takes for one is left out. */
export const functionOf = (doc: string): FunctionDoc | null => parseFunctionDoc(JSON.parse(doc));

/** The owner's functions, by name. */
export const libraryOf = (store: UserStore): FunctionDoc[] =>
  store.journal.savedFunctions().flatMap((r) => functionOf(r.doc) ?? []);

/** Whether a document may call one, read from its text: most call none, and those never read «Funciones» (A-15). */
export const mayCall = (doc: string): boolean => doc.includes("$fn") || doc.includes('"saved"');

/**
 * A document no version has kept (a draft, a proposal) with the functions it calls as they are now: what it is tested,
 * compared and published as. A copy it brings of its own is dropped: only the store's functions are ever attached.
 */
export function attached(store: UserStore, a: Automation, text?: string): Automation {
  const own = withoutFunctions(a);
  return mayCall(text ?? JSON.stringify(own)) ? withFunctions(own, libraryOf(store)) : own;
}
