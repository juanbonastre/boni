import { execFileSync } from "node:child_process";
import type { LookupAddress } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { askWeb, WebError, type WebKeyHeader, type WebTestOptions } from "./web.ts";

/**
 * The request of «Consultar una web» (docs/internet.md IN-01, IN-04, IN-10) against servers of the test itself: "the site"
 * on 127.0.0.1 and "the inside" on 127.0.0.2, which the tests block. The certificate is made here, for one name. Nothing
 * leaves this machine, and every refusal is also checked at the other end: no request arrived.
 */
const dir = mkdtempSync(join(tmpdir(), "boni-web-"));
const [key, cert] = [join(dir, "k.pem"), join(dir, "c.pem")];
execFileSync(
  "openssl",
  [
    "req",
    "-x509",
    "-newkey",
    "ec",
    "-pkeyopt",
    "ec_paramgen_curve:prime256v1",
    "-nodes",
    ...["-days", "2", "-subj", "/CN=sitio.example.org", "-keyout", key, "-out", cert],
    ...["-addext", "subjectAltName=DNS:sitio.example.org,DNS:www.sitio.example.org"],
  ],
  { stdio: "ignore" },
);
const tls = { key: readFileSync(key), cert: readFileSync(cert) };
const ca = tls.cert.toString();
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const open: { close: () => void }[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.close();
});
async function site(
  host: string,
  answer: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ port: number; asked: string[] }> {
  const asked: string[] = [];
  const server = createServer(tls, (req, res) => {
    const body: Buffer[] = [];
    req.on("data", (b: Buffer) => body.push(b));
    req.on("end", () => {
      asked.push(
        `${req.method} ${req.url}\n${req.rawHeaders.join("|")}\n${Buffer.concat(body).toString()}`,
      );
      answer(req, res);
    });
  });
  await new Promise<void>((r) => server.listen(0, host, () => r()));
  open.push({
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  });
  return { port: (server.address() as AddressInfo).port, asked };
}
const at =
  (...ips: string[]) =>
  async (): Promise<LookupAddress[]> => [{ address: ips.shift() ?? "127.0.0.1", family: 4 }];
const LIMITS = { maxBytes: 1_000_000, timeoutMs: 5_000, redirects: 3 };
const ask = (
  address: string,
  port: number,
  more: WebTestOptions = {},
  limits: typeof LIMITS & { page?: boolean; key?: WebKeyHeader } = LIMITS,
) =>
  askWeb(address, limits, {
    port,
    ca,
    resolve: at(),
    isBlocked: (ip) => ip === "127.0.0.2",
    ...more,
  });
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "answered",
    (e: unknown) => (e instanceof WebError ? e.code : String(e)),
  );
const json = (res: ServerResponse, text = "{}") => {
  res.setHeader("content-type", "application/json");
  res.end(text);
};

describe("IN-01 · D-120 · what is sent", () => {
  it("only a GET, with no body, no cookie, no key and always the same headers", async () => {
    const s = await site("127.0.0.1", (_, res) => {
      res.setHeader("set-cookie", "a=1");
      json(res);
    });
    const url = "https://sitio.example.org/precios?dia=2026-12-30";
    expect(await ask(url, s.port)).toMatchObject({ status: 200, type: "application/json" });
    await ask(url, s.port);
    expect(s.asked[0]).toBe(
      `GET /precios?dia=2026-12-30\naccept|application/json, text/csv;q=0.9, text/plain;q=0.8|accept-encoding|identity|user-agent|Boni|Host|sitio.example.org:${s.port}|Connection|close\n`,
    );
    expect(s.asked[1]).toBe(s.asked[0]);
  });
});

