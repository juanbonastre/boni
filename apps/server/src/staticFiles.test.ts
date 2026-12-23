// The web apps' own files as the server sends them (task 225, problem 410): compressed once for each way a browser
// takes, the same bytes when it takes none, 304 when it has them already, and the new ones when the file changes.
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { codingFor, staticFiles } from "./staticFiles.ts";

const dir = mkdtempSync(join(tmpdir(), "static-files-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const put = (name: string, text: string) => {
  const file = join(dir, name);
  writeFileSync(file, text);
  return file;
};
const LONG = "const inventado = 'una línea del programa';\n".repeat(400);

describe("the web apps' files are sent compressed (problem 410)", () => {
  it("sends a long text file as the browser takes it, and as it is to one that takes nothing", async () => {
    const files = staticFiles();
    const app = put("app.js", LONG);
    const br = await files(app, { "accept-encoding": "gzip, deflate, br, zstd" });
    expect(br.status).toBe(200);
    expect(br.headers).toMatchObject({
      "content-type": "text/javascript; charset=utf-8",
      "content-encoding": "br",
      vary: "Accept-Encoding",
      "content-length": String(br.body?.length),
    });
    expect(brotliDecompressSync(br.body as Buffer).toString()).toBe(LONG);
    expect((br.body as Buffer).length).toBeLessThan(LONG.length / 4);
    const gz = await files(app, { "accept-encoding": "gzip" });
    expect(gz.headers["content-encoding"]).toBe("gzip");
    expect(gunzipSync(gz.body as Buffer).toString()).toBe(LONG);
    const plain = await files(app, {});
    expect(plain.headers["content-encoding"]).toBeUndefined();
    expect(plain.headers.vary).toBe("Accept-Encoding");
    expect(plain.body?.toString()).toBe(LONG);
    // Three ways of sending it, three names: a cache never answers one for another.
    expect(new Set([br, gz, plain].map((a) => a.headers.etag)).size).toBe(3);
  });

  it("compresses a file once, however many ask for it", async () => {
    const files = staticFiles();
    const app = put("once.js", LONG);
    const ask = () => files(app, { "accept-encoding": "br" });
    const [a, b] = await Promise.all([ask(), ask()]);
    const c = await ask();
    expect(b.body).toBe(a.body);
    expect(c.body).toBe(a.body);
  });

  it("leaves alone what is small, a picture and a map", async () => {
    const files = staticFiles();
    for (const [name, text] of [
      ["small.js", "1;"],
      ["icon.png", LONG],
      ["app.js.map", LONG],
    ] as const) {
      const r = await files(put(name, text), { "accept-encoding": "br, gzip" });
      expect(r.headers["content-encoding"], name).toBeUndefined();
      expect(r.headers.vary, name).toBeUndefined();
      expect(r.body?.toString(), name).toBe(text);
    }
  });

  it("answers 304 to who has it, and the new one when the file changes", async () => {
    const files = staticFiles();
    const page = put("index.html", LONG);
    const asked = { "accept-encoding": "br" };
    const etag = (await files(page, asked)).headers.etag as string;
    const same = await files(page, { ...asked, "if-none-match": `"otra", W/${etag}` });
    expect([same.status, same.body, same.headers.etag]).toEqual([304, undefined, etag]);
    // What it has was compressed another way: that is not what it asks for now.
    expect((await files(page, { "if-none-match": etag })).status).toBe(200);
    put("index.html", `${LONG}// cambiado`);
    utimesSync(page, new Date(), new Date(Date.now() + 5000));
    const next = await files(page, { ...asked, "if-none-match": etag });
    expect(next.status).toBe(200);
    expect(brotliDecompressSync(next.body as Buffer).toString()).toContain("// cambiado");
  });

  it("fails as before for a file that is not there", async () => {
    await expect(staticFiles()(join(dir, "nada.js"), {})).rejects.toThrow();
  });

  it("reads what the browser takes: its weights, a refusal and any", () => {
    expect(codingFor(undefined)).toBeNull();
    expect(codingFor("identity")).toBeNull();
    expect(codingFor("gzip, br;q=0")).toBe("gzip");
    expect(codingFor("br;q=0.2, gzip;q=0.8")).toBe("gzip");
    expect(codingFor("*")).toBe("br");
    expect(codingFor("*;q=0")).toBeNull();
    expect(codingFor("br;q=malo, gzip")).toBe("gzip");
  });
});
