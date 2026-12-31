// What is said of a save the server did not take (task 220, problem 322): its reason, and «Inténtalo de nuevo» only where it can work.
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { ApiError, OfflineError } from "./api.ts";
import { refusalText, type Saving } from "./refusal.ts";

const AGAIN = /Inténtalo de nuevo|Try again/;
const says = (what: Saving, status: number, code: string, body: object = {}, lang = "es") =>
  refusalText(
    translator(lang as "es" | "en"),
    lang,
    new ApiError(status, code, code, { error: code, ...body }),
    what,
  );

describe("why a save was not taken", () => {
  it("says the limit passed, or what does not fit", () => {
    expect(says("row", 400, "too-long", { max: 10_000 })).toBe("Máximo 10.000 caracteres");
    expect(says("row", 400, "too-long", { max: 10_000 }, "en")).toBe("Maximum 10,000 characters");
    expect(says("column", 400, "too-long")).toBe("Máximo 80 caracteres");
    expect(says("row", 400, "too-long")).toBe("No se pudo guardar el cambio");
    expect(says("page", 400, "bad-title")).toBe("Máximo 120 caracteres");
    expect(says("column", 400, "too-many", { max: 200 })).toBe("Máximo 200 valores en una lista");
    expect(says("row", 400, "too-many", { max: 5_000 })).toBe(
      "Demasiadas filas: hasta 5000 a la vez",
    );
    expect(says("row", 400, "bad-values", { kind: "date" })).toBe("Fecha no válida");
    expect(says("row", 400, "bad-values", { kind: "select" })).toBe(
      "Ese valor ya no está en la lista",
    );
    expect(says("column", 409, "taken")).toBe("Ya hay una columna con ese nombre");
    // Problem 396: a collection with others inside says which; its own table may count none.
    const inside = { inside: ["Clásicos", "Poesía"] };
    expect(says("collection", 409, "not-empty", inside)).toBe(
      "Tiene dentro «Clásicos», «Poesía»: mueve o borra antes lo que tiene dentro.",
    );
    expect(says("collection", 409, "not-empty", inside, "en")).toContain("“Clásicos”, “Poesía”");
    expect(says("collection", 409, "not-empty")).toContain("Solo se borra una colección vacía");
    // D-12: a move that would mix two columns says which, and with what.
    const of = { column: "Estado", at: "Libros", other: "Fase", into: "Obras", missing: ["Leído"] };
    const differs = (why: string) => says("collection", 409, "columns-differ", { why, ...of });
    expect(differs("kind")).toContain("la columna «Estado» de «Libros» es de otro tipo allí");
    expect(differs("name")).toContain("su columna «Fase» y la columna «Estado» de «Libros»");
    expect(differs("taken")).toContain("«Obras»: allí ya hay otra columna «Estado»");
    expect(differs("options")).toContain("sí usa: Leído");
    expect(differs("nuevo")).not.toContain("{");
    const en = says("collection", 409, "columns-differ", { why: "kind", ...of }, "en");
    expect(en).toContain("the column “Estado” of “Libros” is of another type there");
    // Problem 545.
    expect(says("page", 413, "too-large")).toBe("Sin guardar: la página pasa de 8 MB");
    expect(says("page", 413, "too-large", {}, "en")).toBe("Not saved: the page is over 8 MB");
    expect(says("column", 409, "option-taken")).toBe("Ya hay un valor con ese nombre");
    expect(says("collection", 409, "taken")).toBe("Ya hay una colección con ese nombre.");
    expect(says("row", 404, "not-found")).toBe("Fila borrada");
    expect(says("page", 410, "deleted")).toBe("Esta página ya no existe.");
    expect(says("row", 404, "http_404")).toContain("Tu servidor de Boni es anterior");
    expect(says("row", 403, "personal-device-only")).toContain("dispositivo personal");
  });

  it("offers to try again only where it can work: no answer, or a server that failed", () => {
    const t = translator("es");
    for (const what of ["page", "row", "own"] as const) {
      for (const code of ["bad-spec", "bad-body", "bad-values", "nuevo", "too-long", "taken"])
        for (const lang of ["es", "en"]) {
          const text = says(what, 400, code, {}, lang);
          expect(text).toBeTruthy();
          expect(text, code).not.toMatch(AGAIN);
        }
      expect(says(what, 500, "http_500")).toMatch(AGAIN);
      expect(says(what, 429, "busy")).toMatch(AGAIN);
      expect(refusalText(t, "es", new OfflineError("x"), what)).toMatch(AGAIN);
    }
  });
});
