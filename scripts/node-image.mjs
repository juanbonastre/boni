#!/usr/bin/env node
/**
 * The Node image the server's containers are built on (docs/principios.md, T-24; docs/servidor.md, «Actualizarse»). The
 * Dockerfiles name it by its exact version and digest: with a tag such as `node:24-alpine`, the machine that builds goes
 * on with the copy it already had, and Node's and Alpine's security fixes never arrive. A new line in the repository is
 * what brings them, with the next release. Without arguments it says whether Docker's registry has a newer one of the same
 * major; `--write` puts it in every Dockerfile, and fails if it could not. `changelog.mjs collect`
 * runs it at each release.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FROM = /^FROM .*$/gm;
/** `FROM node:24.24.0-alpine@sha256:…`: the version is for whoever reads it, the digest is what is fetched. */
const PIN = /^FROM node:((\d+)\.\d+\.\d+)-alpine@(sha256:[0-9a-f]{64})$/;

/** The one image every Dockerfile is on, and what is wrong with them, as sentences. `files`: `{ name, text }`. */
export function pinOf(files) {
  const problems = [];
  const lines = new Set();
  for (const f of files)
    for (const l of f.text.match(FROM) ?? ["(no FROM)"]) {
      if (!PIN.test(l))
        problems.push(
          `${f.name}: «${l}» is not «FROM node:<x.y.z>-alpine@sha256:…»: a tag alone is not fetched again (T-24)`,
        );
      lines.add(l);
    }
  if (lines.size > 1) problems.push("the Dockerfiles are not all on the same Node image (T-24)");
  const m = PIN.exec([...lines][0] ?? "");
  return {
    problems,
    pin: m && !problems.length ? { version: m[1], major: m[2], digest: m[3] } : null,
  };
}

export const fromLine = (v) => `FROM node:${v.version}-alpine@${v.digest}`;
export const withImage = (text, v) => text.replace(FROM, () => fromLine(v));

const INDEX = "application/vnd.oci.image.index.v1+json";
const MANIFEST = "application/vnd.oci.image.manifest.v1+json";

/** What `node:<major>-alpine` is now in Docker's registry: its digest and the Node inside it. */
export async function newest(major, get = fetch) {
  const ask = async (url, headers = {}) => {
    const r = await get(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
    return r;
  };
  const { token } = await (
    await ask(
      "https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/node:pull",
    )
  ).json();
  const image = (path, accept) =>
    ask(`https://registry-1.docker.io/v2/library/node/${path}`, {
      authorization: `Bearer ${token}`,
      accept,
    });
  const index = await image(`manifests/${major}-alpine`, INDEX);
  const digest = index.headers.get("docker-content-digest");
  const one = (await index.json()).manifests.find((m) => m.platform?.architecture === "amd64");
  const { config } = await (await image(`manifests/${one.digest}`, MANIFEST)).json();
  const { config: inside } = await (await image(`blobs/${config.digest}`, "*/*")).json();
  const version = inside.Env.find((e) => e.startsWith("NODE_VERSION="))?.slice(13);
  const found = { version, major: String(major), digest };
  if (!PIN.test(fromLine(found))) throw new Error("the registry's answer is not understood");
  return found;
}

/** Every Dockerfile of the repository at `root`, with its text. */
export function dockerfiles(root) {
  const names = execFileSync("git", ["ls-files", "--", "Dockerfile", "*/Dockerfile"], {
    cwd: root,
    encoding: "utf8",
  });
  return names
    .split("\n")
    .filter(Boolean)
    .map((name) => ({ name, text: readFileSync(join(root, name), "utf8") }));
}

/** What the command says and does to the Dockerfiles of `root`; the answer is its exit code. */
export async function run(root, argv, get = fetch, say = console.log) {
  const files = dockerfiles(root);
  if (!files.length) return 0;
  const write = argv.includes("--write");
  const { pin, problems } = pinOf(files);
  for (const p of problems) say(p);
  if (!pin) return 1;
  let now;
  try {
    now = await newest(pin.major, get);
  } catch (e) {
    const why = e.cause?.code ?? e.message;
    say(
      `node image: ${pin.version}; whether there is a newer one is not known (${why})${write ? ": NOTHING WAS WRITTEN" : ""}`,
    );
    return write ? 1 : 0;
  }
  if (now.digest === pin.digest) {
    say(`node image: ${pin.version}, the newest of Node ${pin.major}`);
    return 0;
  }
  if (write) {
    for (const f of files) writeFileSync(join(root, f.name), withImage(f.text, now));
    say(`node image: ${now.version} written in ${files.map((f) => f.name).join(" and ")}`);
    return 0;
  }
  say(
    `node image: THERE IS A NEWER ONE (${pin.version} here, ${now.version} there; the same number is a rebuild with Alpine's fixes).\n  Put it in this release: \`node scripts/node-image.mjs --write\`, and build both images once.`,
  );
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  http.setGlobalProxyFromEnv?.();
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  process.exitCode = await run(root, process.argv.slice(2));
}
