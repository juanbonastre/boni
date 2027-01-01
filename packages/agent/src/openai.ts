import { boundedFetch, isTooLong } from "./answerBody.ts";
import { apiSchema, charged, jsonIn, ProviderError, refusedCode } from "./anthropic.ts";
import { garbled } from "./argNames.ts";
import type {
  CallOptions,
  ChatCall,
  ChatMessage,
  ModelProvider,
  ModelRequest,
  ModelResponse,
} from "./providers.ts";

/**
 * A provider over the OpenAI-compatible chat API (docs/nucleo.md, 7.10): OpenRouter, OpenAI, and the
 * local or self-hosted servers that speak it (llama.cpp, Ollama, vLLM). No SDK. In a turn as a loop (`chat`) the model
 * may ask for tools, which only the code runs, and its words come as it writes them; otherwise the planner answers with the plan as JSON text (`validatePlan` decides), a
 * reader fills its schema through `response_format` when the model supports it, and the code checks
 * every answer again anyway (`checkReaderOutput`).
 *
 * The planner is asked for a JSON object (`response_format: json_object`, task 132: a model that is not Claude
 * answered «Ponme al día» in prose), never its schema: the plan language is beyond what strict structured outputs
 * take (anthropic.ts). On OpenRouter it is a preference, not a requirement (no `require_parameters`): a route that
 * takes no format is still taken, and the JSON is read from the text as before. A server configured with
 * `readerFormat: "none"` is asked for none, and one that refuses the format (a 400 that names it) is asked again
 * without it, once, and from then on (a refused request is not charged).
 *
 * The address and key are the owner's configuration, not something a request asks for, so this does not go
 * through @boni/net (a local model lives on a private address).
 */
export interface OpenAIOptions {
  apiKey?: string;
  model: string;
  /** e.g. https://openrouter.ai/api/v1, https://api.openai.com/v1, http://127.0.0.1:8080/v1 */
  baseURL: string;
  /**
   * How a reader's schema is asked for: `json_schema` (structured outputs), `json_object` (any JSON,
   * the schema goes in the prompt) or `none` (plain text, the JSON is taken from it).
   */
  readerFormat?: "json_schema" | "json_object" | "none";
  /** Where the data goes: a remote API, or a model on the owner's own machines. */
  privacy?: ModelProvider["privacy"];
  /**
   * OpenRouter only: route only to providers that keep nothing (`provider.zdr`) and collect nothing
   * (`provider.data_collection: "deny"`) (decided 2026-10-24: option 1). OpenRouter refuses rather than fall back.
   */
  zdr?: boolean;
  /**
   * OpenRouter only: `off` asks the model not to reason before answering (`reasoning.enabled: false`). A reader
   * reads and fills a schema: a model that reasons by default spent the whole answer on it (task 29: DeepSeek V4.1
   * Flash stopped at 4,000 tokens on four short mails). A model none of whose providers take it is asked without.
   */
  reasoning?: "off";
  timeoutMs?: number;
  /** Tests only: a stand-in for the API. */
  fetch?: typeof fetch;
}

const KEEP = { cache_control: { type: "ephemeral" } } as const;
const OPENROUTER = /(^|\.)openrouter\.ai$/;

/** The error's `type` in an OpenAI-shaped body (`{"error":{"type":…}}`), or null; OpenRouter sends none. */
function errorType(text: string): string | null {
  try {
    const t = (JSON.parse(text) as { error?: { type?: unknown } } | null)?.error?.type;
    return typeof t === "string" ? t : null;
  } catch {
    return null;
  }
}

interface WireUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  cost?: number;
}
const usageOf = (u: WireUsage | undefined) => ({
  input: u?.prompt_tokens ?? 0,
  output: u?.completion_tokens ?? 0,
  // OpenRouter says what it charged (credits = dollars).
  ...(typeof u?.cost === "number" && Number.isFinite(u.cost) ? { cost: u.cost } : {}),
});

