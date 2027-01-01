import { describe, expect, it } from "vitest";
import { headerFault, keyFault, keyHeader, MASK, masker, WEB_KEYS } from "./webKey.ts";

// What a key of a web may be and how it is sent (docs/internet.md §12): invented keys.

describe("IN-34 · D-183 · how a key is sent", () => {
  it("a header with letters, digits and hyphens, and none that a request always carries or that changes where it goes", () => {
    for (const ok of ["Authorization", "X-API-Key", "apikey", "X-Contador-Token"])
      expect([ok, headerFault(ok)]).toEqual([ok, null]);
    for (const no of ["", "X Api", "X-Api:", "X\r\nHost", "clave_mía", "-x", "x-", "x".repeat(61)])
      expect([no, headerFault(no)]).toEqual([no, "shape"]);
    for (const no of [
      "Host",
      "COOKIE",
      "connection",
      "Accept",
      "User-Agent",
      "Proxy-Authorization",
    ])
      expect([no, headerFault(no)]).toEqual([no, "taken"]);
    for (const no of ["X-Forwarded-Host", "Sec-Fetch-Site", "Content-Length", "Transfer-Encoding"])
      expect([no, headerFault(no)]).toEqual([no, "taken"]);
  });

  it("a key of visible signs, with no space nor line break, of 8 to 4,096", () => {
    expect(keyFault("abcd1234")).toBeNull();
    expect(keyFault("a".repeat(WEB_KEYS.chars))).toBeNull();
    expect(keyFault("abcd123")).toBe("short");
    expect(keyFault("a".repeat(WEB_KEYS.chars + 1))).toBe("long");
    for (const no of ["clave con espacio", "abcd1234\r\nX-Otra: 1", "abcd1234ñ", "abcd1234\u0000"])
      expect(keyFault(no)).toBe("shape");
  });

  it("with «Bearer» in front or alone", () => {
    const k = { header: "Authorization", bearer: true };
    expect(keyHeader(k, "abcd1234")).toEqual({ name: "Authorization", value: "Bearer abcd1234" });
    expect(keyHeader({ header: "X-API-Key", bearer: false }, "abcd1234")).toEqual({
      name: "X-API-Key",
      value: "abcd1234",
    });
  });
});

describe("IN-37 · D-183 · a key out of a text", () => {
  it("as it is, in any case and as an address writes it, whatever signs it has", () => {
    const key = "a+b/c$&(1).==";
    const mask = masker(key);
    expect(mask(`x ${key} y ${encodeURIComponent(key)} z ${key.toUpperCase()}`)).toBe(
      `x ${MASK} y ${MASK} z ${MASK}`,
    );
    expect(mask("nada de eso: a+b/c")).toBe("nada de eso: a+b/c");
  });

  it("whichever of its signs a program writes another way: for an address, in a JSON inside another or in a page", () => {
    const mask = masker("Zx81/abcd+efgh/ijkl==");
    for (const x of [
      "Zx81/abcd%2Befgh/ijkl%3d%3D",
      "Zx81%252Fabcd%252Befgh%252Fijkl%253D%253D",
      String.raw`Zx81\/abcd+efgh\/ijkl==`,
      String.raw`Zx81/abcd\u002Befgh\\/ijkl\u003d=`,
      "Zx81&#x2F;abcd&#43;efgh&sol;ijkl&equals;&#061;",
      `&#90;&#x78;81/abcd&amp;plus;efgh/ijkl==`,
    ])
      expect(mask(`a ${x} b ${x}.`), x).toBe(`a ${MASK} b ${MASK}.`);
    const bars = String.raw`ab\\cd\"ef&gh`;
    expect(masker(bars)(`a ${JSON.stringify(bars)} b`)).toBe(`a "${MASK}" b`);
    for (const x of ["Zx81/abcd efgh/ijkl==", "Zx81/Zx81/abcd", "%2B\\\\&#43;"])
      expect(mask(x)).toBe(x);
  });

  it("the longest one, in the largest answer, made to take long", () => {
    const key = Array.from({ length: WEB_KEYS.chars }, (_, i) =>
      String.fromCharCode(33 + ((i * 7 + ((i * i) % 13)) % 94)),
    ).join("");
    const mask = masker(key);
    expect(mask(`x${key.replaceAll("+", "&#43;")}y`)).toBe(`x${MASK}y`);
    const almost = key.slice(0, -1).repeat(200);
    expect(mask(almost)).toBe(almost);
  });
});
