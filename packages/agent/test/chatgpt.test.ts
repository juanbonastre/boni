/**
 * A turn answered with the owner's ChatGPT plan, on the wire (D-185): what OpenAI is asked and how its streamed answer is
 * read, against a stand-in for its API that refuses what the real one says it refuses (no network, no account).
 */
import { describe, expect, it } from "vitest";
import { type ChatGptOptions, ChatGptProvider } from "../src/chatgpt.ts";
import type { ChatAnswer, ChatMessage, ModelRequest } from "../src/providers.ts";

/** What the plan's route takes no request with (OpenAI's «Preview limitations», 2027-01-01). */
const REFUSED = [
  ...["background", "conversation", "max_output_tokens", "max_tool_calls", "metadata"],
  ...["moderation", "multi_agent", "prompt", "prompt_cache_retention", "safety_identifier"],
  ...["temperature", "top_logprobs", "top_p", "truncation", "user"],
];
const sse = (...events: object[]) => {
  const all = events
    .map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`)
    .join("");
  const bytes = new TextEncoder().encode(all);
  // Cut anywhere, a letter of two bytes included, as a network does; and with no content type, as it may come.
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 37) c.enqueue(bytes.slice(i, i + 37));
        c.close();
      },
    }),
    { status: 200 },
  );
};
const delta = (d: string) => ({ type: "response.output_text.delta", delta: d });
const item = (i: object) => ({ type: "response.output_item.done", item: i });
const message = (text: string) =>
  item({
    id: "msg_1",
    type: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text, annotations: [] }],
  });
const done = {
  type: "response.completed",
  response: { model: "gpt-inventado-1", usage: { input_tokens: 90, output_tokens: 8 }, output: [] },
};
const no = (status: number, error: object) => new Response(JSON.stringify({ error }), { status });

type Answers = ((signal: AbortSignal) => Response | Promise<Response>)[];
const open = (...answers: Answers) => openWith({}, ...answers);
function openWith(more: Partial<ChatGptOptions>, ...answers: Answers) {
  const sent: { url: string; auth: string; redirect: unknown; body: Record<string, unknown> }[] =
    [];
  const asked: (string | undefined)[] = [];
  const f = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const auth = new Headers(init.headers).get("authorization") ?? "";
    sent.push({ url, auth, redirect: init.redirect, body });
    const extra = REFUSED.find((k) => k in body);
    if (extra || body.store !== false || body.stream !== true)
      return no(400, { code: "subscription_sharing_unsupported_capability", param: extra });
    return (answers[sent.length - 1] ?? answers.at(-1) ?? (() => sse(done)))(
      init.signal as AbortSignal,
    );
  }) as unknown as typeof fetch;
  const p = new ChatGptProvider({
    model: "gpt-inventado",
    token: async (refused) => {
      asked.push(refused);
      return `token-${asked.length}`;
    },
    fetch: f,
    ...more,
  });
  return { p, sent, asked };
}
const request = (input: ChatMessage[], more: object = {}): ModelRequest => ({
  role: "planner",
  system: "Eres Boni.",
  input,
  schema: {},
  structured: false,
  effort: "low",
  maxTokens: 1000,
  chat: {
    tools: [{ name: "mirar", description: "mira", parameters: { type: "object", properties: {} } }],
    ...more,
  },
});
const hello: ChatMessage[] = [{ role: "user", text: "¿qué tengo?" }];
const call = (args: string) =>
  item({
    id: "fc_1",
    type: "function_call",
    status: "completed",
    call_id: "t1",
    name: "mirar",
    arguments: args,
  });
const thought = (sealed?: string) =>
  item({ id: "rs_1", type: "reasoning", summary: [], encrypted_content: sealed });
const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e) => [e.code, e.usage?.cost ?? null],
  );

describe("D-185 · a chat with his ChatGPT plan, on the wire", () => {
  it("asks with what that route takes, reads the words and the tools, and gives its answer back as it came but for the names OpenAI does not keep", async () => {
    const s = open(() =>
      sse(thought("sellado"), delta("Vo"), delta("y"), message("Voy"), call('{"a":"ñ"}'), done),
    );
    const heard: string[] = [];
    const r = await s.p.complete(request(hello), { onText: (x) => heard.push(x) });
    const a = r.json as ChatAnswer;
    expect([a.text, a.calls, heard]).toEqual([
      "Voy",
      [{ id: "t1", name: "mirar", args: { a: "ñ" } }],
      ["Vo", "Voy"],
    ]);
    // The plan pays: no money, and not of an unknown price either.
    expect([r.usage, r.model]).toEqual([{ input: 90, output: 8, cost: 0 }, "gpt-inventado-1"]);
    expect(s.sent[0]).toEqual({
      url: "https://api.openai.com/v1/responses",
      auth: "Bearer token-1",
      redirect: "error",
      body: {
        model: "gpt-inventado",
        instructions: "Eres Boni.",
        input: [{ role: "user", content: "¿qué tengo?" }],
        store: false,
        stream: true,
        include: ["reasoning.encrypted_content"],
        reasoning: { effort: "low" },
        tools: [
          {
            type: "function",
            name: "mirar",
            description: "mira",
            parameters: { type: "object", properties: {} },
            strict: false,
          },
        ],
      },
    });
    const next: ChatMessage[] = [
      ...hello,
      { role: "assistant", ...a },
      { role: "results", results: [{ id: "t1", json: { path: "$c1" } }] },
    ];
    await s.p.complete(request(next, { end: true }));
    expect(s.sent[1]?.body).toMatchObject({ tool_choice: "none" });
    expect(s.sent[1]?.body.input).toEqual([
      { role: "user", content: "¿qué tengo?" },
      { type: "reasoning", summary: [], encrypted_content: "sellado" },
      {
        type: "message",
        role: "assistant",
        content: [{ type: "output_text", text: "Voy", annotations: [] }],
      },
      { type: "function_call", call_id: "t1", name: "mirar", arguments: '{"a":"ñ"}' },
      { type: "function_call_output", call_id: "t1", output: '{"path":"$c1"}' },
    ]);
    // What another model wrote goes in words, and nothing it thought.
    const other = { ...a, raw: { by: "chatgpt/otro", content: [{ secreto: 1 }] } };
    await s.p.complete(request([...hello, { role: "assistant", ...other }]));
    expect(s.sent[2]?.body.input).toEqual([
      { role: "user", content: "¿qué tengo?" },
      { role: "assistant", content: "Voy" },
      { type: "function_call", call_id: "t1", name: "mirar", arguments: '{"a":"ñ"}' },
    ]);
  });

  it("what it thought and did not come sealed is not given back; two messages are told apart; arguments that are no JSON are none", async () => {
    const s = open(() =>
      sse(thought(), delta("Miro."), message("Miro."), delta("Ya"), message("Ya"), call("{"), done),
    );
    const a = (await s.p.complete(request(hello))).json as ChatAnswer;
    expect([a.text, a.calls[0]?.args]).toEqual(["Miro.\n\nYa", null]);
    expect(JSON.stringify(a.raw)).not.toContain("reasoning");
  });

  it("with no tools it answers the plan as JSON, asked with its data and nothing else", async () => {
    const s = open(() => sse(delta('```json\n{"version":1}\n```'), done));
    const { chat: _chat, ...plain } = request([]);
    const r = await s.p.complete({ ...plain, input: { a: 1 } });
    expect(r.json).toEqual({ version: 1 });
    expect(s.sent[0]?.body).toMatchObject({ input: [{ role: "user", content: '{"a":1}' }] });
    expect(s.sent[0]?.body).not.toHaveProperty("tools");
    const bad = open(() => sse(delta("no puedo"), done));
    expect(await codeOf(bad.p.complete({ ...plain, input: {} }))).toEqual(["not-json", 0]);
  });

  it("a token refused is changed once; one refused again is not a sign-in that is over, and the same one is not sent twice", async () => {
    const out = () => no(401, { code: "invalid_token" });
    const s = open(out, () => sse(delta("Hola"), done));
    expect(((await s.p.complete(request(hello))).json as ChatAnswer).text).toBe("Hola");
    expect([s.asked, s.sent.map((x) => x.auth)]).toEqual([
      [undefined, "token-1"],
      ["Bearer token-1", "Bearer token-2"],
    ]);
    const over = open(out);
    expect(await codeOf(over.p.complete(request(hello)))).toEqual(["plan-gpt-refused", null]);
    expect(over.sent).toHaveLength(2);
    const same = openWith({ token: async () => "el mismo" }, out);
    expect(await codeOf(same.p.complete(request(hello)))).toEqual(["plan-gpt-refused", null]);
    expect(same.sent).toHaveLength(1);
    // What is refused is the plan, not the token.
    const plan = open(() => no(401, { code: "chatpass_user_not_eligible" }));
    expect(await codeOf(plan.p.complete(request(hello)))).toEqual(["plan-gpt-refused", null]);
    expect(plan.asked).toEqual([undefined]);
  });

  it("a model that does not take how much to reason is asked without it, once, and from then on in other turns too, with nothing it thought", async () => {
    const bare = new Set<string>();
    const refusal = () => no(422, { code: "invalid_request_error" });
    const s = openWith({ bare }, refusal, () => sse(delta("Hola"), done));
    const raw = {
      by: "chatgpt/gpt-inventado",
      content: [{ type: "reasoning", encrypted_content: "sellado" }],
    };
    const again: ChatMessage[] = [...hello, { role: "assistant", text: "", calls: [], raw }];
    await s.p.complete(request(again));
    const other = openWith({ bare }, () => sse(delta("Hola"), done));
    await other.p.complete(request(again));
    const asked = [...s.sent, ...other.sent].map((x) => [
      "include" in x.body || "reasoning" in x.body,
      JSON.stringify(x.body.input).includes("sellado"),
    ]);
    expect(asked).toEqual([
      [true, true],
      [false, false],
      [false, false],
    ]);
    // Refused without them too, that was not why: the next turn asks for them again.
    const no2 = openWith({ bare: new Set() }, refusal);
    expect(await codeOf(no2.p.complete(request(hello)))).toEqual(["plan-gpt-failed", null]);
    await no2.p.complete(request(hello)).catch(() => {});
    expect(no2.sent.map((x) => "include" in x.body)).toEqual([true, false, true, false]);
  });

  it("its answer ends when OpenAI says so, though the connection stays open", async () => {
    let closed = false;
    const all = [delta("Hola"), done].map((e) => `data: ${JSON.stringify(e)}\r\n\r\n`).join("");
    const s = openWith(
      { timeoutMs: 2000 },
      () =>
        new Response(
          new ReadableStream({
            start: (c) => c.enqueue(new TextEncoder().encode(all)),
            cancel: () => {
              closed = true;
            },
          }),
        ),
    );
    expect(((await s.p.complete(request(hello))).json as ChatAnswer).text).toBe("Hola");
    expect(closed).toBe(true);
  });

  it("words that come only whole, in the message or at its end, are read too; an event in several lines is one", async () => {
    const text = async (answer: () => Response) =>
      ((await open(answer).p.complete(request(hello))).json as ChatAnswer).text;
    expect(await text(() => sse(message("Entero"), done))).toBe("Entero");
    const whole = { ...done, response: { ...done.response, output: [message("Al final").item] } };
    expect(await text(() => sse(whole))).toBe("Al final");
    const lines = JSON.stringify(whole, null, 1).replace(/^/gm, "data: ");
    expect(await text(() => new Response(`: hola\n${lines}\n\n`))).toBe("Al final");
  });

  it("a tool asked for with no name to answer it by is no answer, and a model's name of another shape is not kept", async () => {
    const loose = { type: "function_call", name: "mirar", arguments: "{}" };
    expect(await codeOf(open(() => sse(item(loose), done)).p.complete(request(hello)))).toEqual([
      "bad-body",
      0,
    ]);
    const odd = { ...done, response: { ...done.response, model: "<b>otro</b>" } };
    expect((await open(() => sse(odd)).p.complete(request(hello))).model).toBe("gpt-inventado");
  });

  it("one that never ends, or ends too late or too long, is none", async () => {
    // Cut by the signal it was asked with, as a real one is.
    const quiet = (signal: AbortSignal) =>
      new Response(
        new ReadableStream({
          start: (c) => signal.addEventListener("abort", () => c.error(signal.reason)),
        }),
      );
    const late = openWith({ timeoutMs: 30 }, quiet);
    expect(await codeOf(late.p.complete(request(hello)))).toEqual(["timeout", 0]);
    const long = open(() => new Response("x".repeat(40 << 20)));
    expect(await codeOf(long.p.complete(request(hello)))).toEqual(["bad-body", 0]);
  });

  it.each([
    [429, { code: "subscription_sharing_usage_limit_exceeded" }, "plan-gpt-limit"],
    [429, { code: "rate_limit_exceeded" }, "rate-limit"],
    [403, { code: "subscription_sharing_user_not_eligible" }, "plan-gpt-refused"],
    [403, { code: "subscription_sharing_v2_client_not_enabled" }, "plan-gpt-refused"],
    [503, { code: "subscription_sharing_usage_unavailable" }, "plan-gpt-provider"],
    [500, {}, "plan-gpt-provider"],
    [400, { code: "context_length_exceeded" }, "too-long"],
    [400, { code: "subscription_sharing_unsupported_capability", param: "tools[0]" }, "no-tools"],
    [400, { code: "invalid_request_error", message: "el texto enviado" }, "plan-gpt-failed"],
    [404, { code: "model_not_found" }, "no-model"],
  ])(
    "refused with %s %j it says «%s», with nothing of OpenAI's text and nothing spent",
    async (status, error, code) => {
      const s = open(() => no(status, error));
      const e = await s.p.complete(request(hello)).catch((x) => x);
      expect([e.code, e.usage ?? null, e.detail]).toEqual([code, null, ""]);
      // Only what may be for what it was asked with is asked again, with less.
      expect(s.sent).toHaveLength(code === "plan-gpt-failed" ? 2 : 1);
    },
  );

  it("half an answer, one cut off, refused or failed on the way is none, and what it spent is kept", async () => {
    const code = async (...events: object[]) =>
      codeOf(open(() => sse(...events)).p.complete(request(hello)));
    const ended = (type: string, response: object) => ({ type, response });
    expect(await code(delta("a"))).toEqual(["bad-body", 0]);
    expect(
      await code(ended("response.incomplete", { incomplete_details: { reason: "max_tokens" } })),
    ).toEqual(["max-tokens", 0]);
    expect(
      await code(
        ended("response.incomplete", { incomplete_details: { reason: "content_filter" } }),
      ),
    ).toEqual(["refusal", 0]);
    const said = { type: "message", content: [{ type: "refusal", refusal: "no" }] };
    expect(await code(item(said), done)).toEqual(["refusal", 0]);
    const limit = { error: { code: "subscription_sharing_usage_limit_exceeded" } };
    expect(await code(ended("response.failed", limit))).toEqual(["plan-gpt-limit", 0]);
    expect(await code({ type: "error", code: "server_error" })).toEqual(["plan-gpt-provider", 0]);
  });

  it("with no network it says so; «Parar» ends it, and nothing more is sent", async () => {
    const down = open(() => Promise.reject(new TypeError("fetch failed")));
    expect(await codeOf(down.p.complete(request(hello)))).toEqual(["plan-gpt-network", null]);
    const stop = new AbortController();
    const s = open(() => {
      stop.abort();
      return Promise.reject(new DOMException("x", "AbortError"));
    });
    expect(await codeOf(s.p.complete(request(hello), { signal: stop.signal }))).toEqual([
      "aborted",
      0,
    ]);
    expect(await codeOf(s.p.complete(request(hello), { signal: stop.signal }))).toEqual([
      "aborted",
      null,
    ]);
    expect(s.sent).toHaveLength(1);
  });

  it("«Parar» while his token is being changed does not wait for it, and nothing is sent", async () => {
    const stop = new AbortController();
    const s = openWith({ token: () => new Promise(() => {}) });
    const asked = codeOf(s.p.complete(request(hello), { signal: stop.signal }));
    stop.abort();
    expect([await asked, s.sent]).toEqual([["aborted", null], []]);
  });

  it("answers no role but the planner's, and no image", async () => {
    const s = open();
    for (const role of ["reader", "decider", "reviewer", "searcher"] as const)
      expect(await codeOf(s.p.complete({ ...request(hello), role }))).toEqual([
        "plan-gpt-chat-only",
        null,
      ]);
    const images = [{ ref: "a", mime: "image/png", size: 1, data: "AA" }];
    expect(await codeOf(s.p.complete({ ...request(hello), images }))).toEqual([
      "plan-gpt-chat-only",
      null,
    ]);
    expect([s.sent, s.asked]).toEqual([[], []]);
  });
});
