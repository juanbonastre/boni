import { expect, it } from "vitest";
import type { DataType } from "./agent.ts";
import { fileName, titleShown } from "./fileName.ts";

it("writes out what hides or turns a file's name round (541)", () => {
  expect(fileName("Q9inv\u202efdp.exe")).toBe("Q9inv⟦U+202E⟧fdp.exe");
  expect(fileName("a\u200bb.pdf")).toBe("a⟦U+200B⟧b.pdf");
});

it("leaves an emoji's own joiners and any other name as they are", () => {
  for (const name of ["año nuevo.pdf", "❤️ 👩‍💻 1️⃣.png", "تقرير.pdf"])
    expect(fileName(name)).toBe(name);
});

it("only a collection that keeps files has file names for titles", () => {
  const type = (kind: string) => ({ fields: [{ id: "f", type: kind }] }) as unknown as DataType;
  expect(titleShown(type("file"), "x\u202ey")).toBe("x⟦U+202E⟧y");
  expect(titleShown(type("text"), "x\u202ey")).toBe("x\u202ey");
  expect(titleShown(undefined, "x")).toBe("x");
});
