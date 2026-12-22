import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "./i18n.ts";
import { feedProblem, serverAddress, serverProblem } from "./problems.ts";
import { RemoteError } from "./remote.ts";

describe("serverAddress", () => {
  it("adds the scheme that is missing: https, or http on the home network", () => {
    expect(serverAddress("boni.example.com")).toBe("https://boni.example.com");
    expect(serverAddress(" boni.example.com/ ")).toBe("https://boni.example.com");
    expect(serverAddress("192.0.2.7")).toBe("http://192.0.2.7");
    expect(serverAddress("servidor:8787")).toBe("http://servidor:8787");
    expect(serverAddress("[2001:db8::7]:8787")).toBe("http://[2001:db8::7]:8787");
    expect(serverAddress("https://[2001:db8::7]")).toBe("https://[2001:db8::7]");
    expect(serverAddress("HTTP://boni.example.com/calendario")).toBe(
      "http://boni.example.com/calendario",
    );
  });
  it("refuses what is no address", () => {
    for (const typed of ["", "https://", "mi servidor", "ftp://example.com", "a:b:c"])
      expect(serverAddress(typed)).toBeNull();
  });
});

describe("what went wrong, in words", () => {
  afterEach(() => setLocale("es"));
  it("says of a server what to look at", () => {
    const url = "https://boni.example.com";
    expect(serverProblem(new RemoteError("network", "Failed to fetch"), url)).toMatch(
      /^boni\.example\.com no responde/,
    );
    expect(serverProblem(new TypeError("x is not JSON"), url)).toMatch(
      /no hay un servidor de Boni/,
    );
  });
  it("says of a feed why it was not downloaded, never a code", () => {
    setLocale("es");
    expect(feedProblem("getaddrinfo ENOTFOUND example.invalid")).toBe(
      "no se encuentra example.invalid",
    );
    expect(feedProblem('Unable to resolve host "example.invalid": No address')).toBe(
      "no se encuentra example.invalid",
    );
    expect(feedProblem("The address is not public")).toBe("la dirección es privada");
    expect(feedProblem("HTTP 404")).toBe("en esa dirección no hay nada");
    expect(feedProblem("HTTP 503")).toBe("su servidor falla ahora");
    expect(feedProblem("connect ECONNREFUSED 192.0.2.7:443")).toBe("su servidor no responde");
    expect(feedProblem("something new")).toBe("su servidor falla ahora");
    setLocale("en");
    expect(feedProblem("HTTP 404")).toBe("there is nothing at that address");
  });
});
