/** Which of its two parts something Boni remembers is in. */
import type { TypeDef } from "@boni/entities";

/** The field that says a memory's part, by its id; null in a store its type has none in. */
export const memoryPart = (def: TypeDef | undefined): string | null =>
  def?.fields.find((f) => f.key === "part")?.id ?? null;
