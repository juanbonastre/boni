import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { requestJson } from "./json.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => new Promise((r) => s.close(r))));
});
async function serve(handler: Parameters<typeof createServer>[1]) {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    handler?.(req, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  servers.push(server);
  return { hits, at: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

describe("requestJson", () => {
  it("goes over https to public addresses alone, and touches nothing else", async () => {
    const inside = await serve((_q, res) => res.end("{}"));
    await expect(requestJson(inside.at, { method: "GET" })).rejects.toThrow("https");
    const secure = inside.at.replace("http:", "https:");
    await expect(requestJson(secure, { method: "GET" })).rejects.toThrow("not public");
    await expect(
      requestJson(secure.replace("127.0.0.1", "localhost"), { method: "GET" }),
    ).rejects.toThrow("not public");
    expect(inside.hits).toEqual([]);
  });

  it("sends its method, headers and body, and gives a refusal with what it says", async () => {
    let got = "";
    const api = await serve((req, res) => {
      req.on("data", (c) => {
        got += c;
      });
      req.on("end", () => {
        res.statusCode = 429;
        res.end(JSON.stringify({ error: "SLOW", key: req.headers.authorization }));
      });
    });
    const r = await requestJson(`${api.at}/x?a=1`, {
      method: "POST",
      headers: { authorization: "Bearer t" },
      body: '{"ñ":1}',
      allowPrivate: true,
    });
    expect(r).toEqual({ status: 429, json: { error: "SLOW", key: "Bearer t" } });
    expect(got).toBe('{"ñ":1}');
    expect(api.hits).toEqual(["POST /x?a=1"]);
  });

  it("follows no redirect, for its headers carry a key, and cuts an answer too large", async () => {
    const there = await serve((_q, res) => res.end("{}"));
    const here = await serve((_q, res) => {
      res.writeHead(302, { location: there.at });
      res.end("moved");
    });
    expect(await requestJson(here.at, { method: "GET", allowPrivate: true })).toEqual({
      status: 302,
      json: null,
    });
    expect(there.hits).toEqual([]);
    const large = await serve((_q, res) => res.end("x".repeat(5000)));
    await expect(
      requestJson(large.at, { method: "GET", maxBytes: 1000, allowPrivate: true }),
    ).rejects.toThrow("too large");
  });
});
