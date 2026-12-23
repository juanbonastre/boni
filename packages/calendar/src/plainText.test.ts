import { describe, expect, it } from "vitest";
import { plainText } from "./plainText.ts";
import { linksOf, videoLink } from "./video.ts";

describe("an external description as plain text (543)", () => {
  it("keeps the lines, the words and the addresses of an HTML one", () => {
    expect(
      plainText('<a href="https://ejemplo.example/sala">Sala</a><br><b>Traer</b> pan &amp; agua'),
    ).toBe("Sala (https://ejemplo.example/sala)\nTraer pan & agua");
    expect(plainText("<p>Uno</p><p>Dos&nbsp;tres</p><ul><li>a</li><li>b</li></ul>")).toBe(
      "Uno\n\nDos tres\n\n• a\n• b",
    );
  });

  it("does not say twice an address that is its own words", () => {
    const url = "https://ejemplo.example/x";
    expect(plainText(`<a href="${url}">${url}</a>`)).toBe(url);
  });

  it("still finds the video call of a link", () => {
    const description = plainText('<a href="https://meet.google.com/abc-defg-hij">Entrar</a>');
    expect(videoLink({ location: "", description })).toBe("https://meet.google.com/abc-defg-hij");
    expect(linksOf({ location: "", description })).toHaveLength(1);
  });

  it("leaves a plain text as it is", () => {
    for (const s of ["a < b y c > d", "Escribe a <ana@example.com>", "Uno\n  Dos &amp; tres", ""])
      expect(plainText(s)).toBe(s);
    expect(plainText("si a < 3<br>fin")).toBe("si a < 3\nfin");
  });

  it("never gives markup it was given escaped a second life", () => {
    // Painted as text always; here only that it is decoded once.
    expect(plainText("<b>x</b> &amp;lt;i&amp;gt;")).toBe("x &lt;i&gt;");
  });
});
