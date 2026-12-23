/** The kind mark a captured record takes from the rest of its collection (`sharedKind`; problem 306). */
import { openUserStore } from "@boni/store";
import { expect, it } from "vitest";
import { createByName, sharedKind } from "./byName.ts";
import { seed } from "./seed.test-util.ts";

it("problem 306 · a new record takes the «type» every other one has, and none when they differ or there is none", () => {
  const store = openUserStore(":memory:");
  const types = ["movimiento", "mezcla", "nota"].map((key) => ({
    key,
    name: key,
    folder: `${key}/`,
    ...(key === "nota" ? {} : { fields: { type: "text" as const } }),
  }));
  seed(store, types, {
    "movimiento/a.md": "---\ntype: movement\n---\n# Pan\n",
    "movimiento/b.md": "---\ntype: movement\n---\n# Luz\n",
    "mezcla/a.md": "---\ntype: uno\n---\n# Uno\n",
    "mezcla/b.md": "---\ntype: dos\n---\n# Dos\n",
    "nota/a.md": "# Nota\n",
  });
  const values = sharedKind(store, "t_movimiento");
  expect(values).toEqual({ type: "movement" });
  expect(sharedKind(store, "t_mezcla")).toEqual({});
  expect(sharedKind(store, "t_nota")).toEqual({});
  const id = createByName(store, "t_movimiento", { title: "Semillas", values }, "portatil-ejemplo");
  // One made before without it does not stop the next from having it.
  createByName(store, "t_movimiento", { title: "Tierra", values: {} }, "portatil-ejemplo");
  expect(store.get(id)?.entity.values.f_type).toBe("movement");
  expect(sharedKind(store, "t_movimiento")).toEqual({ type: "movement" });
  store.close();
});