describe("IN-30 · IN-36 · D-183 · with a key of his", () => {
  const KEY = { name: "Authorization", value: "Bearer clave-inventada-1" };
  const url = "https://sitio.example.org/consumo";

  it("the same request with one header more", async () => {
    const s = await site("127.0.0.1", (_, res) => json(res));
    await ask(url, s.port, {}, { ...LIMITS, key: KEY });
    await ask(
      url,
      s.port,
      {},
      { ...LIMITS, page: true, key: { name: "X-API-Key", value: "abcd1234" } },
    );
    expect(s.asked[0]).toBe(
      `GET /consumo\naccept|application/json, text/csv;q=0.9, text/plain;q=0.8|accept-encoding|identity|user-agent|Boni|Authorization|Bearer clave-inventada-1|Host|sitio.example.org:${s.port}|Connection|close\n`,
    );
    expect(s.asked[1]).toContain("|X-API-Key|abcd1234|");
  });

  it("no redirect is followed, not even within the site: the key goes to the address it was given for and nowhere else", async () => {
    for (const to of [
      "/consumo/",
      "https://otro.example.org/",
      "http://sitio.example.org/consumo",
    ]) {
      const s = await site("127.0.0.1", (_, res) => {
        res.statusCode = 302;
        res.setHeader("location", to);
        res.end();
      });
      const e = await ask(url, s.port, {}, { ...LIMITS, key: KEY }).catch((x: unknown) => x);
      expect(e).toMatchObject({ code: "keyed", host: new URL(to, url).hostname });
      expect(String((e as Error).message)).not.toContain("clave");
      expect(s.asked).toHaveLength(1);
    }
  });

  it("a header of another thing, or a key that would write one more, is not sent", async () => {
    const s = await site("127.0.0.1", (_, res) => json(res));
    for (const key of [
      { name: "Host", value: "clave-inventada-1" },
      { name: "X-Api\r\nHost", value: "clave-inventada-1" },
      { name: "X-Api", value: "clave-inventada\r\nX-Otra: 1" },
    ])
      expect(await codeOf(ask(url, s.port, {}, { ...LIMITS, key }))).toBe("shape");
    expect(s.asked).toEqual([]);
  });
});

describe("IN-04 · D-120 · where it goes", () => {
  it("an address of a wrong shape is not asked, nor is its name looked for", async () => {
    let looked = 0;
    const resolve = async () => {
      looked++;
      return [{ address: "127.0.0.1", family: 4 as const }];
    };
    for (const a of ["http://sitio.example.org/", "https://nas.local/", "https://127.0.0.1/"])
      expect(await codeOf(ask(a, 1, { resolve }))).toBe("shape");
    expect(looked).toBe(0);
  });

  it("a name that leads inside, at first or the second time it is looked at, is not asked", async () => {
    const inside = await site("127.0.0.2", (_, res) => json(res));
    const resolve = at("127.0.0.1", "127.0.0.2");
    const outside = await site("127.0.0.1", (_, res) => json(res));
    expect(await codeOf(ask("https://sitio.example.org/", outside.port, { resolve }))).toBe(
      "answered",
    );
    expect(await codeOf(ask("https://sitio.example.org/", inside.port, { resolve }))).toBe(
      "not-public",
    );
    expect(inside.asked).toEqual([]);
  });

  it("without the test's own hands, an address of this machine or of the house is refused", async () => {
    for (const ip of ["127.0.0.1", "192.168.1.10", "100.64.0.1", "169.254.169.254"])
      expect(await codeOf(askWeb("https://sitio.example.org/", LIMITS, { resolve: at(ip) }))).toBe(
        "not-public",
      );
  });

  it("a certificate of another name, or one nobody vouches for, is no site: nothing is sent", async () => {
    const s = await site("127.0.0.1", (_, res) => json(res));
    expect(await codeOf(ask("https://otro.example.org/", s.port))).toBe("certificate");
    expect(
      await codeOf(
        askWeb("https://sitio.example.org/", LIMITS, {
          port: s.port,
          resolve: at(),
          isBlocked: () => false,
        }),
      ),
    ).toBe("certificate");
    expect(s.asked).toEqual([]);
  });

  it("follows a redirect within the site, three at most, and none to another, to http or inside", async () => {
    const to: Record<string, string> = {
      "/a": "/b",
      "/b": "https://sitio.example.org/c",
      "/otro": "https://otro.example.org/robo?x=1",
      "/plano": "http://sitio.example.org/c",
      "/dentro": "https://127.0.0.2/",
      "/puerto": "https://sitio.example.org:8443/",
      "/vuelta": "/vuelta",
      "/clave": "/c?token=abc",
    };
    const s = await site("127.0.0.1", (req, res) => {
      const next = to[req.url ?? ""];
      if (!next) return json(res, '{"llego":1}');
      res.writeHead(302, { location: next });
      res.end();
    });
    const go = (path: string) => ask(`https://sitio.example.org${path}`, s.port);
    expect((await go("/a")).body.toString()).toBe('{"llego":1}');
    for (const [path, code] of [
      ["/otro", "other-site"],
      ["/plano", "other-site"],
      ["/dentro", "other-site"],
      ["/puerto", "other-site"],
      ["/vuelta", "redirects"],
      ["/clave", "shape"],
    ] as const)
      expect([path, await codeOf(go(path))]).toEqual([path, code]);
    await expect(go("/otro")).rejects.toMatchObject({ host: "otro.example.org" });
    expect(s.asked.filter((a) => a.startsWith("GET /vuelta"))).toHaveLength(4);
  });
});

