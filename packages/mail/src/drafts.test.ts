import { afterEach, describe, expect, it } from "vitest";
import { ImapDrafts } from "./drafts.ts";
import { type DraftsBox, type DraftsBoxOptions, draftsBox } from "./draftsBox.test-util.ts";
import { parseMessage } from "./mime.ts";
import { plainAddress, type ReplyMail, replyMail, replySubject } from "./reply.ts";

/** Leaving a draft and nothing else (docs/internet.md IN-24, D-146), against an invented mailbox. */
const boxes: DraftsBox[] = [];
afterEach(() => {
  for (const b of boxes.splice(0)) b.close();
});
const open = async (o: DraftsBoxOptions = {}, timeoutMs = 3000) => {
  const box = await draftsBox(o);
  boxes.push(box);
  const enter = () =>
    ImapDrafts.open({
      host: "imap.example.com",
      user: "ejemplo@example.com",
      password: "una-clave-de-prueba",
      timeoutMs,
      connect: box.connect,
    });
  return { box, enter };
};
const ID = "boni-1@example.com";
const REPLY: ReplyMail = {
  from: "ejemplo@example.com",
  to: { name: "Ana Ejemplo", address: "ana@example.com" },
  subject: "Reunión del proyecto",
  text: "Hola, Ana:\nel jueves me va bien.",
  messageId: ID,
  inReplyTo: "pregunta-2@example.com",
  references: ["pregunta-1@example.com"],
  date: new Date("2026-12-31T10:05:09Z"),
};
const mail = (o: Partial<ReplyMail> = {}) => replyMail({ ...REPLY, ...o });
const parsed = (o: Partial<ReplyMail> = {}) => parseMessage(mail(o));

describe("D-146 · the draft's own way into the mailbox", () => {
  it("adds it once to the folder marked as drafts, marked as one, and asks nothing else", async () => {
    const { box, enter } = await open();
    const d = await enter();
    expect(await d.leave(ID, mail())).toBeNull();
    d.close();
    const again = await enter();
    expect(await again.leave(ID, mail())).toBe(ID);
    again.close();
    expect(box.drafts).toEqual([Buffer.from(mail()).toString("latin1")]);
    const verbs = new Set(box.asked.map((l) => l.replace(/^\S+ (UID \w+|\w+).*$/, "$1")));
    expect([...verbs].filter((v) => v !== "LOGOUT").sort()).toEqual(
      ["APPEND", "CAPABILITY", "EXAMINE", "LIST", "LOGIN", "UID SEARCH"].sort(),
    );
    expect(box.asked.find((l) => l.includes("APPEND"))).toContain('"[Gmail]/Borradores" (\\Draft)');
  });

  it("refuses to delete, move, mark, read or send, before anything goes out", async () => {
    const { box, enter } = await open();
    const d = await enter();
    const before = box.asked.length;
    for (const name of [
      "UID STORE",
      "STORE",
      "EXPUNGE",
      "UID MOVE",
      "UID COPY",
      "DELETE",
      "SELECT",
    ])
      await expect(d._try(name)).rejects.toMatchObject({ code: "refused" });
    await expect(d._try("UID FETCH", "1 (BODY.PEEK[])")).rejects.toMatchObject({ code: "refused" });
    await expect(d.leave('x" OR ALL@example.com', mail())).rejects.toMatchObject({
      code: "refused",
    });
    expect(box.asked.length).toBe(before);
    d.close();
  });

  it("finds an unmarked folder by its name, and says when there is none", async () => {
    const named = await open({
      folders: ['* LIST () "." INBOX', '* LIST () "." INBOX.Drafts', '* LIST () "." INBOX.Drafts2'],
    });
    const d = await named.enter();
    expect(await d.leave(ID, mail())).toBeNull();
    expect(named.box.asked.find((l) => l.includes("APPEND"))).toContain('"INBOX.Drafts"');
    d.close();
    const none = await open({
      folders: ['* LIST () "/" INBOX', '* LIST (\\Noselect \\Drafts) "/" Drafts'],
    });
    const n = await none.enter();
    await expect(n.leave(ID, mail())).rejects.toMatchObject({ code: "no-drafts" });
    n.close();
  });

  it("a cut after it went out is «unsure», and trying again finds the one that was kept", async () => {
    const kept = await open({ cut: "kept" });
    const d = await kept.enter();
    await expect(d.leave(ID, mail())).rejects.toMatchObject({ code: "unsure" });
    const again = await kept.enter();
    expect(await again.leave(ID, mail())).toBe(ID);
    again.close();
    expect(kept.box.drafts.length).toBe(1);
    const lost = await open({ cut: "lost" });
    await expect((await lost.enter()).leave(ID, mail())).rejects.toMatchObject({ code: "unsure" });
    // Refused before it went out: it is not there, and that is known.
    const full = await open({ refuse: "NO [OVERQUOTA] full" });
    const f = await full.enter();
    await expect(f.leave(ID, mail())).rejects.toMatchObject({ code: "protocol" });
    f.close();
  });

  it("finds one tried before with other words, and says when the new one is about to go out", async () => {
    const { box, enter } = await open();
    const other = ID.replace("@", "-otra@");
    const d = await enter();
    let sent = 0;
    const sending = () => void sent++;
    expect(await d.leave(ID, mail(), { sending })).toBeNull();
    expect(await d.leave(other, mail({ messageId: other }), { tried: [ID], sending })).toBe(ID);
    expect([sent, box.drafts.length]).toEqual([1, 1]);
    box.drafts.length = 0;
    expect(await d.leave(other, mail({ messageId: other }), { tried: [ID], sending })).toBeNull();
    expect([sent, box.drafts.length]).toEqual([2, 1]);
    d.close();
  });

  it("a mailbox that says it is done before it asked for the draft has not taken it", async () => {
    const { box, enter } = await open({ refuse: "OK done" });
    const d = await enter();
    await expect(d.leave(ID, mail())).rejects.toMatchObject({ code: "protocol" });
    expect(box.drafts).toEqual([]);
    d.close();
  });
});

