/**
 * The chat answered with the owner's ChatGPT plan (docs/suscripciones.md, D-185): OpenAI's Responses API as «Sign in with
 * ChatGPT» takes it, with a token of his in place of a key (what may use it is decided in apps/server/src/chatgpt.ts).
 * No SDK. In a turn as a loop (`chat`) the model may ask for tools, which only the code runs; otherwise it answers with the
 * plan as JSON text.
 *
 * That route refuses a request with a field it does not take (`max_output_tokens`, `temperature`, `metadata`… OpenAI's
 * «Preview limitations», read 2027-01-01), so a call is bounded by its time and the size of its answer, not by tokens. Nothing is
 * kept at OpenAI to go on from (`store: false`): what the model thought goes back sealed, as it came.
 *
 * It answers no role but the planner's, and nothing it costs is money of the month's budget: the plan pays.
 */
import { boundedFetch, isTooLong } from "./answerBody.ts";
import { charged, jsonIn, ProviderError } from "./anthropic.ts";
import type {
  CallOptions,
  ChatCall,
  ChatMessage,
  ModelProvider,
  ModelRequest,
  ModelResponse,
  Usage,
} from "./providers.ts";

export const CHATGPT = "chatgpt";
const RESPONSES = "https://api.openai.com/v1/responses";

