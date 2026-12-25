// Taking one change of a list's options back keeps what was changed in the list since (task 285).
import { label } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { withoutChange } from "./options.ts";

const own = label("user", "personal", [{ kind: "user-edit", id: "x" }]);
/** «a b:Otro c/rojo»: each option's id, its name after a colon and its colour after a bar. */
const list = (text: string) =>
  text
    .split(" ")
    .filter(Boolean)
    .map((o) => {
      const [, id = "", name, color] = /^([^:/]+)(?::([^/]+))?(?:\/(.+))?$/.exec(o) ?? [];
      return { id, name: name ?? id.toUpperCase(), label: own, ...(color ? { color } : {}) };
    });
const undo = (had: string, made: string, now: string) => {
  const out = withoutChange(list(had), list(made), list(now));
  return (
    out &&
    out
      .map(
        (o) =>
          o.id +
          (o.name === o.id.toUpperCase() ? "" : `:${o.name}`) +
          (o.color ? `/${o.color}` : ""),
      )
      .join(" ")
  );
};

describe("a list's options with one change taken back", () => {
  it("with nothing since, they are the ones before", () => {
    expect(undo("a b c", "b c", "b c")).toBe("a b c");
    expect(undo("a b", "b a", "b a")).toBe("a b");
    expect(undo("a b", "a:Uno b/rojo", "a:Uno b/rojo")).toBe("a b");
  });
  it("what was added, renamed, taken out or moved since stays", () => {
    expect(undo("a b c", "b c", "b n c")).toBe("a b n c");
    expect(undo("a b c", "b c", "b:Otro c")).toBe("a b:Otro c");
    expect(undo("a b c", "b c", "c")).toBe("a c");
    expect(undo("a b c", "b c", "c b")).toBe("a c b");
    expect(undo("a b", "a b c", "z a b c")).toBe("z a b");
    // An older change taken back first: the one added in the middle goes and what came back stays.
    expect(undo("b c", "b c n", "a b c n")).toBe("a b c");
  });
  it("both changed the same: it is not taken back", () => {
    expect(undo("a b", "a:Uno b", "a:Dos b")).toBeNull();
    expect(undo("a b c", "b a c", "c b a")).toBeNull();
    // One made again by hand with its name: two would be called the same.
    expect(undo("a b", "b", "b n:a")).toBeNull();
    expect(undo("a b", "b", "b:A")).toBeNull();
    expect(undo("a b", "a:Uno b", "a:Uno b n:A")).toBeNull();
  });
});
