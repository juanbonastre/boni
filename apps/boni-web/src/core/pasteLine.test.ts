import { describe, expect, it } from "vitest";
import { cleanPaste, inOneLine, titleLine } from "./pasteLine.ts";

const field = (value: string, selectionStart: number, selectionEnd = selectionStart) => ({
  value,
  selectionStart,
  selectionEnd,
});

describe("t02-08 · what is pasted in a title goes in already in one line, so Undo fits it", () => {
  it("its line ends are spaces, and none is doubled beside the words there are", () => {
    expect(cleanPaste(field("Pegar A", 0, 7), "Otro\r\nnombre", titleLine)).toBe("Otro nombre");
    expect(cleanPaste(field("Pegar A", 0, 7), "Otro\nnombre", inOneLine)).toBe("Otro nombre");
    expect(cleanPaste(field("Hola  a", 5), "\nmundo\t cruel", inOneLine)).toBe(" mundo\t cruel");
    expect(cleanPaste(field("Hola a", 5), "mundo\n", titleLine)).toBe("mundo ");
    expect(cleanPaste(field("Hola a", 5), " mundo\n\ncruel ", titleLine)).toBe("mundo cruel ");
    expect(cleanPaste(field("Hola a", 4), " mundo  cruel ", titleLine)).toBe(" mundo cruel");
  });

  it("a paste that is already one line is the browser's own", () => {
    expect(cleanPaste(field("Hola a", 5), "mundo ", titleLine)).toBeNull();
    expect(cleanPaste(field("Hola", 0, 4), "dos  espacios", inOneLine)).toBeNull();
  });
});
