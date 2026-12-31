/** The controls of the open page, for the filters that read them. */
import type { ControlBlock } from "@boni/views";
import { createContext } from "react";

/**
 * The controls of the page a table is on (D-59): a rule may take its value from one of them (`from`). Only a page's
 * table has them; a collection's own page and its saved views do not.
 */
export const NO_CONTROLS: readonly ControlBlock[] = [];

export const PageControls = createContext<readonly ControlBlock[]>(NO_CONTROLS);
