/** What the app sends when a start is asked again (task 258): the same word while nobody knows whether it started. */
import { expect, it } from "vitest";
import { ApiError } from "./api.ts";
import { forgetStarts, ONCE_MS, startOnce } from "./once.ts";

/** The words sent for these answers to the same start, one after another: an error is thrown. */
async function words(what: string, answers: unknown[], apart = 1_000): Promise<string[]> {
  const sent: string[] = [];
  let now = 0;
  for (const answer of answers) {
    const send = async (once: string) => {
      sent.push(once);
      if (answer instanceof Error) throw answer;
      return answer;
    };
    await startOnce(what, send, () => now).catch(() => null);
    now += apart;
  }
  return sent.map((w) => String(sent.indexOf(w)));
}
const LOST = new Error("offline");

it("AU-111 · a start whose answer was lost is sent again with its word, until it is answered; the next one is another", async () => {
  expect(await words("a", [LOST, LOST, { run: "r" }, { run: "s" }])).toEqual(["0", "0", "0", "3"]);
});

it("AU-111 · one a gateway failed may have started; one the server refused did not", async () => {
  expect(await words("b", [new ApiError(502, "bad-gateway", ""), "ok"])).toEqual(["0", "0"]);
  expect(await words("c", [new ApiError(409, "off", ""), "ok"])).toEqual(["0", "1"]);
});

it("AU-111 · one pressed after he changed something is another: it has to read what he wrote", async () => {
  const sent: string[] = [];
  const send = async (once: string) => {
    sent.push(once);
    throw LOST;
  };
  await startOnce("g", send).catch(() => null);
  forgetStarts();
  await startOnce("g", send).catch(() => null);
  expect(new Set(sent).size).toBe(2);
});

it("AU-111 · after two minutes, or for another thing, it is another start", async () => {
  expect(await words("d", [LOST, "ok"], ONCE_MS)).toEqual(["0", "1"]);
  const other: string[] = [];
  const send = async (once: string) => {
    other.push(once);
    throw LOST;
  };
  for (const what of ["e", "f"]) await startOnce(what, send).catch(() => null);
  expect(new Set(other).size).toBe(2);
});