export interface ChatGptOptions {
  model: string;
  /** His token now, asked before each call; `refused`: the one OpenAI did not take. It fails with the code to say. */
  token: (refused?: string) => Promise<string>;
  /**
   * The models known not to take how much to reason nor to give what they thought sealed: learned, and kept by whoever
   * makes the provider, as there is one per turn.
   */
  bare?: Set<string>;
  timeoutMs?: number;
  /** Tests only: a stand-in for the API. */
  fetch?: typeof fetch;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The error inside an answer, however deep OpenAI puts it. */
function errorIn(body: unknown): { code: string; param: string } {
  let d = isObj(body) ? body : {};
  for (let i = 0; i < 4; i++) {
    const inner = [d.response, d.error, d.detail].find(isObj);
    if (!inner) break;
    d = inner;
  }
  const code = typeof d.error === "string" ? d.error : d.code;
  return {
    code: typeof code === "string" ? code : "",
    param: typeof d.param === "string" ? d.param : "",
  };
}

/**
 * OpenAI's own name of an error and its status, to look it up by: «invalid_grant (400)». Only a name is taken: what is a
 * sentence may carry what was sent.
 */
export function chatGptNamed(status: number | null, body: unknown): string {
  const { code } = errorIn(body);
  const name = /^[a-z0-9_.-]{1,80}$/i.test(code) ? code : "";
  return [name, status && (name ? `(${status})` : `HTTP ${status}`)].filter(Boolean).join(" ");
}

/** OpenAI's own reasons about the plan and its permission: another token of the same sign-in changes none of them. */
const OF_THE_PLAN = /^(?:subscription_sharing|chatpass)_/;

/** Whether what was refused is the token alone, so that a new one may do. */
export const tokenRefused = (status: number, body: unknown): boolean =>
  status === 401 && !OF_THE_PLAN.test(errorIn(body).code);

/** Why it gave none, as the codes the run says in words: never OpenAI's own text, which may carry what was sent. */
export function chatGptCode(status: number | null, body: unknown): string {
  const { code, param } = errorIn(body);
  const is = (...names: string[]) => names.some((n) => code.replace("_v2_", "_") === n);
  if (is("subscription_sharing_usage_limit_exceeded", "usage_limit_reached", "insufficient_quota"))
    return "plan-gpt-limit";
  if (is("context_length_exceeded") || status === 413) return "too-long";
  if (is("subscription_sharing_unsupported_capability"))
    return param.startsWith("tool") ? "no-tools" : "plan-gpt-failed";
  if (is("subscription_sharing_usage_unavailable", "subscription_sharing_user_unavailable"))
    return "plan-gpt-provider";
  // A 401 gets here with a token just made: it is not the sign-in that is over, and signing in again would not do.
  if (OF_THE_PLAN.test(code) || status === 401 || status === 403) return "plan-gpt-refused";
  if (is("model_not_found") || status === 404) return "no-model";
  if (status === 429 || is("rate_limit_exceeded")) return "rate-limit";
  if ((status !== null && status >= 500) || is("server_error", "server_is_overloaded", "slow_down"))
    return "plan-gpt-provider";
  return "plan-gpt-failed";
}

/** An item the model wrote, to go back to it: as it came, but for the name OpenAI gave it, as it keeps nothing by it. */
function kept(item: Record<string, unknown>): object | null {
  // What it thought is of use only sealed; without that, OpenAI would look for it in what it did not keep.
  if (item.type === "reasoning" && typeof item.encrypted_content !== "string") return null;
  const { id: _id, status: _status, ...rest } = item;
  return rest;
}

/** A message of the loop as this API takes it; the model's own as it came when `by` wrote it (`bare`: but what it thought). */
function wireOf(m: ChatMessage, by: string, bare: boolean): object[] {
  if (m.role === "user") return [{ role: "user", content: m.text }];
  if (m.role === "results")
    return m.results.map((r) => ({
      type: "function_call_output",
      call_id: r.id,
      output: JSON.stringify(r.json),
    }));
  if (m.raw?.by === by)
    return (m.raw.content as { type?: unknown }[]).filter((i) => !bare || i.type !== "reasoning");
  return [
    ...(m.text ? [{ role: "assistant", content: m.text }] : []),
    ...m.calls.map((c) => ({
      type: "function_call",
      call_id: c.id,
      name: c.name,
      arguments: JSON.stringify(c.args ?? {}),
    })),
  ];
}

function callOf(item: Record<string, unknown>): ChatCall {
  const { call_id: id, name } = item;
  // Without a name to answer it by, what the tool gives could not go back.
  if (typeof id !== "string" || !id || typeof name !== "string")
    throw new ProviderError("bad-body");
  try {
    return { id, name, args: JSON.parse(String(item.arguments || "{}")) };
  } catch {
    return { id, name, args: null };
  }
}

interface Heard {
  text: string;
  items: Record<string, unknown>[];
  usage: Usage | null;
  model: string | null;
  /** How it ended: whole, or the code of why not; null: it stopped half way. */
  end: "done" | ProviderError | null;
}

const wordsOf = (item: Record<string, unknown>) =>
  (Array.isArray(item.content) ? item.content : [])
    .map((c) => (isObj(c) && c.type === "output_text" && typeof c.text === "string" ? c.text : ""))
    .join("");

/**
 * A streamed answer read up to its end (server-sent events), with its words told to `onText` as they come. Its end is what
 * OpenAI says it is, not the connection's, which may stay open.
 */
async function heardIn(res: Response, onText?: (soFar: string) => void): Promise<Heard> {
  const out: Heard = { text: "", items: [], usage: null, model: null, end: null };
  /** Two messages in one answer (a word before it looks, and then what it says) are told apart. */
  let apart = false;
  /** The words of the message being written, as they came. */
  let words = "";
  const say = (more: string) => {
    if (!more) return;
    out.text += (apart && out.text ? "\n\n" : "") + more;
    apart = false;
    words += more;
    onText?.(out.text);
  };
  const keep = (item: Record<string, unknown>) => {
    out.items.push(item);
    if (item.type !== "message") return;
    if (!words) say(wordsOf(item));
    words = "";
    apart = true;
  };
  const event = (said: string) => {
    let d: unknown;
    try {
      d = JSON.parse(said);
    } catch {
      return;
    }
    if (!isObj(d)) return;
    const response = isObj(d.response) ? d.response : {};
    if (isObj(response.usage))
      out.usage = {
        input: Number(response.usage.input_tokens) || 0,
        output: Number(response.usage.output_tokens) || 0,
        cost: 0,
      };
    if (typeof response.model === "string") out.model = response.model;
    switch (d.type) {
      case "response.output_text.delta":
        if (typeof d.delta === "string") say(d.delta);
        return;
      case "response.output_item.done":
        if (isObj(d.item)) keep(d.item);
        return;
      case "response.completed":
        // What did not come piece by piece is in the whole.
        if (!out.items.length && Array.isArray(response.output))
          for (const i of response.output) if (isObj(i)) keep(i);
        out.end = "done";
        return;
      case "response.incomplete": {
        const why = isObj(response.incomplete_details) ? response.incomplete_details.reason : "";
        out.end = new ProviderError(why === "content_filter" ? "refusal" : "max-tokens");
        return;
      }
      case "response.failed":
      case "error":
        out.end = new ProviderError(chatGptCode(null, d));
    }
  };
  const decoder = new TextDecoder();
  /** The line under way, in the pieces it came in: a long one is not read again with each. */
  let pieces: string[] = [];
  let data: string[] = [];
  const line = (raw: string) => {
    const l = raw.replace(/\r$/, "");
    if (l.startsWith("data:")) data.push(l.slice(5));
    else if (!l && data.length) {
      const said = data.join("\n");
      data = [];
      event(said);
    }
  };
  for await (const chunk of res.body ?? []) {
    const lines = decoder.decode(chunk, { stream: true }).split("\n");
    for (const l of lines.slice(0, -1)) {
      line(pieces.join("") + l);
      pieces = [];
      if (out.end) return out;
    }
    pieces.push(lines.at(-1) ?? "");
  }
  line(pieces.join(""));
  line("");
  return out;
}

const refused = (item: Record<string, unknown>) =>
  Array.isArray(item.content) && item.content.some((c) => isObj(c) && c.type === "refusal");

export class ChatGptProvider implements ModelProvider {
  id = CHATGPT;
  model: string;
  privacy = "external-api" as const;
  chats = true;
  private o: ChatGptOptions;
  private bare: Set<string>;

