/** What a run did that «Elegir» lists (D-195, `did.ts`), and its Undo by records, at the store. */
import { afterEach, describe, expect, it } from "vitest";
import { didOf, severalDid } from "../src/did.ts";
import { type Env, field, makeEnv, OWNER, type } from "./fixture.ts";

const envs: Env[] = [];
afterEach(() => {
  for (const e of envs.splice(0)) e.close();
});
const own = (value: unknown) => ({ value, label: OWNER }) as never;
const RUN = { actor: "agent", run: "r1" } as const;
const HAND = { actor: "user" } as const;
function start() {
  const e = makeEnv();
  envs.push(e);
  const s = e.store;
  const make = (id: string, by: typeof RUN | typeof HAND, t = "t_tarea", f = "f_titulo") =>
    s.create(t, { [f]: own("0") }, by, id);
  const put = (id: string, v: string, by: typeof RUN | typeof HAND) =>
    s.update(id, { f_titulo: own(v) }, by);
  const val = (id: string) => s.get(id)?.entity.values.f_titulo;
  const did = () => didOf(s, "r1").map((d) => (d.later ? `${d.id} later` : d.id));
  return { s, make, put, val, did };
}

describe("D-195 · what a run did, a record each", () => {
  it("a collection it made with records: some taken back, and then all of it", () => {
    const { s, make, did } = start();
    const made = type("t_n", "nuevo", [field("f_t", "t", "text")]);
    s.applySchema({ op: "create_type", type: made } as never, RUN);
    for (const id of ["n1", "n2", "n3"]) make(id, RUN, "t_n", "f_t");
    s.undoRun("r1", HAND, ["n2"]);
    expect(did()).toEqual(["n1", "n3"]);
    s.undoRun("r1", HAND, ["n1", "n3"]);
    // The collection is still there: the whole Undo has it left.
    expect([did(), s.runUndoable("r1")]).toEqual([[], true]);
    s.undoRun("r1", HAND);
    expect(s.runUndoable("r1")).toBe(false);
  });

  it("one a hand changed between or after is in the way of what is marked with it, and is told apart", () => {
    const { s, make, put, val, did } = start();
    for (const id of ["a", "b"]) make(id, HAND);
    put("a", "1", RUN);
    put("b", "1", RUN);
    put("a", "h", HAND);
    expect(did()).toEqual(["a later", "b"]);
    put("a", "2", RUN);
    expect(() => s.undoRun("r1", HAND, ["a", "b"])).toThrow();
    expect([val("a"), val("b")]).toEqual(["2", "1"]);
    s.undoRun("r1", HAND, ["b"]);
    expect(val("b")).toBe("0");
  });

  it("taken back, brought back and taken back again", () => {
    const { s, make, put, val, did } = start();
    for (const id of ["a", "b"]) make(id, HAND);
    put("a", "1", RUN);
    put("a", "2", RUN);
    put("b", "1", RUN);
    const undone = s.undoRun("r1", HAND, ["a"]);
    for (const seq of [...undone].reverse()) s.undo(seq, HAND);
    expect([val("a"), did()]).toEqual(["2", ["a", "b"]]);
    s.undoRun("r1", HAND, ["a"]);
    expect([val("a"), val("b")]).toEqual(["0", "1"]);
    s.undoRun("r1", HAND);
    expect(val("b")).toBe("0");
  });

  it("one deleted by hand can't be taken back, and one deleted for good is not there", () => {
    const { s, make, did } = start();
    for (const id of ["a", "b"]) make(id, RUN);
    s.remove("b", HAND);
    expect(did()).toEqual(["a", "b later"]);
    s.purge(["b"], HAND);
    expect(did()).toEqual(["a"]);
  });

  it("whether there is something to choose is known without reading what was written (A-15)", () => {
    const { s, make } = start();
    make("a", RUN);
    const heads = {
      runOps: s.runOps,
      log: () => {
        throw new Error("read whole");
      },
    } as unknown as typeof s;
    expect(severalDid(heads, "r1")).toBe(false);
    make("b", RUN);
    expect(severalDid(heads, "r1")).toBe(true);
    s.undoRun("r1", HAND, ["a"]);
    expect(severalDid(heads, "r1")).toBe(false);
  });

  it("one left as it was is not there; with its last change taken back, it is", () => {
    const { s, make, put, did } = start();
    make("a", HAND);
    for (const v of ["1", "2", "0"]) put("a", v, RUN);
    expect(did()).toEqual([]);
    const last = s.runOps("r1").at(-1)?.seq as number;
    s.undo(last, HAND);
    expect(did()).toEqual(["a"]);
  });
});
