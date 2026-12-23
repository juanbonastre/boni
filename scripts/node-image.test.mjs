/**
 * The server's containers are built on a Node image named by its exact version and digest (docs/principios.md, T-24;
 * `scripts/node-image.mjs`; task 233), and a release is told when Docker's registry has a newer one. No test here goes
 * to the network: the registry is a stand-in.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ROOT } from "./map.mjs";
import { dockerfiles, fromLine, newest, pinOf, run } from "./node-image.mjs";

const OLD = { version: "24.1.0", major: "24", digest: `sha256:${"a".repeat(64)}` };
const NEW = { version: "24.2.0", major: "24", digest: `sha256:${"b".repeat(64)}` };
const file = (from, name = "a/Dockerfile") => ({ name, text: `# A box.\n${from}\nRUN x\n` });

test("T-24 · every Dockerfile is on the same Node image, by its exact version and digest", () => {
  const files = dockerfiles(ROOT);
  assert.ok(files.length >= 2);
  assert.deepEqual(pinOf(files).problems, []);
  assert.equal(pinOf([file(fromLine(OLD))]).pin.version, "24.1.0");
  for (const bad of ["FROM node:24-alpine", "FROM node:24.1.0-alpine", `FROM node@${OLD.digest}`]) {
    const r = pinOf([file(bad)]);
    assert.equal(r.pin, null, bad);
    assert.match(r.problems[0], /T-24/);
  }
  assert.match(
    pinOf([file(fromLine(OLD)), file(fromLine(NEW), "b/Dockerfile")]).problems[0],
    /not all on the same/,
  );
});

/** A stand-in registry whose `24-alpine` is NEW. */
const registry = () => {
  const answers = {
    "/token": { token: "t" },
    "/v2/library/node/manifests/24-alpine": {
      manifests: [
        { digest: "sha256:arm", platform: { architecture: "arm64" } },
        { digest: "sha256:amd", platform: { architecture: "amd64" } },
      ],
    },
    "/v2/library/node/manifests/sha256:amd": { config: { digest: "sha256:conf" } },
    "/v2/library/node/blobs/sha256:conf": { config: { Env: ["PATH=/bin", "NODE_VERSION=24.2.0"] } },
  };
  const get = async (url) => {
    const body = answers[new URL(url).pathname];
    return new Response(JSON.stringify(body ?? {}), {
      status: body ? 200 : 404,
      headers: { "docker-content-digest": NEW.digest },
    });
  };
  return { answers, get };
};

test("T-24 · the newest image is read from the registry, and an answer not understood is no image", async () => {
  const { answers, get } = registry();
  assert.deepEqual(await newest("24", get), NEW);
  await assert.rejects(newest("99", get), /answered 404/);
  answers["/v2/library/node/blobs/sha256:conf"].config.Env = [];
  await assert.rejects(newest("24", get), /not understood/);
});

test("T-24 · it says when there is a newer image, writes it in every Dockerfile, and never says it wrote what it did not", async () => {
  const root = mkdtempSync(join(tmpdir(), "boni-node-image-"));
  after(() => rmSync(root, { recursive: true, force: true }));
  const names = ["a/Dockerfile", "b/Dockerfile"];
  for (const n of names) {
    mkdirSync(join(root, n, ".."), { recursive: true });
    writeFileSync(join(root, n), file(fromLine(OLD)).text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
  const texts = () => names.map((n) => readFileSync(join(root, n), "utf8"));
  const before = texts();
  let said = "";
  const go = (get, ...argv) => {
    said = "";
    return run(root, argv, get, (l) => {
      said += l;
    });
  };
  const down = async () => {
    throw new TypeError("fetch failed");
  };
  assert.equal(await go(down), 0);
  assert.match(said, /not known/);
  assert.equal(await go(down, "--write"), 1);
  assert.match(said, /NOTHING WAS WRITTEN/);
  const { get } = registry();
  assert.equal(await go(get), 0);
  assert.match(said, /THERE IS A NEWER ONE \(24\.1\.0 here, 24\.2\.0 there/);
  assert.deepEqual(texts(), before);
  assert.equal(await go(get, "--write"), 0);
  assert.deepEqual(texts(), [file(fromLine(NEW)).text, file(fromLine(NEW)).text]);
  assert.equal(await go(get), 0);
  assert.match(said, /24\.2\.0, the newest of Node 24/);
});