type Used = ReturnType<typeof usageOf>;
/** What an answer cost with the one thrown away before it. */
const added = (a: Used, b: Used | undefined): Used =>
  b
    ? {
        input: a.input + b.input,
        output: a.output + b.output,
        ...(a.cost !== undefined || b.cost !== undefined
          ? { cost: (a.cost ?? 0) + (b.cost ?? 0) }
          : {}),
      }
    : a;
/** How many of those who garble are left out at once. */
const GARBLERS = 5;

/** A tool the model asked for, its arguments as the text they came in. */
interface AskedTool {
  id: string;
  name: string;
  json: string;
}
const callWire = (c: AskedTool) => ({
  id: c.id,
  type: "function",
  function: { name: c.name, arguments: c.json || "{}" },
});
function argsRead(c: AskedTool): ChatCall {
  try {
    return { id: c.id, name: c.name, args: JSON.parse(c.json || "{}") };
  } catch {
    return { id: c.id, name: c.name, args: null };
  }
}
/** A message of the loop as this API takes it; the model's own as it came, reasoning included, when `by` wrote it. */
function wireOf(m: ChatMessage, by: string): object[] {
  if (m.role === "user") return [{ role: "user", content: m.text }];
  if (m.role === "results")
    return m.results.map((r) => ({
      role: "tool",
      tool_call_id: r.id,
      content: JSON.stringify(r.json),
    }));
  if (m.raw?.by === by) return [m.raw.content as object];
  const calls = m.calls.map((c) => callWire({ ...c, json: JSON.stringify(c.args ?? {}) }));
  return [
    { role: "assistant", content: m.text || null, ...(calls.length ? { tool_calls: calls } : {}) },
  ];
}

/** A streamed answer read whole (server-sent events), with its words told to `onText` as they come. */
async function heardIn(res: Response, onText?: (soFar: string) => void) {
  const out = {
    text: "",
    calls: [] as AskedTool[],
    reasoning: [] as unknown[],
    usage: undefined as WireUsage | undefined,
    finish: null as string | null,
    error: null as string | null,
    model: undefined as string | undefined,
    provider: undefined as string | undefined,
  };
  const at = new Map<number, AskedTool>();
  const line = (l: string) => {
    if (!l.startsWith("data:")) return;
    const said = l.slice(5).trim();
    if (!said || said === "[DONE]") return;
    // biome-ignore lint/suspicious/noExplicitAny: read field by field, each checked as it is taken.
    let d: any;
    try {
      d = JSON.parse(said);
    } catch {
      return;
    }
    if (d.usage) out.usage = d.usage;
    if (typeof d.model === "string") out.model = d.model;
    if (typeof d.provider === "string") out.provider = d.provider;
    if (d.error) out.error = String(d.error.message ?? "failed");
    const choice = d.choices?.[0];
    if (typeof choice?.finish_reason === "string") out.finish = choice.finish_reason;
    const delta = choice?.delta ?? {};
    if (Array.isArray(delta.reasoning_details)) out.reasoning.push(...delta.reasoning_details);
    for (const c of Array.isArray(delta.tool_calls) ? delta.tool_calls : []) {
      const i = typeof c.index === "number" ? c.index : at.size;
      const one = at.get(i) ?? { id: "", name: "", json: "" };
      at.set(i, one);
      if (typeof c.id === "string" && c.id) one.id = c.id;
      if (typeof c.function?.name === "string") one.name += c.function.name;
      if (typeof c.function?.arguments === "string") one.json += c.function.arguments;
    }
    if (typeof delta.content === "string" && delta.content) {
      out.text += delta.content;
      onText?.(out.text);
    }
  };
  const decoder = new TextDecoder();
  let rest = "";
  for await (const chunk of res.body ?? []) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
    rest = lines.pop() ?? "";
    for (const l of lines) line(l.trim());
  }
  line(rest.trim());
  out.calls = [...at.entries()]
    .sort(([a], [b]) => a - b)
    .map(([i, c]) => ({ ...c, id: c.id || `call_${i}` }));
  return out;
}

