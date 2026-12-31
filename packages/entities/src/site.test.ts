import { describe, expect, it } from "vitest";
import { credentialParam, siteFault, WEB_ADDRESS_MAX } from "./site.ts";

// Which addresses an automation may ask, by their shape alone (docs/internet.md IN-04, D-120).
describe("IN-04 · D-120 · an address by its shape", () => {
  it("takes https and a whole name, with its path and its query", () => {
    for (const a of [
      "https://api.example.org",
      "https://api.example.org/archives/70/download_json?locale=es&date=2026-12-30",
      "https://xn--maana-pta.example.org/ñ",
    ])
      expect([a, siteFault(a)]).toEqual([a, null]);
  });

  it("says why it does not take any other", () => {
    for (const [a, why] of [
      ["", "shape"],
      ["api.example.org/x", "shape"],
      ["https://", "shape"],
      ["https://api.example.org/a b", "shape"],
      ["https://api.example.org\\@otro.example.org/", "shape"],
      ["https://api.exa\nmple.org/", "shape"],
      ["http://api.example.org/", "scheme"],
      ["file:///etc/hosts", "scheme"],
      ["https://api.example.org:8443/", "port"],
      ["https://api.example.org:443/", "port"],
      ["https://ana@api.example.org/", "user"],
      ["https://ana:clave@api.example.org/", "user"],
      ["https://93.184.216.34/", "number"],
      ["https://0x7f.1/", "number"],
      ["https://2130706433/", "number"],
      ["https://[::1]/", "number"],
      ["https://nas/", "private"],
      ["https://localhost/", "private"],
      ["https://nas.local/", "private"],
      ["https://nas.LOCAL./", "private"],
      ["https://caja.home.arpa/", "private"],
      ["https://boni.ejemplo.ts.net/", "private"],
      ["https://api.example.org/?token=abc", "key"],
      ["https://api.example.org/?API_KEY=abc", "key"],
      [`https://api.example.org/${"a".repeat(WEB_ADDRESS_MAX)}`, "long"],
    ] as const)
      expect([a, siteFault(a)]).toEqual([a, why]);
  });

  it("a query name that carries a key is told by its name, with a value", () => {
    expect(credentialParam("https://a.example.org/?q=1&token=x")).toBe("token");
    expect(credentialParam("https://a.example.org/?token=")).toBeNull();
    expect(credentialParam("https://a.example.org/?key=x&code=2")).toBeNull();
  });
});
