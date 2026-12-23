/**
 * What a model's server answers, read only up to a size (A-54, task 165): the answer of a call has at most its tokens,
 * and a server that sends more (a local one gone wrong, someone in between) would fill the memory before the call's
 * time is up. Every provider asks through this one.
 */

/** Bytes of an answer, at most: the longest a model may give is far under one. */
export const ANSWER_BYTES_MAX = 8 << 20;

export class AnswerTooLong extends Error {
  constructor() {
    super("the answer is longer than a model's may be");
  }
}

/** Whether an error is that one, or was caused by it (a client that wraps what it catches). */
export const isTooLong = (e: unknown): boolean =>
  e instanceof AnswerTooLong || (e instanceof Error && e.cause instanceof AnswerTooLong);

/** `ask`, whose answers fail with `AnswerTooLong` as soon as their body passes `max` bytes. */
export function boundedFetch(ask: typeof fetch = fetch, max = ANSWER_BYTES_MAX): typeof fetch {
  return async (...args) => {
    const res = await ask(...args);
    if (!res.body) return res;
    let size = 0;
    const body = res.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, out) {
          size += chunk.byteLength;
          if (size > max) throw new AnswerTooLong();
          out.enqueue(chunk);
        },
      }),
    );
    const { status, statusText, headers } = res;
    return new Response(body, { status, statusText, headers });
  };
}
