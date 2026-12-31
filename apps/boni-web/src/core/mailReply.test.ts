import { describe, expect, it } from "vitest";
import { REPLY_LIMITS, replyGap } from "../../../../packages/agent/src/replyLimits.ts";
import { linksLeft, parseMailReply, REPLY_MAX, replyGapAt, SAY_MAX } from "./mailReply.ts";

const CARD = {
  reply: {
    mail: "m1",
    to: { name: "Ana Ejemplo", address: "ana@example.com" },
    subject: "Re: Reunión",
    say: "sí",
    text: "Sí.",
    warn: { replyTo: "", list: "everyone" },
    links: ["www.malo.example", 3],
    asks: ["DNI"],
    marks: [],
  },
};

describe("the answer to a mail, as its card shows it (D-146)", () => {
  it("takes what the server takes, and no more", () => {
    expect([REPLY_MAX, SAY_MAX]).toEqual([REPLY_LIMITS.text, REPLY_LIMITS.say]);
  });

  it("reads the card kept with the proposal, and what the server says of it now", () => {
    expect(parseMailReply(CARD, { later: true })).toEqual({
      mail: "m1",
      to: { name: "Ana Ejemplo", address: "ana@example.com" },
      subject: "Re: Reunión",
      by: null,
      text: "Sí.",
      written: "Sí.",
      replyTo: "",
      unproved: false,
      list: "everyone",
      touched: false,
      links: ["www.malo.example"],
      asks: ["DNI"],
      marks: [],
      later: true,
      unsure: false,
      leaving: false,
    });
    // The text he said yes to and could not be left takes the place of the first one.
    expect(parseMailReply(CARD, { text: "Mejor no.", unsure: true })).toMatchObject({
      text: "Mejor no.",
      written: "Sí.",
      unsure: true,
    });
    // One an automation prepared says which (D-157).
    const by = { id: "a_1", name: "Contestar" };
    expect(parseMailReply({ reply: { ...CARD.reply, by } }, null)?.by).toBe("Contestar");
    for (const bad of [null, {}, { reply: { ...CARD.reply, to: {} } }, { reply: "x" }])
      expect(parseMailReply(bad, null)).toBeNull();
  });

  it("finds the gap the server would refuse, and where it is", () => {
    for (const said of [
      "a las [falta: hora].",
      "[ Falta : día",
      "[falta]",
      "[falta tu DNI]",
      "[faltaba]",
      "(falta: x)",
      "[**falta** x]",
      "me falta: el día",
      "nada",
    ])
      expect(!!replyGapAt(said), said).toBe(replyGap(said));
    expect(replyGapAt("a las [falta: hora].")).toEqual({ start: 6, end: 19 });
  });

  it("an address taken out of the text is not warned of any more", () => {
    expect(linksLeft(["www.malo.example"], "Mira www.malo.example")).toHaveLength(1);
    expect(linksLeft(["www.malo.example"], "Hola")).toEqual([]);
  });
});