export class OpenAIProvider implements ModelProvider {
  id: string;
  privacy: ModelProvider["privacy"];
  chats = true;
  private o: OpenAIOptions;
  /** Learned: no provider of this model takes `reasoning`, so it is not asked for again. */
  private noReasoning = false;
  /** Learned: this server refused the planner's `json_object`, so the planner is asked with no format. */
  private noPlannerFormat = false;
  /**
   * Learned: who serves this model by OpenRouter and garbles what it asks for, the last few. OpenRouter shares one
   * model's calls among dozens, the cheapest first, and one of them may not read its way of calling tools: with Kimi K3.1
   * Pro, one failed 9 of 9 and the others none of 18 (2027-01-01, D-192).
   */
  private garblers: string[] = [];

  constructor(o: OpenAIOptions) {
    const url = new URL(o.baseURL);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (!o.apiKey && !local) throw new ProviderError("no-api-key");
    this.o = o;
    this.id = OPENROUTER.test(url.hostname) ? "openrouter" : local ? "local" : "openai";
    this.privacy = o.privacy ?? (local ? "local" : "external-api");
  }

  /** Sends `body` and reads the answer with `read`; what goes wrong on the way, as the closed codes. */
  private async post<T>(
    body: object,
    call: CallOptions,
    read: (res: Response) => Promise<T>,
  ): Promise<{ res: Response; value: T }> {
    const late = AbortSignal.timeout(this.o.timeoutMs ?? 300_000);
    try {
      const res = await boundedFetch(this.o.fetch)(
        `${this.o.baseURL.replace(/(?<!\/)\/+$/, "")}/chat/completions`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(this.o.apiKey ? { authorization: `Bearer ${this.o.apiKey}` } : {}),
          },
          body: JSON.stringify(body),
          signal: call.signal ? AbortSignal.any([late, call.signal]) : late,
        },
      );
      return { res, value: await read(res) };
    } catch (e) {
      if (call.signal?.aborted) throw new ProviderError("aborted");
      if (isTooLong(e)) throw new ProviderError("bad-body");
      const name = (e as { name?: string }).name;
      throw new ProviderError(name === "TimeoutError" ? "timeout" : "network");
    }
  }

  /** One answer of a turn as a loop (loop.ts), its words told as they come. */
  private async chat(
    req: ModelRequest,
    chat: NonNullable<ModelRequest["chat"]>,
    call: CallOptions,
    /** When it is asked again for an answer that came garbled: what that one cost. */
    before?: { usage?: Used },
  ): Promise<ModelResponse> {
    const { tools, end } = chat;
    const router = this.id === "openrouter";
    const by = `${this.id}/${this.o.model}`;
    // Claude's models keep what they have read only when asked; the others do it by themselves.
    const claude = router && this.o.model.startsWith("anthropic/");
    const body: Record<string, unknown> = {
      model: this.o.model,
      max_tokens: req.maxTokens,
      stream: true,
      stream_options: { include_usage: true },
      messages: [
        {
          role: "system",
          // Kept apart from the conversation, so the next turn, which tells it otherwise, reads it again for little.
          content: claude ? [{ type: "text", text: req.system, ...KEEP }] : req.system,
        },
        ...(req.input as ChatMessage[]).flatMap((m) => wireOf(m, by)),
      ],
      tools: tools.map((t) => ({ type: "function", function: t })),
      ...(end ? { tool_choice: "none" } : {}),
      ...(router && req.effort && !this.noReasoning ? { reasoning: { effort: req.effort } } : {}),
      ...(claude ? KEEP : {}),
      ...(router && (this.o.zdr || this.garblers.length)
        ? {
            provider: {
              ...(this.o.zdr ? { zdr: true, data_collection: "deny" } : {}),
              ...(this.garblers.length ? { ignore: this.garblers } : {}),
            },
          }
        : {}),
    };
    const { res, value } = await this.post(
      body,
      call,
      async (r): Promise<string | Awaited<ReturnType<typeof heardIn>>> =>
        r.ok ? heardIn(r, call.onText) : r.text(),
    );
    if (typeof value === "string") {
      if (
        "reasoning" in body &&
        [400, 422].includes(res.status) &&
        /reasoning|effort/i.test(value)
      ) {
        this.noReasoning = true;
        return this.chat(req, chat, call, before);
      }
      // Nobody else serves it: better one that garbles than none.
      if (this.garblers.length && [404, 503].includes(res.status)) {
        this.garblers = [];
        return this.chat(req, chat, call, before ?? {});
      }
      // Not every model asks for tools: whoever called goes the other way.
      if ([400, 404, 422].includes(res.status) && /\btools?\b|tool_choice/i.test(value))
        throw new ProviderError("no-tools", value.slice(0, 500));
      throw new ProviderError(
        refusedCode(res.status, errorType(value), value),
        value.slice(0, 500),
      );
    }
    const { usage, error, finish, text, calls, reasoning } = value;
    const used = added(usageOf(usage), before?.usage);
    const paid = (e: ProviderError) => (usage || before?.usage ? charged(e, used) : e);
    if (error) throw paid(new ProviderError("failed", error.slice(0, 500)));
    if (finish === "length") throw paid(new ProviderError("max-tokens"));
    if (finish === "content_filter") throw paid(new ProviderError("refusal"));
    if (finish === null) throw paid(new ProviderError("bad-body"));
    const content = {
      role: "assistant",
      content: text || null,
      ...(calls.length ? { tool_calls: calls.map(callWire) } : {}),
      ...(reasoning.length ? { reasoning_details: reasoning } : {}),
    };
    const asked = calls.map(argsRead);
    const answer: ModelResponse = {
      json: { text, calls: asked, raw: { by, content } },
      usage: used,
      model: value.model ?? this.o.model,
    };
    // Garbled by whoever served it: asked once more, of anybody else, and nothing of it stays in the conversation, where
    // the model would copy it. An answer that has to end the turn needs no call: its words do.
    const takes = (name: string) => {
      const t = tools.find((x) => x.name === name)?.parameters as
        | { properties?: object }
        | undefined;
      return Object.keys(t?.properties ?? {});
    };
    const server = router ? value.provider : undefined;
    if (
      !server ||
      this.garblers.includes(server) ||
      !asked.some((c) => garbled(c.args, takes(c.name)))
    )
      return answer;
    this.garblers = [...this.garblers, server].slice(-GARBLERS);
    if (before || (end && text)) return answer;
    try {
      return await this.chat(req, chat, call, { usage: used });
    } catch (e) {
      // None other answers: this one may still be understood (`argNamed`), and it is paid for.
      const spent = (e instanceof ProviderError && e.usage) || used;
      if (call.signal?.aborted) throw e instanceof ProviderError ? charged(e, spent) : e;
      return { ...answer, usage: spent };
    }
  }

  async complete(req: ModelRequest, call: CallOptions = {}): Promise<ModelResponse> {
    if (req.chat) return this.chat(req, req.chat, call);
    // The planner (`structured: false`): a JSON object, as a preference. A reader: its schema, as configured.
    const planner = req.structured === false;
    const format = planner
      ? this.o.readerFormat === "none" || this.noPlannerFormat
        ? "none"
        : "json_object"
      : (this.o.readerFormat ?? "json_schema");
    const system =
      format === "json_object" && !planner
        ? `${req.system}\n\nAnswer with one JSON object that follows this JSON Schema:\n${JSON.stringify(req.schema)}`
        : req.system;
    const body: Record<string, unknown> = {
      model: this.o.model,
      max_tokens: req.maxTokens,
      messages: [
        { role: "system", content: system },
        // A reader shown images (A-24): each as a data URL before its input, as OpenAI-compatible APIs take them.
        {
          role: "user",
          content: req.images?.length
            ? [
                ...req.images.map((i) => ({
                  type: "image_url",
                  image_url: { url: `data:${i.mime};base64,${i.data}` },
                })),
                { type: "text", text: JSON.stringify(req.input) },
              ]
            : JSON.stringify(req.input),
        },
      ],
      ...(format === "json_schema"
        ? {
            response_format: {
              type: "json_schema",
              json_schema: { name: req.role, strict: true, schema: apiSchema(req.schema) },
            },
          }
        : format === "json_object"
          ? { response_format: { type: "json_object" } }
          : {}),
      ...(this.id === "openrouter" && this.o.reasoning === "off" && !this.noReasoning
        ? { reasoning: { enabled: false } }
        : this.id === "openrouter" && req.effort && !this.noReasoning
          ? { reasoning: { effort: req.effort } }
          : {}),
      // OpenRouter: only to a provider that honours a reader's format, and (zdr) keeps nothing.
      ...(this.id === "openrouter" && ((format !== "none" && !planner) || this.o.zdr)
        ? {
            provider: {
              ...(format !== "none" && !planner ? { require_parameters: true } : {}),
              ...(this.o.zdr ? { zdr: true, data_collection: "deny" } : {}),
            },
          }
        : {}),
    };
    const { res, value: text } = await this.post(body, call, (r) => r.text());
    // OpenRouter routes only to providers that take every parameter asked for: none takes `reasoning`, ask without.
    if (
      "reasoning" in body &&
      ((res.status === 404 && /support all parameters|no endpoints/i.test(text)) ||
        // A model that always reasons refuses to be asked not to (Sonnet and Opus 5.6 among them, 2026-12-30), and one may
        // refuse how much (D-172): before the format below, whose refusals are worded alike.
        ((res.status === 400 || res.status === 422) && /reasoning|effort/i.test(text)))
    ) {
      this.noReasoning = true;
      return this.complete(req, call);
    }
    // A server that does not take the planner's format (task 132): asked again without it, and never again with it.
    if (
      planner &&
      format === "json_object" &&
      (res.status === 400 || res.status === 422) &&
      /response_format|json_object|not supported|unsupported/i.test(text)
    ) {
      this.noPlannerFormat = true;
      return this.complete(req, call);
    }
    // A refusal as the same closed codes as Anthropic's (task 189): OpenRouter's errors page (2026-12-03) gives 401 for
    // a key missing, invalid, disabled or revoked, and 402 for credit used up (the account's or the key's own limit).
    // Only the code goes on: the body is text from outside, kept in `detail` for no one but the evaluation.
    if (!res.ok)
      throw new ProviderError(refusedCode(res.status, errorType(text), text), text.slice(0, 500));
    let data: {
      choices?: {
        message?: { content?: string | null; refusal?: string | null };
        finish_reason?: string;
      }[];
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        cost?: number;
        completion_tokens_details?: { reasoning_tokens?: number };
      };
      model?: string;
      error?: { message?: string };
    };
    try {
      data = JSON.parse(text);
    } catch {
      // The provider's body, not the model's answer (task 132): the evaluation says it under «Proveedor».
      throw new ProviderError("bad-body", text.slice(0, 500));
    }
    const usage = usageOf(data.usage);
    // What came back is charged, whatever is wrong with it (D-109); without its count, nothing says it was.
    const paid = (e: ProviderError) => (data.usage ? charged(e, usage) : e);
    // OpenRouter can answer 200 with an error from the provider it routed to.
    if (data.error)
      throw paid(new ProviderError("failed", String(data.error.message ?? "").slice(0, 500)));
    const choice = data.choices?.[0];
    if (choice?.finish_reason === "length") {
      // How many tokens it wrote, and how many of them went to reasoning: numbers, never what it said.
      const e = new ProviderError("max-tokens");
      e.tokens = {
        output: data.usage?.completion_tokens ?? 0,
        reasoning: data.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
      };
      throw paid(e);
    }
    if (choice?.message?.refusal) throw paid(new ProviderError("refusal"));
    const content = choice?.message?.content ?? "";
    let json: unknown;
    try {
      // A reader's as before; the planner's JSON object read whole first, like a reader's schema.
      if (format !== "json_schema" && !planner) json = jsonIn(content);
      else
        try {
          json = JSON.parse(content);
        } catch {
          json = jsonIn(content);
        }
    } catch (e) {
      // Charged all the same: the journal counts it (task 132).
      throw e instanceof ProviderError ? charged(e, usage) : e;
    }
    return { json, usage, model: data.model ?? this.o.model };
  }
}
