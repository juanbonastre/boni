/** Which id a file goes up with when it is sent again (task 315). */
import { beforeEach, expect, it } from "vitest";
import { forgetFiles, type Heard, sendFile } from "./fileSends.ts";
import { uploadHeard } from "./uploads.ts";

const FOTO = { name: "foto.jpg", size: 9 };
/** The ids it went with, as the order each was first seen in; an answer is what the server says, or nothing. */
let seen: string[];
beforeEach(() => {
  forgetFiles();
  seen = [];
});
const go = async (answers: Heard[], to = "up", file = FOTO, keep = false) => {
  const ids: number[] = [];
  await sendFile(
    to,
    file,
    async (id) => {
      if (!seen.includes(id)) seen.push(id);
      ids.push(seen.indexOf(id));
      const a = answers.shift();
      if (!a) throw new Error("offline");
      return a;
    },
    (a) => a,
    keep,
  ).catch(() => null);
  return ids;
};

it("A-24 · a file with no answer goes again with its id until it is answered; the same one added after is another", async () => {
  expect(await go([])).toEqual([0]);
  expect(await go(["unsure"])).toEqual([0]);
  expect(await go(["kept"])).toEqual([0]);
  expect(await go(["kept"])).toEqual([1]);
});

it("A-24 · another name, size or place has its own; two alike sent at once, one each, and each keeps its own", async () => {
  expect(await go([])).toEqual([0]);
  expect(await go([], "up", { name: "foto.jpg", size: 10 })).toEqual([1]);
  expect(await go([], "up", { name: "otra.jpg", size: 9 })).toEqual([2]);
  expect(await go([], "up &into=t_fotos")).toEqual([3]);
  expect(await Promise.all([go([], "a"), go([], "a")])).toEqual([[4], [5]]);
  expect(await Promise.all([go(["kept"], "a"), go(["kept"], "a")])).toEqual([[4], [5]]);
  expect(await go(["kept"], "a")).toEqual([6]);
});

it("A-24 · one whose id the server says is taken goes at once with another, kept if that one gets no answer", async () => {
  expect(await go([])).toEqual([0]);
  expect(await go(["taken"])).toEqual([0, 1]);
  expect(await go(["kept"])).toEqual([1]);
});

it("A-24 · an id that is not this file's is kept for its own, of the same name and size; refused twice, it is let go", async () => {
  /** A server that has these bytes under these ids, and takes any other id. */
  const has = new Map<string, string>();
  const add = (bytes: string, lost = false) =>
    sendFile(
      "up",
      FOTO,
      async (id) => {
        const was = has.get(id);
        if (was !== undefined && was !== bytes) return "taken" as Heard;
        has.set(id, bytes);
        if (lost) throw new Error("offline");
        return "kept" as Heard;
      },
      (a) => a,
    ).catch(() => null);
  await add("uno", true);
  await add("dos");
  await add("uno");
  expect([...has.values()]).toEqual(["uno", "dos"]);
  has.clear();
  await Promise.all([add("uno", true), add("dos", true)]);
  await add("dos");
  await add("uno");
  expect([...has.values()]).toEqual(["uno", "dos"]);
  // Its row was deleted: nothing will ever answer that id.
  forgetFiles();
  expect(await go([])).toEqual([0]);
  expect(await go(["taken", "kept"])).toEqual([0, 1]);
  expect(await go(["taken", "kept"])).toEqual([0, 2]);
  expect(await go(["kept"])).toEqual([3]);
});

it("A-24 · a question's file keeps its id once it is up: given again to it, its answer did not arrive", async () => {
  expect(await go(["kept"], "answer p1", FOTO, true)).toEqual([0]);
  expect(await go(["kept"], "answer p1", FOTO, true)).toEqual([0]);
  expect(await go(["kept"], "answer p2", FOTO, true)).toEqual([1]);
});

it("A-24 · only the server's own answer says a file is kept, or its id taken", () => {
  expect(uploadHeard({ status: 200, body: '{"id":"e_01"}' })).toBe("kept");
  expect(uploadHeard({ status: 409, body: '{"error":"taken"}' })).toBe("taken");
  for (const a of [
    { status: 200, body: "<html>" },
    { status: 409, body: '{"error":"no-files"}' },
    { status: 502, body: "" },
    { error: "offline" as const },
  ])
    expect(uploadHeard(a), JSON.stringify(a)).toBe("unsure");
});
