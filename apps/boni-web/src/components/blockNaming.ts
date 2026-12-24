/**
 * How each block of a page is called where one is chosen or named (docs/automatizaciones.md AU-130): its own words, the
 * collection it shows, or its kind, each once in the page («Texto 2»). Computed, never written in the page.
 */
import { blockNames, kindOf as catalogueKind, type PageBlock } from "@boni/views";
import { isText } from "../core/docModel.ts";
import { blockTitle } from "../core/ownNames.ts";
import { kindOf } from "../core/textKeys.ts";
import type { useStore } from "../store.ts";
import { kindName } from "./BlockPanel.tsx";

type Shown = ReturnType<typeof useStore.getState>;

export function namesOfBlocks(
  t: Shown["t"],
  types: Shown["dataTypes"],
  blocks: readonly PageBlock[],
): Record<string, string> {
  const words = (b: PageBlock): string => {
    if (isText(b)) return t(`block.kind.${kindOf(b)}`);
    const of = "collection" in b ? b.collection : b.type === "database" ? b.source : undefined;
    const collection = types?.find((d) => d.id === of)?.name;
    return collection ?? kindName(t, catalogueKind(b.type), b.type);
  };
  return blockNames(
    // A block of Boni's own records says its title in the reader's language.
    blocks.map((b) =>
      "title" in b && typeof b.title === "string" && "collection" in b
        ? ({ ...b, title: blockTitle(t, b.title, b.collection) } as PageBlock)
        : b,
    ),
    words,
  );
}
