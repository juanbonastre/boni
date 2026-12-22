import { expect, it } from "vitest";
import { translator } from "../i18n.ts";
import { ApiError, OfflineError, TimeoutError } from "./api.ts";
import { type NotKept, notKeptText, unsendable, whyNotKept } from "./filesNotKept.ts";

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
