// Two places writing the same note at once (task 245): what each one's text says is in the joined one.
import { readMarkdown, writeMarkdown } from "@boni/views";
import { describe, expect, it } from "vitest";
import { blocksSent, mergeNote, sameBlocks } from "./noteMerge.ts";

let n = 0;
const newId = () => `n${++n}`;
/** `mine` as it is on the screen: read from `base` and then changed, so that its blocks keep their ids. */
function opened(base: string, mine: string) {
  const from = readMarkdown(base).blocks.map((b) => ({ ...b, id: `s-${b.id}` }));
  const now = readMarkdown(mine).blocks;
  const ids = sameBlocks(from, now);
  return now.map((b) => ({ ...b, id: ids.get(b.id) ?? newId() }));
}
const joined = (base: string, mine: string, theirs: string) => {
  const r = mergeNote(base, opened(base, mine), theirs, newId);
  // Whether a text ends its last line is the writer's own way (packages/views, `writeMarkdown`).
  return { ...r, said: r.text.trimEnd() };
};

const LIST = "# Compra\n\n- Pan\n- Leche\n- Huevos\n\nPara el domingo.";

describe("a note's text joined with the one the server has", () => {
  it("keeps what each side wrote in its own paragraph", () => {
    const r = joined(LIST, LIST.replace("Pan", "Pan de centeno"), LIST.replace("domingo", "lunes"));
    expect(r.said).toBe(LIST.replace("Pan", "Pan de centeno").replace("domingo", "lunes"));
    expect(r.merged).toBe(true);
  });

  it("keeps the lines each side added, and takes out what one deleted and the other left", () => {
    const r = joined(
      LIST,
      LIST.replace("- Leche\n", "").replace("- Huevos", "- Huevos\n- Miel"),
      `${LIST}\n\nLlevar bolsas.`,
    );
    expect(r.said).toBe(
      "# Compra\n\n- Pan\n- Huevos\n- Miel\n\nPara el domingo.\n\nLlevar bolsas.",
    );
  });

  it("a paragraph changed on both sides stays twice, this one's first", () => {
    const r = joined("La reunión.", "La reunión del martes.", "La reunión con todos.");
    expect(r.said).toBe("La reunión del martes.\n\nLa reunión con todos.");
  });

  it("the same change on both sides is there once", () => {
    const both = LIST.replace("Leche", "Leche de avena");
    expect(joined(LIST, both, both)).toMatchObject({ said: both, merged: false });
    const added = `${LIST}\n\nUna línea nueva.`;
    expect(joined(LIST, added, `${added}\n\nY otra.`).said).toBe(`${added}\n\nY otra.`);
  });

  it("nothing new here is the server's text as it is, byte by byte, and nothing new there is this one's", () => {
    const odd = "* con asterisco\n* otra\n\n\nDos líneas en blanco";
    expect(joined("* con asterisco", "* con asterisco", odd).said).toBe(odd);
    const mine = `${LIST}\n\nMío.`;
    expect(joined(LIST, mine, LIST)).toMatchObject({ said: mine, merged: false });
  });

  it("lines alike, or the same, written in two places of the note stay each in its place (task 248)", () => {
    const base = "- Uno\n- Dos\n\n- ▾ Otros\n\n  Dentro.\n\nFinal.";
    const list = "- Uno\n- Comprar pan";
    const inside = "  Dentro.\n\n  Comprar pilas";
    const mine = base.replace("- Uno", () => list);
    const alike = joined(
      base,
      mine,
      base.replace("  Dentro.", () => inside),
    );
    expect(alike.said).toBe(mine.replace("  Dentro.", () => inside));
    // The very same words: one for each place.
    const twice = joined(
      "Uno.\n\nDos.\n\nTres.",
      "Uno.\n\nTotal:\n\nDos.\n\nTres.",
      "Uno.\n\nDos.\n\nTotal:\n\nTres.",
    );
    expect(twice.said).toBe("Uno.\n\nTotal:\n\nDos.\n\nTotal:\n\nTres.");
  });

  it("a note that was empty, and one emptied there", () => {
    expect(joined("", "Aquí.", "Allí.").said.split("\n\n").sort()).toEqual(["Allí.", "Aquí."]);
    expect(joined("Uno.\n\nDos.", "Uno.\n\nDos y medio.", "").said).toBe("Dos y medio.");
  });

  it("loses no line of either side, whatever each one did (300 pairs)", () => {
    let seed = 7;
    const rnd = (k: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % k;
    };
    let id = 0;
    const line = () => {
      const s = `Línea ${++id} inventada`;
      return [s, `- ${s}`, `## ${s}`, `> ${s}`, `- [ ] ${s}`][rnd(5)] as string;
    };
    for (let i = 0; i < 300; i++) {
      const base = Array.from({ length: 1 + rnd(8) }, line);
      const side = () => {
        const out = [...base];
        const added: string[] = [];
        for (let k = 0; k < 1 + rnd(3); k++) {
          const l = line();
          added.push(l);
          out.splice(rnd(out.length + 1), rnd(4) ? 0 : 1, l);
        }
        // What one side wrote and then took out itself is no loss.
        return { text: out.join("\n\n"), added: added.filter((l) => out.includes(l)) };
      };
      const [a, b] = [side(), side()];
      const from = base.join("\n\n");
      const r = joined(from, a.text, b.text);
      for (const l of [...a.added, ...b.added])
        expect(r.text, `${from}\n---\n${a.text}\n---\n${b.text}\n---\n${r.text}`).toContain(
          l.replace(/^\W+/, ""),
        );
      // What is on the screen is what the text says.
      expect(readMarkdown(r.text).blocks.length).toBe(r.blocks.length);
      expect(writeMarkdown(r.blocks, r.source)).toBe(r.text);
      expect(new Set(r.blocks.map((x) => x.id)).size).toBe(r.blocks.length);
    }
  });

  it("joins a note of thousands of lines in a moment", () => {
    const long = Array.from({ length: 4000 }, (_, i) => `Línea ${i} de una nota larga.`);
    const mine = long.with(10, "Cambiada aquí.").join("\n\n");
    const theirs = long.with(3900, "Cambiada allí.").join("\n\n");
    const r = joined(long.join("\n\n"), mine, theirs);
    expect(r.text).toContain("Cambiada aquí.");
    expect(r.text).toContain("Cambiada allí.");
    expect(r.blocks.length).toBe(4000);
    // Changed near both ends on both sides: what lies between is still there once.
    const mine2 = long.with(5, "Aquí, arriba.").with(3990, "Aquí, abajo.").join("\n\n");
    const theirs2 = long.with(8, "Allí, arriba.").with(3995, "Allí, abajo.").join("\n\n");
    const both = joined(long.join("\n\n"), mine2, theirs2);
    for (const l of ["Aquí, arriba.", "Aquí, abajo.", "Allí, arriba.", "Allí, abajo."])
      expect(both.text).toContain(l);
    expect(
      both.blocks.filter((b) => "text" in b && b.text === "Línea 2000 de una nota larga."),
    ).toHaveLength(1);
    expect(both.blocks.length).toBeLessThan(4010);
  });

  it("what this window had sent is its own, not written elsewhere: gone on with, or taken out (task 248)", () => {
    let n = 0;
    const join = (base: string, sent: string, now: string, theirs: string) =>
      mergeNote(
        base,
        readMarkdown(now).blocks.map((b) => ({ ...b, id: `w${++n}` })),
        theirs,
        () => `n${++n}`,
        blocksSent(base, sent),
      ).text;
    // The save arrived and its answer did not; another device wrote after it.
    const went = "Uno.\n\nComprar pan.";
    const there = "Uno.\n\nComprar pan.\n\nLlamar al taller.";
    expect(join("Uno.", went, "Uno.\n\nComprar pan y leche.", there)).toBe(
      "Uno.\n\nComprar pan y leche.\n\nLlamar al taller.",
    );
    // Taken out here: whether the save arrived is not known, and those words may be the other device's. They stay.
    expect(join("Uno.", went, "Uno.", there)).toBe(there);
    expect(join("- [ ] Pan", "- [x] Pan", "- [ ] Pan", "- [x] Pan\n- Sal")).toBe(
      "- [x] Pan\n- Sal",
    );
    // A deletion that arrived and was undone here.
    expect(join(went, "Uno.", went, "Uno.\n\nLlamar al taller.").trimEnd()).toBe(
      "Uno.\n\nLlamar al taller.\n\nComprar pan.",
    );
    expect(join(went, "Uno.\n\nComprar", went, "Uno.\n\nComprar\n\nLlamar al taller.")).toBe(there);
    // Inside a toggle.
    const toggle = "- ▾ Casa\n\n  Dentro.";
    const more = `${toggle}\n\n  Comprar pan`;
    expect(join(toggle, more, `${more} y leche.`, `${more}\n\nAllí.`)).toBe(
      `${more} y leche.\n\nAllí.`,
    );
    // A paragraph that was there, changed twice here.
    expect(join("Uno.", "Uno, dos.", "Uno, dos y tres.", "Uno, dos.\n\nAllí.")).toBe(
      "Uno, dos y tres.\n\nAllí.",
    );
    // Changed there since: both stay, as ever.
    const both = join("Uno.", went, "Uno.\n\nComprar pan y leche.", "Uno.\n\nComprar pan, hoy.");
    expect(both).toContain("Comprar pan y leche.");
    expect(both).toContain("Comprar pan, hoy.");
    // The same words that this window has in another place may be the other device's.
    expect(join("Uno.", "Ok.\n\nUno.", "Ok.\n\nUno.", "Ok.\n\nUno.\n\nOk.")).toBe(
      "Ok.\n\nUno.\n\nOk.",
    );
  });

  it("a paragraph taken to another place on one side and gone on with on the other is there once (task 267)", () => {
    const base = "Uno.\n\nDos.\n\nTres.\n\nLlamar al taller.";
    const moved = "Llamar al taller.\n\nUno.\n\nDos.\n\nTres.";
    const typed = base.replace("taller.", "taller el lunes.");
    const both = moved.replace("taller.", "taller el lunes.");
    expect(joined(base, moved, typed).said).toBe(both);
    expect(joined(base, typed, moved).said).toBe(both);
  });

  it("a line added at the end by the assistant while its last paragraph is written here (task 267)", () => {
    const base = "Uno.\n\nComprar pan.\n";
    const theirs = `${base}Un aviso bastante más largo que el párrafo al que se añade.`;
    const said =
      "Uno.\n\nComprar pan y leche.\nUn aviso bastante más largo que el párrafo al que se añade.";
    expect(joined(base, base.replace("pan", "pan y leche"), theirs).said).toBe(said);
    // The same with that paragraph sent from here and its answer lost.
    const r = mergeNote(
      "Uno.\n",
      opened("Uno.\n", "Uno.\n\nComprar pan y leche.\n"),
      theirs,
      newId,
      blocksSent("Uno.\n", base),
    );
    expect(r.text.trimEnd()).toBe(said);
    // The same line changed on both sides: both.
    expect(
      joined(base, base.replace("pan", "pan y leche"), base.replace("pan", "fruta")).said,
    ).toBe("Uno.\n\nComprar pan y leche.\n\nComprar fruta.");
  });

  it("a save refused for what was added elsewhere: a line taken out or made a paragraph here stays so (task 267)", () => {
    const base = "Uno.\nDos.\n\nFin.\n";
    const theirs = `${base}\nAviso.\n`;
    const sent = (mine: string) =>
      mergeNote(base, opened(base, mine), theirs, newId, blocksSent(base, mine)).text.trimEnd();
    expect(sent("Uno.\n\nDos.\n\nFin.\n")).toBe("Uno.\n\nDos.\n\nFin.\n\nAviso.");
    expect(sent("Uno.\n\nFin.\n")).toBe("Uno.\n\nFin.\n\nAviso.");
    const more = theirs.replace("Dos.", "Dos.\nTres.");
    expect(
      mergeNote(
        base,
        opened(base, "Uno.\n\nFin.\n"),
        more,
        newId,
        blocksSent(base, "Uno.\n\nFin.\n"),
      ).text.trimEnd(),
    ).toBe("Uno.\nTres.\n\nFin.\n\nAviso.");
  });

  it("words written again in another place are not lost with those deleted on the other side (task 267)", () => {
    const base = "Pan\n\nAceite de oliva\n\nFin.";
    const here = "Merluza congelada\n\nAceite de oliva\n\nFin.\n\nPan";
    const theirs = "Aceite de oliva\n\nFin.";
    expect(joined(base, here, theirs).said).toContain("Fin.\n\nPan");
    expect(joined(base, theirs, here).said).toContain("Fin.\n\nPan");
  });

  it("the paragraphs a save takes are those that changed, in a code block too, in a moment", () => {
    const mark = (x: string) => blocksSent("", x)[0];
    const long = Array.from({ length: 4000 }, (_, i) => `Línea ${i} de una nota larga.`);
    const changed = long.with(2000, "Cambiada.").join("\n\n");
    expect(blocksSent(long.join("\n\n"), changed)).toEqual([
      mark("Cambiada."),
      `-${mark("Línea 2000 de una nota larga.")}`,
    ]);
    const code = (x: string) => `Uno.\n\n\`\`\`\na\n\n${x}\n\nc\n\`\`\`\n\nDos.`;
    expect(blocksSent(code("b"), code("bb"))).toEqual([
      mark("```\na\n\nbb\n\nc\n```"),
      `-${mark("```\na\n\nb\n\nc\n```")}`,
    ]);
    expect(blocksSent("Uno.", "Uno.")).toEqual([]);
  });

  it("two images added in the same place at once are two, and one changed in its width is one", () => {
    const image = (file: string, w = 100) =>
      `\`\`\`boni\n${JSON.stringify({ id: "x", type: "file", file, w })}\n\`\`\``;
    const files = (text: string) => [...text.matchAll(/"file":"([^"]*)"/g)].map((m) => m[1]);
    const both = joined("Uno.", `Uno.\n\n${image("sha-a")}`, `Uno.\n\n${image("sha-b")}`);
    expect(files(both.text).sort()).toEqual(["sha-a", "sha-b"]);
    expect(both.merged).toBe(true);
    const base = `Uno.\n\n${image("sha-a")}`;
    const wide = joined(base, `Uno, aquí.\n\n${image("sha-a")}`, `Uno.\n\n${image("sha-a", 50)}`);
    expect(files(wide.text)).toEqual(["sha-a"]);
    expect(wide.text).toContain("Uno, aquí.");
  });

  it("a block that says its own id, which others name, keeps it when the other side added it", () => {
    const control = { id: "b_mes", type: "control", name: "Mes", kind: "month" };
    const theirs = `Uno.\n\n\`\`\`boni\n${JSON.stringify(control)}\n\`\`\``;
    const read = readMarkdown(theirs).blocks[1];
    expect(read?.id).toBe("b_mes");
    expect(joined("Uno.", "Uno, aquí.", theirs).blocks[1]?.id).toBe("b_mes");
  });
});