  constructor(o: ChatGptOptions) {
    this.o = o;
    this.model = o.model;
    this.bare = o.bare ?? new Set();
  }

  /** His token, or «aborted» as soon as he presses «Parar»: changing it goes on by itself, so that it is not lost. */
  private token(call: CallOptions, refused?: string): Promise<string> {
    const { signal } = call;
    const asked = this.o.token(refused);
    if (!signal) return asked;
    return new Promise((resolve, reject) => {
      const stop = () => reject(new ProviderError("aborted"));
      if (signal.aborted) stop();
      signal.addEventListener("abort", stop, { once: true });
      asked.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
    });
  }

  private async post(
    body: object,
    token: string,
    call: CallOptions,
  ): Promise<{ status: number; error: unknown } | Heard> {
    const late = AbortSignal.timeout(this.o.timeoutMs ?? 300_000);
    let sent = false;
    try {
      const res = await boundedFetch(this.o.fetch)(RESPONSES, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "text/event-stream",
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
        // His words and his token go to that address and to no other it may point to.
        redirect: "error",
        signal: call.signal ? AbortSignal.any([late, call.signal]) : late,
      });
      sent = res.ok;
      if (res.ok) return await heardIn(res, call.onText);
      return { status: res.status, error: await res.json().catch(() => null) };
    } catch (e) {
      const why = call.signal?.aborted
        ? "aborted"
        : isTooLong(e)
          ? "bad-body"
          : (e as { name?: string }).name === "TimeoutError"
            ? "timeout"
            : "plan-gpt-network";
      const error = new ProviderError(why);
      // What had begun to answer spent the plan, though nothing says how much: counted by what was sent.
      throw sent || why === "timeout" || why === "aborted"
        ? charged(error, { input: Math.ceil(JSON.stringify(body).length / 4), output: 0, cost: 0 })
        : error;
    }
  }

  async complete(req: ModelRequest, call: CallOptions = {}): Promise<ModelResponse> {
    if (req.role !== "planner" || req.images?.length) throw new ProviderError("plan-gpt-chat-only");
    const by = `${CHATGPT}/${this.model}`;
    let bare = this.bare.has(this.model);
    const ask = () => ({
      model: this.model,
      instructions: req.system,
      input: req.chat
        ? (req.input as ChatMessage[]).flatMap((m) => wireOf(m, by, bare))
        : [{ role: "user", content: JSON.stringify(req.input) }],
      store: false,
      stream: true,
      ...(bare
        ? {}
        : {
            include: ["reasoning.encrypted_content"],
            ...(req.effort ? { reasoning: { effort: req.effort } } : {}),
          }),
      ...(req.chat
        ? {
            tools: req.chat.tools.map((t) => ({ type: "function", ...t, strict: false })),
            ...(req.chat.end ? { tool_choice: "none" } : {}),
          }
        : {}),
    });
    if (call.signal?.aborted) throw new ProviderError("aborted");
    let token = await this.token(call);
    let renewed = false;
    for (;;) {
      if (call.signal?.aborted) throw new ProviderError("aborted");
      const r = await this.post(ask(), token, call);
      if ("status" in r) {
        // Refused before it read anything, so nothing is spent: once with a new token, once without what it may not take.
        if (tokenRefused(r.status, r.error) && !renewed) {
          renewed = true;
          const next = await this.token(call, token);
          if (next !== token) {
            token = next;
            continue;
          }
        }
        const code = chatGptCode(r.status, r.error);
        // It does not always say which field it did not take: only these two are asked for the better and not needed.
        if ([400, 422].includes(r.status) && code === "plan-gpt-failed" && !bare) {
          bare = true;
          continue;
        }
        throw new ProviderError(code);
      }
      if (bare) this.bare.add(this.model);
      return this.answer(req, by, r);
    }
  }

  private answer(req: ModelRequest, by: string, r: Heard): ModelResponse {
    const usage: Usage = r.usage ?? {
      input: Math.ceil((req.system.length + JSON.stringify(req.input).length) / 4),
      output: Math.ceil(r.text.length / 4),
      cost: 0,
    };
    if (r.end !== "done") throw charged(r.end ?? new ProviderError("bad-body"), usage);
    if (r.items.some(refused)) throw charged(new ProviderError("refusal"), usage);
    // Its name goes to the month's spending and «Lo que hizo»: one of another shape is not kept.
    const model = r.model && /^[\w.:/-]{1,80}$/.test(r.model) ? r.model : this.model;
    if (!req.chat)
      try {
        return { json: jsonIn(r.text), usage, model };
      } catch (e) {
        throw e instanceof ProviderError ? charged(e, usage) : e;
      }
    let calls: ChatCall[];
    try {
      calls = r.items.filter((i) => i.type === "function_call").map(callOf);
    } catch (e) {
      throw charged(e as ProviderError, usage);
    }
    const content = r.items.map(kept).filter((i) => i !== null);
    return { json: { text: r.text, calls, raw: { by, content } }, usage, model };
  }
}
