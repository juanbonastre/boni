/** How one parameter of a step is told to a model: a file of its own, for the MCP's tools and «Pedir a Boni» both use it. */
import type { ParamSpec } from "@boni/automations";

/** One parameter as a model reads it, the MCP's or the one the editor asks (asking.ts). */
export const paramOf = (p: ParamSpec): Record<string, unknown> => ({
  key: p.key,
  control: p.control,
  ...(p.required ? { required: true } : {}),
  ...(p.shape ? { shape: true } : {}),
  ...(p.control === "value" ? { of: p.of } : {}),
  ...(p.control === "choice" ? { options: p.options, ...(p.many ? { many: true } : {}) } : {}),
  ...(p.control === "list" ? { columns: p.columns.map(paramOf) } : {}),
  ...(p.when ? { when: p.when } : {}),
});
