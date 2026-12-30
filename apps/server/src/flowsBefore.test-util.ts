import type { FlowRow, UserStore } from "@boni/store";

/**
 * A flow as the engine of before kept it (docs/automatizaciones.md AU-152): what the conversion finds in a store of then.
 * A version more of it when it is there already. Nothing but the tests writes one now.
 */
export const flowBefore = (
  store: UserStore,
  f: Pick<FlowRow, "id" | "name" | "trigger" | "plan"> & Partial<Omit<FlowRow, "version" | "hash">>,
): FlowRow =>
  store.journal.saveFlow({
    inputs: [],
    layout: null,
    by: "user",
    enabled: true,
    created: 0,
    ...f,
  });
