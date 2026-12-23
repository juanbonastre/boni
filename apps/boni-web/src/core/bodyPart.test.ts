// A long note's text sent as what changed in it (task 225, problem 411), with a server that puts the part in as
// apps/server/src/data.ts does: only while it holds the very text the part was made on.
import { describe, expect, it } from "vitest";
import { AgentApi } from "./agent.ts";
import type { Transport } from "./api.ts";
import { type BodyPart, partOf } from "./bodyPart.ts";

const put = (now: string, p: BodyPart) => now.slice(0, p.at) + p.put + now.slice(p.at + p.cut);

describe("what changed in a long note's text (problem 411)", () => {
  it("is a few characters, and gives the whole text back wherever it changed", () => {
    const text = "Una línea inventada de la nota.\n".repeat(500);
    const cases = [
      `${text.slice(0, 8000)}unas palabras${text.slice(8000)}`,
      `al principio ${text}`,
      `${text}al final`,
      text.slice(0, 300) + text.slice(420),
      `${text.slice(0, 50)}otra${text.slice(60)}`,
      text,
    ];
    for (const next of cases) {
      const p = partOf({ text, mark: "m" }, next) as BodyPart;
      expect(put(text, p)).toBe(next);
      expect(p.put.length).toBeLessThan(140);
    }
    // Most of it is another text: it goes whole.
    expect(partOf({ text, mark: "m" }, "Otra cosa entera")).toBeNull();
  });

  it("never parts an emoji in two", () => {
    const pad = "x".repeat(40);
    for (const [was, next] of [
      [`${pad}😀${pad}`, `${pad}😁${pad}`],
      [`${pad}😀😁${pad}`, `${pad}😁${pad}`],
      [`${pad}😀${pad}`, `${pad}😀😀${pad}`],
      [`${pad}𝐀${pad}`, `${pad}😀${pad}`],
    ] as const) {
      const p = partOf({ text: was, mark: "m" }, next) as BodyPart;
      expect(put(was, p)).toBe(next);
      expect(p.put).not.toMatch(/\p{Cs}/u);
    }
  });
});

/** A server with one long note; `marks: false`, one from before the parts. */
function server(first: string, marks = true) {
  const s = { text: first, puts: [] as { body?: string; bodyPart?: BodyPart }[] };
  const mark = () => (marks ? { bodyMark: `m:${s.text}` } : {});
  const say = (status: number, body: unknown) => ({
    ok: true as const,
    status,
    body: JSON.stringify(body),
  });
  const transport: Transport = {
    request: async (method, _path, body) => {
      if (method === "GET")
        return say(200, { row: { id: "r1", values: {}, updated: 1, body: s.text, ...mark() } });
      const b = body as { body?: string; bodyPart?: BodyPart };
      s.puts.push(b);
      if (b.bodyPart && b.bodyPart.of !== `m:${s.text}`) return say(409, { error: "body-changed" });
      s.text = b.bodyPart ? put(s.text, b.bodyPart) : (b.body ?? s.text);
      return say(200, { row: { id: "r1", values: {}, updated: 2, ...mark() } });
    },
  };
  return { s, api: new AgentApi(transport) };
}

describe("the app's saves of a long note (problem 411)", () => {
  const long = "Una línea inventada de la nota.\n".repeat(1000);

  it("sends the change alone, save after save, and the whole when the server does not know the text", async () => {
    const { s, api } = server(long);
    await api.dataRow("r1");
    await api.updateRow("r1", {}, `uno ${long}`);
    await api.updateRow("r1", {}, `uno dos ${long}`);
    expect(s.text).toBe(`uno dos ${long}`);
    expect(s.puts.every((b) => b.bodyPart)).toBe(true);
    expect(s.puts.map((b) => [b.body, b.bodyPart?.put])).toEqual([
      [undefined, "uno "],
      [undefined, "dos "],
    ]);
    // Written elsewhere meanwhile: the part is refused and the whole goes, over it, as before the parts.
    s.text = "Escrito en otro dispositivo";
    await api.updateRow("r1", {}, `uno dos tres ${long}`);
    expect(s.puts.slice(2).map((b) => b.body !== undefined)).toEqual([false, true]);
    expect(s.text).toBe(`uno dos tres ${long}`);
    // The answer of the whole one is known again.
    await api.updateRow("r1", {}, `uno dos ${long}`);
    expect(s.puts.at(-1)?.bodyPart).toMatchObject({ put: "", cut: 5 });
    expect(s.text).toBe(`uno dos ${long}`);
  });

  it("two saves at a time end in the last text, never in the first one's", async () => {
    const { s, api } = server(long);
    await api.dataRow("r1");
    await Promise.all([
      api.updateRow("r1", {}, `a ${long}`),
      api.updateRow("r1", {}, `a b ${long}`),
    ]);
    expect(s.text).toBe(`a b ${long}`);
    s.text = "Escrito en otro dispositivo";
    await Promise.all([
      api.updateRow("r1", {}, `a b c ${long}`),
      api.updateRow("r1", {}, `a b c d ${long}`),
    ]);
    expect(s.text).toBe(`a b c d ${long}`);
  });

  it("sends the whole to a server that gives no mark, and no text with a property alone", async () => {
    const { s, api } = server(long, false);
    await api.dataRow("r1");
    await api.updateRow("r1", {}, `uno ${long}`);
    expect(s.puts).toEqual([{ values: {}, body: `uno ${long}` }]);
    await api.updateRow("r1", { f_nombre: "Otro" });
    expect(s.puts[1]).toEqual({ values: { f_nombre: "Otro" } });
  });
});