describe("IN-33 · D-154 · a page someone reads", () => {
  const read = (address: string, port: number) => ask(address, port, {}, { ...LIMITS, page: true });
  it("the same bare request, that asks for the page first, and says where it ended", async () => {
    const s = await site("127.0.0.1", (_, res) => {
      res.setHeader("set-cookie", "a=1");
      res.end("hola");
    });
    const url = "https://sitio.example.org/articulo";
    expect(await read(url, s.port)).toMatchObject({ status: 200, address: url });
    expect(s.asked).toEqual([
      `GET /articulo\naccept|text/html, application/xhtml+xml;q=0.9, text/plain;q=0.8, */*;q=0.1|accept-encoding|identity|user-agent|Boni|Host|sitio.example.org:${s.port}|Connection|close\n`,
    ]);
  });

  it("«www.» or without it is the same site for a page, and for nothing else; any other site is not followed", async () => {
    const s = await site("127.0.0.1", (req, res) => {
      const www = req.headers.host?.startsWith("www.");
      const to =
        req.url === "/robo"
          ? "https://wwwsitio.example.org/"
          : req.url === "/abajo"
            ? "https://otro.sitio.example.org/"
            : www
              ? null
              : `https://www.sitio.example.org${req.url}`;
      if (!to) return res.end("hola");
      res.writeHead(301, { location: to });
      res.end();
    });
    expect(await read("https://sitio.example.org/a", s.port)).toMatchObject({
      address: "https://www.sitio.example.org/a",
    });
    for (const path of ["robo", "abajo"])
      expect(await codeOf(read(`https://sitio.example.org/${path}`, s.port))).toBe("other-site");
    expect(await codeOf(ask("https://sitio.example.org/a", s.port))).toBe("other-site");
  });
});

describe("IN-10 · how much and how long", () => {
  it("takes an answer of just the limit and none of one byte more, said before or not", async () => {
    const s = await site("127.0.0.1", (req, res) => {
      const n = Number(req.url?.slice(1).split("-")[0]);
      if (req.url?.endsWith("dicho")) res.setHeader("content-length", n);
      res.write(Buffer.alloc(n - 1, 97));
      res.end("b");
    });
    const small = { ...LIMITS, maxBytes: 100_000 };
    const go = (path: string) => ask(`https://sitio.example.org/${path}`, s.port, {}, small);
    expect((await go("100000")).body).toHaveLength(100_000);
    expect(await codeOf(go("100001"))).toBe("too-large");
    expect(await codeOf(go("100001-dicho"))).toBe("too-large");
  });

  it("an answer that never ends, one cut in the middle and a site that is not there are no answer", async () => {
    const s = await site("127.0.0.1", (req, res) => {
      res.setHeader("content-length", 50);
      res.write("{");
      if (req.url === "/corta") setImmediate(() => res.destroy());
    });
    const brief = { ...LIMITS, timeoutMs: 300 };
    expect(await codeOf(ask("https://sitio.example.org/lenta", s.port, {}, brief))).toBe(
      "no-answer",
    );
    expect(await codeOf(ask("https://sitio.example.org/corta", s.port))).toBe("no-answer");
    const lost = async () => {
      throw Object.assign(new Error("no"), { code: "ENOTFOUND" });
    };
    expect(await codeOf(ask("https://sitio.example.org/", s.port, { resolve: lost }))).toBe(
      "no-answer",
    );
  });

  it("an error is its number, and what it says is not read", async () => {
    const s = await site("127.0.0.1", (_, res) => {
      res.writeHead(503, { "content-type": "text/html" });
      res.end("<b>Pulsa aquí</b>");
    });
    const r = await ask("https://sitio.example.org/", s.port);
    expect([r.status, r.body.length]).toEqual([503, 0]);
  });
});
