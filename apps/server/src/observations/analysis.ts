/**
 * The server's side of the analysis process (docs/datos.md DT-25): started when a question about closed months comes,
 * gone after a minute with none. One question at a time; one that takes too long, or a process that takes more memory
 * than it was given, is ended: that question fails, the server goes on, and the next question starts another.
 */
import { type ChildProcess, fork } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ObsRow } from "@boni/store";
import type { AnalysisAsk, ClosedFile } from "./analysisProcess.ts";

type AnswerOf<A extends AnalysisAsk> = A extends { op: "close" }
  ? ClosedFile | null
  : A extends { op: "rows" }
    ? ObsRow[]
    : number;

/** What DuckDB may take, and what its process may before it is ended: DuckDB's limit does not count all it reserves. */
export interface AnalysisLimits {
  duck: number;
  process: number;
}
const MB = 1024 * 1024;
/** From the memory the server sees (memory.ts, DT-07): an eighth, between 256 MB and 1 GB; its process, half as much again. */
export function limitsFrom(limit: number): AnalysisLimits {
  const duck = Math.min(Math.max(limit / 8, 256 * MB), 1024 * MB);
  return { duck: Math.floor(duck), process: Math.floor(duck * 1.5) };
}

/** It did not answer: it could not, it took too long, or it ended. What it was asked can be asked again later. */
export class AnalysisFailed extends Error {}

interface Asked {
  id: number;
  ask: AnalysisAsk;
  ok: (out: never) => void;
  no: (e: Error) => void;
}
interface Options {
  limits: AnalysisLimits;
  /** Where DuckDB spills what does not fit in its memory, and new files are written before they are kept. */
  tmp: string;
  log?: (line: string) => void;
  idleMs?: number;
  longestMs?: number;
  /** The program it runs (a test's own). */
  program?: string;
}

const IDLE_MS = 60_000;
const LONGEST_MS = 60_000;
const LOOK_MS = 250;

/** What a process holds, in bytes; null where the system does not say. */
function resident(pid: number): number | null {
  try {
    const m = /^VmRSS:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/status`, "utf8"));
    return m ? Number(m[1]) * 1024 : null;
  } catch {
    return null;
  }
}

export class Analysis {
  readonly tmp: string;
  private readonly o: Options;
  private child: ChildProcess | null = null;
  private queue: Asked[] = [];
  private now: Asked | null = null;
  private asked = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private look: ReturnType<typeof setInterval> | undefined;
  private closed = false;

  constructor(o: Options) {
    this.o = o;
    this.tmp = o.tmp;
    // What a stop left half made.
    rmSync(o.tmp, { recursive: true, force: true });
  }

  get running(): boolean {
    return this.child !== null;
  }
  get pid(): number | undefined {
    return this.child?.pid;
  }

  ask<A extends AnalysisAsk>(ask: A): Promise<AnswerOf<A>> {
    if (this.closed) return Promise.reject(new AnalysisFailed("closed"));
    return new Promise((ok, no) => {
      this.queue.push({ id: ++this.asked, ask, ok: ok as Asked["ok"], no });
      this.next();
    });
  }

  close(): void {
    this.closed = true;
    this.end("closed");
    for (const w of this.queue.splice(0)) w.no(new AnalysisFailed("closed"));
    rmSync(this.tmp, { recursive: true, force: true });
  }

  private next(): void {
    if (this.now || !this.queue.length) return;
    clearTimeout(this.timer);
    const child = this.start();
    this.now = this.queue.shift() as Asked;
    child.ref();
    child.channel?.ref();
    child.send({ id: this.now.id, ask: this.now.ask });
    this.timer = setTimeout(() => this.end("too long"), this.o.longestMs ?? LONGEST_MS);
    this.look = setInterval(() => {
      const held = child.pid === undefined ? null : resident(child.pid);
      if (held !== null && held > this.o.limits.process) this.end("too much memory");
    }, LOOK_MS);
  }

  private start(): ChildProcess {
    if (this.child) return this.child;
    mkdirSync(this.tmp, { recursive: true, mode: 0o700 });
    const program =
      this.o.program ?? fileURLToPath(new URL("./analysisProcess.ts", import.meta.url));
    const child = fork(program, [], {
      // Nothing of the server's own environment, which has its keys.
      env: {
        PATH: process.env.PATH,
        OBS_MEMORY_MB: String(Math.floor(this.o.limits.duck / MB)),
        OBS_TMP: this.tmp,
      },
      execArgv: ["--disable-warning=ExperimentalWarning", "--max-old-space-size=128"],
      serialization: "advanced",
      stdio: ["ignore", "ignore", "ignore", "ipc"],
    });
    this.child = child;
    child.on("message", (m: { id: number; out?: never; failed?: string }) => {
      const w = this.now;
      if (this.child !== child || w?.id !== m.id) return;
      this.rest(child);
      if (m.failed === undefined) w.ok(m.out as never);
      else {
        this.o.log?.(`analysis: a question failed (${m.failed})`);
        w.no(new AnalysisFailed(m.failed));
      }
      this.next();
    });
    child.on("error", () => this.end("it did not start", child));
    child.on("exit", () => this.end("it ended", child));
    return child;
  }

  /** It answered: with nothing else to do it goes in a while, and until then it does not keep the server alive. */
  private rest(child: ChildProcess): void {
    this.now = null;
    clearTimeout(this.timer);
    clearInterval(this.look);
    child.unref();
    child.channel?.unref();
    this.timer = setTimeout(() => this.end("idle"), this.o.idleMs ?? IDLE_MS);
    this.timer.unref();
  }

  private end(why: string, which = this.child): void {
    if (!which || this.child !== which) return;
    this.child = null;
    clearTimeout(this.timer);
    clearInterval(this.look);
    which.kill("SIGKILL");
    const w = this.now;
    this.now = null;
    if (!w) return;
    this.o.log?.(`analysis: ended (${why}) while it was asked something; the server goes on`);
    w.no(new AnalysisFailed(why));
    if (!this.closed) this.next();
  }
}
