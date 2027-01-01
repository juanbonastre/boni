/**
 * The owner's own Claude plan as a model of the chat (docs/suscripciones.md, D-126). The server asks the box that runs
 * Claude Code, signed in by the owner inside it, over its Unix socket: it never has the sign-in, nor who it is of.
 *
 * The plan is for its subscriber's own use, so what may spend it is decided here and not on the screen: one account of
 * the server (BONI_SUBSCRIPTION names it, and it keeps the server: D-125), its switch on (off until the owner turns it on), a personal device, and a
 * message written in the chat. Its models are of no connection of «Modelos» (`claude-code:…` is no choice
 * `parseChoice` reads), so an automation's step, a tag, a row «De la cuenta», an evaluation and the reading of a mail
 * refuse them as they refuse any id that is not a loaded model; and this provider answers no role but the planner's.
 * No other model stands in for it: what fails is said, and the owner picks another.
 *
 * It can answer in the chat that looks before it answers too (D-176, D-191), once its owner says so: off, it plans. The
 * box still gives it no tools: what it may ask for goes to it as text and comes back as text (chatInText.ts), and the
 * agent runs it, or not, as for any model.
 */
import { randomUUID } from "node:crypto";
import { createConnection } from "node:net";
import {
  charged,
  chatByText,
  jsonIn,
  type ModelProvider,
  type ModelRequest,
  ProviderError,
  type TextCall,
} from "@boni/agent";
import type { UserStore } from "@boni/store";
import {
  DEFAULT_SOCKET,
  MAX_ANSWER_BYTES,
  MAX_MS,
  MAX_REQUEST_BYTES,
  PLAN_MODELS,
  type PlanAnswer,
  type PlanCode,
  type PlanModel,
  type PlanRequest,
  planAnswer,
} from "@boni/subscription";

/** What the journal and the ids say made the call; not one of «Modelos»' connections. */
export const PLAN = "claude-code";
const SWITCH = "models/plan";
const LOOKS = "models/plan-looks";
const idOf = (m: PlanModel) => `${PLAN}:${m}`;

/** Why the box gave nothing: its own code, or that it is not there. */
export type PlanFailure = PlanCode | "unavailable" | "aborted";
export type PlanReply = PlanAnswer | { id: string; ok: false; error: "unavailable" | "aborted" };
/** One request to the box. */
export type PlanCall = (q: PlanRequest, signal?: AbortSignal) => Promise<PlanReply>;

/** Asks the box at `socket`; closing the connection (`signal`, the time) ends its call. */
export const planBox =
  (socket = process.env.BONI_SUBSCRIPTION_SOCKET ?? DEFAULT_SOCKET): PlanCall =>
  (q, signal) =>
    new Promise((resolve) => {
      const s = createConnection(socket);
      const parts: Buffer[] = [];
      let size = 0;
      let done = false;
      const end = (r: PlanReply) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", aborted);
        s.destroy();
        resolve(r);
      };
      const no = (error: PlanFailure) => end({ id: q.id, ok: false, error } as PlanReply);
      const aborted = () => no("aborted");
      // The call's own time, and room for the program to start and to end.
      const timer = setTimeout(() => no("timeout"), (q.op === "ask" ? q.ms : 45_000) + 10_000);
      if (signal?.aborted) return aborted();
      signal?.addEventListener("abort", aborted, { once: true });
      s.on("data", (d: Buffer) => {
        const at = d.indexOf(10);
        parts.push(at < 0 ? d : d.subarray(0, at));
        size += d.length;
        if (size > MAX_ANSWER_BYTES * 2) return no("bad-body");
        if (at < 0) return;
        try {
          const r = planAnswer(JSON.parse(Buffer.concat(parts).toString("utf8")), q.id);
          return r ? end(r) : no("bad-body");
        } catch {
          return no("bad-body");
        }
      });
      s.on("error", () => no("unavailable"));
      s.on("close", () => no("unavailable"));
      const line = `${JSON.stringify(q)}\n`;
      if (Buffer.byteLength(line) > MAX_REQUEST_BYTES) return no("too-long");
      s.write(line);
    });

/** The provider's codes the run says in words (`run.why.model.*`); the plan's own have theirs. */
const CODES: Partial<Record<PlanFailure, string>> = {
  "signed-out": "plan-signed-out",
  limit: "plan-limit",
  busy: "plan-busy",
  unavailable: "plan-unavailable",
  network: "plan-network",
  overloaded: "plan-provider",
  "server-error": "plan-provider",
  invalid: "plan-failed",
  failed: "plan-failed",
};
/** What may have spent the plan though it gave nothing: kept in the journal, as any call. */
type Usage = Awaited<ReturnType<ModelProvider["complete"]>>["usage"];
const SPENT = new Set<PlanFailure>(["aborted", "timeout", "max-tokens", "refusal", "bad-body"]);

