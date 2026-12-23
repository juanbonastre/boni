import { expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { ApiError, OfflineError, TimeoutError } from "./api.ts";
import { acceptedName, type NotKept, notKeptText, unsendable, whyNotKept } from "./filesNotKept.ts";

it("problems 72 and 73 · why a file was not kept: the connection is called that", () => {
  expect(whyNotKept(new OfflineError("fetch failed"))).toBe("offline");
  expect(whyNotKept(new TimeoutError(30))).toBe("slow");
  expect(whyNotKept(new ApiError(413, "too-big", ""))).toBe("big");
  expect(whyNotKept(new ApiError(400, "bad-name", ""))).toBe("name");
  expect(whyNotKept(new ApiError(500, "disk", ""))).toBe("refused");
  expect(unsendable(0, 10)).toBe("empty");
  expect(unsendable(11, 10)).toBe("big");
  expect(unsendable(10, 10)).toBeNull();
});

it("problem 72 · one notice names the files, each with its reason; many are counted", () => {
  for (const lang of ["es", "en"] as const) {
    const t = translator(lang);
    const some: NotKept[] = [
      { name: "acta.pdf", why: "big" },
      { name: "vacio.txt", why: "empty" },
      { name: "nota.txt", why: "unplaced" },
    ];
    const said = notKeptText(t, some);
    for (const x of [
      "acta.pdf",
      t("file.why.big"),
      "vacio.txt",
      t("file.why.empty"),
      t("file.why.unplaced"),
    ])
      expect(said).toContain(x);
    const many = Array.from({ length: 9 }, (_, i): NotKept => ({ name: `f${i}`, why: "offline" }));
    expect(notKeptText(t, many)).toContain(t("file.lost.more", { n: 5 }));
    expect(notKeptText(t, many)).not.toContain("f4");
  }
});

it("problem 334 · a file's name goes as the server takes it: one name, not hidden, not too long, its extension kept", () => {
  const as = (raw: string) => acceptedName(raw, "archivo");
  // What it takes already stays.
  for (const ok of ["acta.pdf", "Foto 1 (2).png", "sin extensión", "a".repeat(180)])
    expect(as(ok)).toBe(ok);
  expect(as(".oculto.png")).toBe("oculto.png");
  expect(as("actas/enero.pdf")).toBe("actas-enero.pdf");
  expect(as("actas\\enero\n.pdf")).toBe("actas-enero-.pdf");
  expect(as(" .. ")).toBe("archivo");
  expect(as("")).toBe("archivo");
  // Only an extension: it is kept as one, so an image is still an image.
  expect(as(".png")).toBe("archivo.png");
  expect(as("... .JPG")).toBe("archivo.JPG");
  const long = as(`${"a".repeat(205)}.png`);
  expect(long).toMatch(/^a+\.png$/);
  expect(long.length).toBeLessThanOrEqual(180);
  // Never cut through a character.
  expect(as(`${"📄".repeat(120)}.pdf`)).toMatch(/^(📄)+\.pdf$/u);
});
