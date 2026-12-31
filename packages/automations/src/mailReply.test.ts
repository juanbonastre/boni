// «Preparar respuesta» (docs/internet.md IN-25, D-157) as a document may have it: what may start it and what it says.
import { describe, expect, it } from "vitest";
import { BONI_LIMITS } from "./boni.ts";
import type { Automation, Step } from "./format.ts";
import { mailReplyFaults } from "./mailReply.ts";
import { lowerYes } from "./writes.ts";

const step = (id: string, type: string, params: Step["params"] = {}): Step => ({
  id,
  name: id.toUpperCase(),
  type,
  params,
});
const reply = step("r", "boni.mailReply", { say: "que el jueves me va bien" });
const of = (...steps: Step[]) => ({ steps: [...steps, reply] }) as unknown as Automation;

describe("«Preparar respuesta» in its document", () => {
  it("D-157 · only «Llega un correo» may start it, whether another trigger reaches it or not, and any other step may be there", () => {
    expect(mailReplyFaults(of(step("m", "boni.mail"), step("f", "filter")), reply)).toEqual([]);
    for (const type of ["manual", "schedule", "change", "upload", "failure", "boni.chat"])
      expect(mailReplyFaults(of(step("m", "boni.mail"), step("x", type)), reply), type).toEqual([
        { code: "mailReply.start", param: "say", detail: { name: "X" } },
      ]);
    expect(mailReplyFaults(of(step("x", "manual")), step("f", "filter"))).toEqual([]);
  });

  it("D-157 · what it says has the letters he may say by hand, and an assistant's proposal keeps it for him to read", () => {
    const long = { ...reply, params: { say: "a".repeat(BONI_LIMITS.say + 1) } };
    expect(mailReplyFaults(of(step("m", "boni.mail")), long)).toEqual([
      { code: "mailReply.long", param: "say", detail: { max: BONI_LIMITS.say } },
    ]);
    const a = of(step("m", "boni.mail"));
    expect(lowerYes(a)).toBe(a);
  });
});
