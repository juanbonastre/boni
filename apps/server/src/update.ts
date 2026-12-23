import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

/**
 * The server's side of its own update (docs/servidor.md, «Actualizarse»; A-51): it reads what the piece outside it
 * says (`out/`, which it cannot write) and leaves what the owner asks (`in/`). It installs nothing and could not: the
 * piece (updater/boni-update.py) looks the release up by itself, and agent-sudo alone knows whether the code is good.
 * The code is written once, in a file that is gone in a second, and in no log.
 */

/** The update under way, or how the last one ended. */
export interface UpdateRun {
  id: string | null;
  version: string;
  previous: string;
  /** code · checking · downloading · building · copying · starting · undoing · done */
  phase: string;
  /** installed · nothing-changed · rolled-back · broken · refused; null while it goes on. */
  outcome: string | null;
  reason: string | null;
  startedAt: number;
  endedAt: number | null;
}

export interface UpdateView {
  /** Whether this server has the piece beside it; without it, the rest is null. */
  on: boolean;
  current: string | null;
  /** The newest release, when it is newer than the one running. */
  release: {
    version: string;
    commit: string;
    date: string;
    needs: string;
    ci: "green" | "red" | "running";
  } | null;
  /** When GitHub was last asked, and what went wrong then. */
  lookedAt: number | null;
  lookError: string | null;
  run: UpdateRun | null;
  /** The desktop apps' versions that go with this server (A-52): the ones of its own source. */
  desktop: { boni: string; calendar: string } | null;
}

/** They are in the same release as this code, so an app never goes ahead of the server it talks to. */
const desktop = ((): UpdateView["desktop"] => {
  const version = (app: string) =>
    String(
      JSON.parse(readFileSync(new URL(`../../${app}/package.json`, import.meta.url), "utf8"))
        .version,
    );
  try {
    return { boni: version("boni-desktop"), calendar: version("calendar-desktop") };
  } catch {
    return null;
  }
})();

export class UpdateError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}

export const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const CODE = /^\d{6}$/;
const NOTHING: UpdateView = {
  on: false,
  current: null,
  release: null,
  lookedAt: null,
  lookError: null,
  run: null,
  desktop,
};

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const number = (v: unknown): number | null => (typeof v === "number" ? v : null);

const newer = (a: string, b: string): boolean => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number)) as [number[], number[]];
  const i = x.findIndex((n, at) => n !== y[at]);
  return i >= 0 && (x[i] ?? 0) > (y[i] ?? 0);
};

/** Codes that were not good an assistant may bring in an hour: the piece takes five in all, and the rest are his. */
const MAX_ASSISTANT_REFUSED = 2;

export class ServerUpdate {
  private dir: string | null;
  private takenMs: number;
  private refused: number[] = [];

  /** `dir`: the folder shared with the piece (BONI_UPDATE); null: this server is not updated from the app.
   * `takenMs`: how long a request may wait there before it counts as nobody listening. */
  constructor(dir: string | null, takenMs = 8000) {
    this.dir = dir;
    this.takenMs = takenMs;
  }

  private read(name: string): Record<string, unknown> | null {
    try {
      const v: unknown = JSON.parse(readFileSync(join(this.dir ?? "", "out", name), "utf8"));
      return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  view(): UpdateView {
    if (!this.dir) return NOTHING;
    const a = this.read("available.json");
    const current = text(a?.current);
    if (!a || !current) return NOTHING;
    const r = (a.release ?? null) as Record<string, unknown> | null;
    const version = text(r?.version);
    const commit = text(r?.commit);
    const ci = r?.ci === "green" || r?.ci === "red" ? r.ci : "running";
    const u = this.read("run.json");
    return {
      on: true,
      current,
      release:
        r && version && commit && newer(version, current)
          ? { version, commit, date: text(r.date) ?? "", needs: text(r.needs) ?? "", ci }
          : null,
      lookedAt: number(a.at),
      lookError: text(a.error),
      run: u
        ? {
            id: text(u.id),
            version: text(u.version) ?? "",
            previous: text(u.previous) ?? "",
            phase: text(u.phase) ?? "",
            outcome: text(u.outcome),
            reason: text(u.reason),
            startedAt: number(u.startedAt) ?? 0,
            endedAt: number(u.endedAt),
          }
        : null,
      desktop,
    };
  }

  /** Leaves a request, and waits for the piece to take it: one nobody takes goes away, never to be done later. */
  private async ask(q: Record<string, string>): Promise<string> {
    const v = this.view();
    if (!this.dir || !v.on) throw new UpdateError("update-off");
    if (v.run && v.run.outcome === null) throw new UpdateError("update-running");
    const id = randomUUID();
    const file = join(this.dir, "in", "request.json");
    if (existsSync(file)) throw new UpdateError("update-running");
    try {
      writeFileSync(`${file}.tmp`, JSON.stringify({ ...q, id }), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch {
      rmSync(`${file}.tmp`, { force: true });
      throw new UpdateError("update-off");
    }
    for (let ms = 0; ms < this.takenMs; ms += 100) {
      if (!existsSync(file)) return id;
      await wait(100);
    }
    rmSync(file, { force: true });
    throw new UpdateError("update-nobody");
  }

  /** «Buscar ahora»: GitHub is asked again; the answer comes in `view` a moment later. */
  async look(): Promise<void> {
    await this.ask({ ask: "look" });
  }

  /**
   * The newer release published now, asked for by an assistant with the code the owner has just given it (the MCP's
   * `server_update`). It waits until the code is known to be good or not, a second or two, and no longer: the update stops
   * this server. A wrong code is counted, so that a confused assistant does not use up the owner's own tries; one whose
   * answer has not come counts too.
   */
  async installFor(version: string, code: string, waitMs = 15_000): Promise<UpdateRun | null> {
    const at = Date.now();
    this.refused = this.refused.filter((t) => at - t < 3_600_000);
    if (this.refused.length >= MAX_ASSISTANT_REFUSED) throw new UpdateError("too-many-codes");
    const v = this.view();
    if (!v.on) throw new UpdateError("update-off");
    if (!v.release) throw new UpdateError("update-none");
    if (v.release.version !== version) throw new UpdateError("update-changed");
    if (v.release.ci !== "green") throw new UpdateError(`update-ci-${v.release.ci}`);
    const id = await this.install({ version, commit: v.release.commit, code });
    this.refused.push(at);
    let run: UpdateRun | null = null;
    for (let ms = 0; ms < waitMs; ms += 100) {
      run = this.view().run;
      if (run?.id === id && (run.phase !== "code" || run.outcome !== null)) break;
      await wait(100);
    }
    if (run?.id !== id) return null;
    if (run.outcome !== "refused" && (run.phase !== "code" || run.outcome !== null))
      this.refused.splice(this.refused.indexOf(at), 1);
    return run;
  }

  /** The release he saw, by its version and commit, and his code: the piece refuses it if it is no longer that one. */
  async install(b: { version?: unknown; commit?: unknown; code?: unknown }): Promise<string> {
    const [version, commit, code] = [text(b.version), text(b.commit), text(b.code)];
    if (!version || !commit || !code || !VERSION.test(version) || !COMMIT.test(commit))
      throw new UpdateError("bad-request");
    if (!CODE.test(code)) throw new UpdateError("update-code");
    const r = this.view().release;
    if (r && (r.version !== version || r.commit !== commit))
      throw new UpdateError("update-changed");
    return await this.ask({ ask: "install", version, commit, code });
  }
}
