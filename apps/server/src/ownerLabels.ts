/** The labels of what the owner writes by hand (docs/nucleo.md): typed on a device of his, or said in one of his automations. */
import { type Label, label } from "@boni/entities";
import { wordsSource } from "./automations/words.ts";

/** The owner's words, typed on his device: what a route's arguments are labelled as for the policy. */
export const handLabel = (device: string): Label =>
  label("user", "personal", [{ kind: "user-edit", id: `device:${device}` }]);

/** The label of what the owner wrote in an automation: its fixed values and the collection keys its steps name. */
export const automationLabel = (id: string): Label => label("user", "personal", [wordsSource(id)]);