export interface PlanChoice {
  id: string;
  model: PlanModel;
}

export interface OwnerPlanOptions {
  /** The account whose owner signed in; null: the server has no plan. */
  owner: () => number | null;
  /** Whether an account keeps the server (D-125): the box is the machine's, as the server's own model keys are. */
  keepsServer: (account: number) => boolean;
  store: (account: number) => UserStore;
  call: PlanCall;
}

export class OwnerPlan {
  private o: OwnerPlanOptions;
  constructor(o: OwnerPlanOptions) {
    this.o = o;
  }

  /** The server has a plan, it is this account's, and the account keeps the server (asked each time). */
  has(account: number): boolean {
    return this.o.owner() === account && this.o.keepsServer(account);
  }
  /** The owner turned it on. */
  on(account: number): boolean {
    return this.has(account) && this.o.store(account).setting(SWITCH) === "on";
  }

  /** It looks before it answers, where the account's chat does. Off until he says so: by plan is how it was proved. */
  looks(account: number): boolean {
    return this.o.store(account).setting(LOOKS) === "on";
  }
  setLooks(account: number, on: boolean): void {
    this.o.store(account).setSetting(LOOKS, on ? "on" : null);
  }

  /** What a conversation may be answered with, from this device. */
  choices(account: number, trust: string): PlanChoice[] {
    return trust === "personal" && this.on(account)
      ? PLAN_MODELS.map((model) => ({ id: idOf(model), model }))
      : [];
  }

  /** The planner of a message written now, from this device, in a conversation that has `id`; null: none of these. */
  provider(account: number, trust: string, id: string): ModelProvider | null {
    const c = this.choices(account, trust).find((x) => x.id === id);
    return c ? this.planner(account, c.model) : null;
  }

  private planner(account: number, model: PlanModel): ModelProvider {
    /** One text in and one out. */
    const ask =
      (signal?: AbortSignal): TextCall =>
      async (system, input) => {
        // Turned off while the turn went on: it is not used again.
        if (!this.on(account)) throw new ProviderError("plan-off");
        const r = await this.o.call(
          { id: randomUUID(), op: "ask", model, system, input, ms: MAX_MS },
          signal,
        );
        // The plan pays: nothing of it is money of the month's budget, and nothing is of an unknown price.
        const free = (input: number, output: number): Usage => ({
          input,
          output,
          cost: 0,
        });
        if (!r.ok) {
          const e = new ProviderError(CODES[r.error] ?? r.error);
          const sent = Math.ceil((system.length + JSON.stringify(input).length) / 4);
          throw SPENT.has(r.error) ? charged(e, free(sent, 0)) : e;
        }
        if (!("text" in r)) throw new ProviderError("bad-body");
        return { text: r.text, usage: free(r.input, r.output), model: r.model };
      };
    return {
      id: PLAN,
      model,
      privacy: "external-api",
      chats: this.looks(account),
      complete: async (req: ModelRequest, call) => {
        // It plans turns, whoever holds it.
        if (req.role !== "planner" || req.images?.length) throw new ProviderError("plan-chat-only");
        const one = ask(call?.signal);
        if (req.chat) return chatByText(req, one);
        const { text, usage, model } = await one(req.system, req.input);
        try {
          return { json: jsonIn(text), usage, model };
        } catch (e) {
          throw e instanceof ProviderError ? charged(e, usage) : e;
        }
      },
    };
  }

  /** Whether the box answers and is signed in, asked now. */
  async state(
    account: number,
  ): Promise<{ on: boolean; looks: boolean; state: "ready" | string; version: string }> {
    const r = await this.o.call({ id: randomUUID(), op: "status" });
    const ready = r.ok && "ready" in r;
    return {
      on: this.on(account),
      looks: this.looks(account),
      state: ready ? "ready" : r.ok ? "failed" : r.error,
      version: ready ? r.version : "",
    };
  }

  /** On only while the box is there and signed in; off always. Null: done; else why not. */
  async turn(account: number, on: boolean): Promise<string | null> {
    if (on) {
      const { state } = await this.state(account);
      if (state !== "ready") return CODES[state as PlanFailure] ?? "plan-failed";
    }
    this.o.store(account).setSetting(SWITCH, on ? "on" : null);
    return null;
  }
}
