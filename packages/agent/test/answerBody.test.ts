import { describe, expect, it } from "vitest";
import { ANSWER_BYTES_MAX, AnswerTooLong, boundedFetch, isTooLong } from "../src/answerBody.ts";
import { AnthropicProvider } from "../src/anthropic.ts";
import { JevProvider } from "../src/decider.ts";
import { OpenAIProvider } from "../src/openai.ts";

/** A model's server that never stops answering (A-54): no provider holds more of it than an answer may be. */
const MB = 1 << 20;
function endless(status = 200) {
  const sent = { bytes: 0, stopped: false };
  const f = (async () =>
    new Response(
      new ReadableStream<Uint8Array>({
        pull(out) {
          sent.bytes += MB;
          out.enqueue(new Uint8Array(MB).fill(32));
        },
        cancel() {
          sent.stopped = true;
        },
      }),
      { status, headers: { "content-type": "application/json" } },
    )) as unknown as typeof fetch;
  return { sent, f };
}
const req = {
  role: "reader" as const,
  system: "s",
  input: { text: "hola" },
  schema: { type: "object", properties: {} },
  maxTokens: 100,
};
const KEY = "clave-de-prueba-inventada";

describe("A-54 · a model's answer is read up to a size", () => {
  for (const [name, provider] of [
    [
      "the OpenAI-compatible provider",
      (f: typeof fetch) =>
        new OpenAIProvider({
          apiKey: KEY,
          model: "m",
          baseURL: "https://ejemplo.example/v1",
          fetch: f,
        }),
    ],
    [
      "the Anthropic provider",
      (f: typeof fetch) =>
        new AnthropicProvider({ apiKey: KEY, model: "m", fetch: f, maxRetries: 0 }),
    ],
  ] as const)
    for (const status of [200, 500])
      it(`${name} gives up on an endless answer (${status}), and stops it`, async () => {
        const { sent, f } = endless(status);
        const code = name.includes("Anthropic") && status === 500 ? "server-error" : "bad-body";
        await expect(provider(f).complete(req)).rejects.toMatchObject({ code });
        expect(sent.bytes).toBeLessThanOrEqual(ANSWER_BYTES_MAX + 4 * MB);
        expect(sent.stopped).toBe(true);
      });

  it("the decider gives up on one too", async () => {
    const { sent, f } = endless();
    const jev = new JevProvider({ apiKey: KEY, via: "typesafe", fetch: f });
    const e = await jev
      .complete({ ...req, input: { state: "hola", questions: {} } })
      .catch((x: unknown) => x);
    expect(isTooLong(e)).toBe(true);
    expect(sent.stopped).toBe(true);
  });

  it("an answer within its size is the same, with its status and headers", async () => {
    const f = boundedFetch(
      (async () => new Response("hola", { status: 201, headers: { "x-a": "1" } })) as typeof fetch,
      4,
    );
    const r = await f("https://ejemplo.example");
    expect([r.status, r.headers.get("x-a"), await r.text()]).toEqual([201, "1", "hola"]);
    const g = boundedFetch((async () => new Response("hola!")) as typeof fetch, 4);
    await expect((await g("https://ejemplo.example")).text()).rejects.toBeInstanceOf(AnswerTooLong);
  });
});
