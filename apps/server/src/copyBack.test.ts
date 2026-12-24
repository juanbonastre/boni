/** An account's copy («Tus datos») imported on another server: his pages are there, and Boni's own are there once. */
import { ensureSystemTypes } from "@boni/agent";
import { exportZip, importExport, readZip } from "@boni/export";
import { openUserStore, type UserStore } from "@boni/store";
import { afterEach, expect, it } from "vitest";
import { createPage, getPage, listPages, seedTemplates, updatePage } from "./pages.ts";

const stores: UserStore[] = [];
afterEach(() => {
  for (const s of stores.splice(0)) s.close();
});
function fresh(): UserStore {
  const s = openUserStore(":memory:");
  stores.push(s);
  ensureSystemTypes(s);
  return s;
}
/** The pages by their names, each with the name of the one above and of those its links lead to. */
function tree(s: UserStore) {
  const nameOf = (id: string | null) => listPages(s).find((p) => p.id === id)?.title ?? id;
  return listPages(s).map((p) => [
    p.title,
    nameOf(p.parent),
    getPage(s, p.id)?.spec.blocks.flatMap((b) => (b.type === "link" ? [nameOf(b.to)] : [])),
  ]);
}

it("A-27 · imported before the server first opens or after it, Boni's pages are not doubled and what was his is under the same ones (task 274)", () => {
  const from = fresh();
  seedTemplates(from);
  const activity = listPages(from).find((p) => p.template === "actividad")?.id as string;
  // One he gave another name and icon to: over the one the server makes, not beside it.
  updatePage(from, activity, { title: "Mi actividad", icon: "📈" }, "portatil");
  const trip = createPage(from, { title: "Viaje" }, "portatil");
  createPage(from, { title: "Lo mío", parent: activity }, "portatil");
  updatePage(
    from,
    trip.id,
    {
      spec: {
        version: 1,
        blocks: [
          { id: "a", type: "text", text: "Tres días en Albarracín" },
          { id: "b", type: "link", to: activity },
        ],
      },
    },
    "portatil",
  );
  const copy = readZip(exportZip(from));
  const before = fresh();
  importExport(copy, before, { apply: true });
  seedTemplates(before);
  expect(tree(before)).toEqual(tree(from));
  const after = fresh();
  seedTemplates(after);
  expect(importExport(copy, after, { apply: true }).existing).toHaveLength(2);
  expect(tree(after)).toEqual(tree(from));
  expect(getPage(after, trip.id)?.spec.blocks[0]).toMatchObject({
    text: "Tres días en Albarracín",
  });
});
