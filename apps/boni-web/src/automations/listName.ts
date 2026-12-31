/** The name of a list of a web's answer. */
import { pathKeys } from "@boni/automations";
import type { T } from "../i18n.ts";

/** A list of the answer by where it is: «precios › horas»; the answer itself, when it is the list. */
export const listName = (t: T, path: string): string =>
  pathKeys(path).join(" › ") || t("auto.web.whole");
