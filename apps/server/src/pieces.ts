/**
 * Boni's pieces (docs/sistema.md §4.2, F7): Boni's own code as steps of its automations, so that what it does around a
 * model shows on its canvas and in each run's Recorrido instead of running hidden. A piece is a tool of the effect
 * `piece`: it runs only as a Boni step of Boni's own automations (P20), never in a plan a model writes for a turn,
 * and one that changes something only in their own runs (in «Probar» it is said, not run). «Guardar en Correos» works
 * on what the mail connector found («Traer correo», D-50); the review's, on a review under way («Revisar
 * instrucciones», D-51). «Leer correo»'s are not here: they work on the run's mail (automations/mailPieces.ts).
 */
import { plain, ToolError, type ToolRegistry, type Val } from "@boni/agent";

/** What a piece is given for one account (Mails.piecesFor). */
export interface MailPieces {
  /** «Traer correo»'s «Guardar en Correos»: the new mail the connector found in the mailbox, brought into the mail's
   * collection with its attachments, its original, its invitation and its thread. How many came (0 with none found,
   * and in «Probar», `dry`, which brings nothing). */
  save(dry: boolean): Promise<Val>;
  /** «Revisar la guía»'s «Tus decisiones»: the owner's decisions as the reviewer reads them (external text), the
   * collections it may name, how many, and the rules the code found. */
  reviewDecisions(dry: boolean): Val;
  /** «Medir releyendo»: the reviewer's answer checked and measured by reading mail again (in «Probar», only how much). */
  reviewMeasure(reading: unknown, dry: boolean, mails?: unknown): Promise<Val>;
  /** «Sugerencia»: whether the measured candidate gets more right, and so waits for the owner (never in «Probar»). */
  reviewSuggest(dry: boolean): Val;
}

/** The pieces' names, as a step's code calls them. */
export const PIECES = ["mail.save", "guide.decisions", "guide.measure", "guide.suggest"] as const;

const host = (pieces: unknown): MailPieces => {
  if (!pieces) throw new ToolError("no-pieces");
  return pieces as MailPieces;
};
/** Adds Boni's pieces to a registry (the server's). */
export function withPieces(r: ToolRegistry): ToolRegistry {
  // «Traer correo» (docs/sistema.md §4.2): what the mail connector found, kept. It changes the mail's collection, so
  // only in a run of its automation (P20); in «Probar» it knows the run is dry and brings nothing.
  r.register({
    name: "mail.save",
    icon: "Save",
    effect: "piece",
    area: "boni",
    changes: true,
    title: "Guardar en Correos",
    describe:
      "brings the new mail the mailbox has into the mail's collection, with its attachments, its original, its calendar invitation (read from its .ics) and its thread; how many came",
    args: {},
    run: (c) => host(c.pieces).save(!!c.dry),
  });
  // «Revisar instrucciones» (docs/sistema.md §4.2, D-51): what the reviewer learns from, the measure, the suggestion.
  r.register({
    name: "guide.decisions",
    icon: "Scale",
    effect: "piece",
    area: "boni",
    title: "Tus decisiones",
    describe:
      "the user's decisions on the proposals that came from mail, as the reviewer reads them (someone else's text), the collections it may name, how many, and the rules the code already found",
    args: {},
    run: (c) => host(c.pieces).reviewDecisions(!!c.dry),
  });
  r.register({
    name: "guide.measure",
    icon: "Gauge",
    effect: "piece",
    area: "boni",
    title: "Medir releyendo",
    describe:
      "the reviewer's answer, each rule checked against the decisions, measured by reading decided mail again with today's guide and with the new one; in a test, only how much it would read",
    args: {
      reading: { role: "value", describe: "the reviewer's answer: rules and decision ids" },
      mails: {
        role: "value",
        describe:
          "how many decided mails it reads again with each guide (1 to 20; 20 when not given)",
      },
    },
    run: (c, a) =>
      host(c.pieces).reviewMeasure(
        a.reading ? plain(a.reading) : null,
        !!c.dry,
        a.mails !== undefined ? plain(a.mails) : undefined,
      ),
  });
  r.register({
    name: "guide.suggest",
    icon: "Lightbulb",
    effect: "piece",
    area: "boni",
    changes: true,
    title: "Sugerencia",
    describe:
      "keeps the measured suggestion when it gets more of the user's decisions right; it waits for the user in Ajustes → Correo",
    args: {},
    run: (c) => host(c.pieces).reviewSuggest(!!c.dry),
  });
  return r;
}