describe("D-146 · the answer as a mail", () => {
  it("is plain text to one person, in its thread", () => {
    const raw = Buffer.from(mail()).toString("latin1");
    expect(/^[\x20-\x7e\r\n]*$/.test(raw)).toBe(true);
    expect(raw.split("\r\n").every((l) => l.length <= 78)).toBe(true);
    expect(raw).not.toMatch(/^(?:cc|bcc|reply-to):/im);
    const m = parsed();
    expect(m.to).toEqual([{ name: "Ana Ejemplo", address: "ana@example.com" }]);
    expect(m.subject).toBe("Re: Reunión del proyecto");
    expect(m.text).toBe("Hola, Ana:\nel jueves me va bien.");
    expect(m.inReplyTo).toBe("pregunta-2@example.com");
    expect(m.references).toEqual(["pregunta-1@example.com", "pregunta-2@example.com"]);
    expect(m.date).toBe("2026-12-31T10:05:09.000Z");
  });

  it("no name, subject or identifier of the mail it answers adds a header or a recipient", () => {
    const bad = "x\r\nBcc: otra@example.net";
    const raw = Buffer.from(
      mail({
        to: { name: `Ana" <otra@example.net>, ${bad}`, address: "ana@example.com" },
        subject: bad,
        inReplyTo: bad,
        references: [bad, "b@example.com>\r\nBcc: otra@example.net", "bien@example.com"],
      }),
    ).toString("latin1");
    expect(raw).not.toMatch(/^bcc:/im);
    expect(raw).toContain("To: <ana@example.com>\r\n");
    expect(raw).toContain("References: <bien@example.com>\r\n");
    expect(raw).not.toContain("In-Reply-To");
    for (const address of [bad, "a,b@example.com", "ana@example.com, otra@example.net", "ana"])
      expect(() => mail({ to: { name: "", address } })).toThrow("bad-address");
  });

  it("long names and subjects outside ASCII come back whole", () => {
    const name = "Ñandú de la Peña y Ruiz-Ibáñez, S. L. ".repeat(2).trim();
    const subject = "Presupuesto de la reforma · 30 € 🙂 ".repeat(6).trim();
    const m = parsed({ to: { name, address: "ana@example.com" }, subject });
    expect(m.to).toEqual([{ name, address: "ana@example.com" }]);
    expect(m.subject).toBe(`Re: ${subject}`);
    expect(replySubject("RE: Hola")).toBe("RE: Hola");
    expect(replySubject("Reforma")).toBe("Re: Reforma");
    expect(replySubject("")).toBe("Re:");
    expect(plainAddress("ana.ruiz+casa@example.com")).toBe(true);
  });

  it("whom a mail asks to answer and that it is a list's are read", () => {
    const of = (head: string) =>
      parseMessage(Buffer.from(`From: Ana <ana@example.com>\r\n${head}Subject: x\r\n\r\nhola`));
    expect(of("Reply-To: Otra <otra@example.net>\r\n").replyTo).toEqual([
      { name: "Otra", address: "otra@example.net" },
    ]);
    expect(of("").replyTo).toEqual([]);
    // One it does not read whole is not known, never «nobody else».
    for (const v of ["cobros", "Ana <ana@example.com>, cobros", "Cobros: a@example.net;"])
      expect(of(`Reply-To: ${v}\r\n`).replyTo, v).toBeNull();
    expect(of("Reply-To: ana@example.com\r\nReply-To: otra@example.net\r\n").replyTo).toBeNull();
    expect(of("").list).toBeNull();
    for (const v of ["vecinos.example.com", "Vecinos <vecinos.example.com> (de ejemplo)"])
      expect(of(`List-Id: ${v}\r\n`).list, v).toBe("vecinos.example.com");
    expect(of("List-Id: Vecinos de la calle\r\n").list).toBe("");
    expect(of("List-Id: Vecinos <vecinos.Example.com>\r\n").list).toBe("vecinos.example.com");
    expect(
      of("List-Id: <x.example.com>\r\nList-Post: <mailto:vecinos@example.com?subject=a>\r\n").list,
    ).toBe("vecinos@example.com x.example.com");
    expect(of("List-Post: NO\r\nPrecedence: bulk\r\n").list).toBe("");
  });
});
