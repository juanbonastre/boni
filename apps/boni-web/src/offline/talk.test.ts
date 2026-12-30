/**
 * The conversation with Boni on two devices at once (docs/conversacion.md §3.1, D-19): the app's real store against the
 * real server with a false model. No message is lost, sent twice or out of order; what the other did is seen at the
 * next look; what is half written stays.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Any, type App, type Device, until } from "./devices.test-util.ts";
import { shown, type Talk, talk } from "./talk.test-util.ts";

let t: Talk;
let a: Device;
let b: Device;
let A: App;
let B: App;
let id: string;
/** The same conversation open on both, with one message. */
beforeEach(async () => {
  t = await talk();
  a = t.w.device("ordenador");
  b = t.w.device("movil");
  A = await a.open();
  B = await b.open();
  await A.sendTurn("hola");
  id = a.state.conversationId as string;
  await B.openConversation(id);
});
afterEach(() => t.w.end());

const requests = (d: Device) => shown(d).map((x: Any) => x.request);
const last = (d: Device) => d.state.chat.at(-1) as Any;
const waits = (n: number) => until(() => expect(t.held()).toBe(n));
const lose = (d: Device, what: "lost" | "down") => {
  d.net = (m, p) => (m === "POST" && p.endsWith("agent/turn") ? what : "up");
};
/** Both show what the server keeps. */
async function agree() {
  await A.askTalk();
  await B.askTalk();
  const kept = await t.kept(id);
  expect(shown(a)).toEqual(kept);
  expect(shown(b)).toEqual(kept);
}

describe("what the other device does", () => {
  it("shows its message at the next look, and nothing on the screen is made again", async () => {
    await B.askTalk();
    const first = b.state.chat[0];
    await A.sendTurn("crea Pan");
    await B.askTalk();
    expect(shown(b).at(-1)).toMatchObject({ request: "crea Pan", status: "done" });
    expect(b.state.chat[0]).toBe(first);
    const chat = b.state.chat;
    await B.askTalk();
    expect(b.state.chat).toBe(chat);
  });

  it("is asked with one number, and answered with what changed alone", async () => {
    const ask = async (v: number) =>
      (await t.w.call("GET", `agent/conversations?since=${v}&open=${id}&turns=${v}`)).body;
    const { version } = await ask(-1);
    expect(await ask(version)).toEqual({ version });
    await A.sendTurn("hola de nuevo");
    const news = await ask(version);
    expect(news).toMatchObject({ part: true, turns: [{ request: "hola de nuevo" }] });
    expect(news.turns).toHaveLength(1);
  });

  it("joins what both send at once, in one order", async () => {
    const both = [A.sendTurn("lento de uno"), B.sendTurn("lento de otro")];
    await waits(2);
    await A.askTalk();
    // The other's shows as one Boni is on.
    expect(a.state.chat.find((e) => e.request === "lento de otro")).toMatchObject({
      working: true,
    });
    t.go();
    await Promise.all(both);
    await agree();
    expect(requests(a)).toHaveLength(3);
    expect(t.asked.filter((x) => x.startsWith("lento"))).toHaveLength(2);
  });

  it("shows it corrected, renamed and pinned", async () => {
    await B.askTalk();
    // While this one writes in it.
    const going = B.sendTurn("lento de otro");
    await waits(1);
    await A.correctTurn(a.state.chat[0]?.id as string, "hola otra vez");
    await A.renameConversation(id, "Saludos");
    await A.pinConversation(id, true);
    await B.askTalk();
    expect(b.state.chat[0]).toMatchObject({ corrected: true });
    t.go();
    await going;
    await agree();
    expect(b.state.chat[0]).toMatchObject({ corrected: true });
    expect(b.state.conversations?.[0]).toMatchObject({ title: "Saludos", pinned: true });
  });

  it("takes away what it undid of a turn", async () => {
    await A.sendTurn("crea Pan");
    await B.askTalk();
    expect(last(b).result.changed).toBe(true);
    await A.undoRun(last(a).result.run);
    await B.askTalk();
    expect(last(b).result.changed).toBe(false);
  });

  it("does not take an answer from before what was done here", async () => {
    await A.askTalk();
    const look = A.askTalk();
    await A.sendTurn("crea Pan");
    await look;
    expect(requests(a)).toEqual(["hola", "crea Pan"]);
    await agree();
  });
});

describe("the network", () => {
  it("does not run a message twice when only its answer was lost, whatever came after it", async () => {
    lose(a, "lost");
    await A.sendTurn("crea Leche");
    expect(last(a).error).toBeTruthy();
    a.net = "up";
    await B.sendTurn("entre medias");
    await A.retryTurn(last(a).id);
    expect(t.asked.filter((x) => x === "crea Leche")).toHaveLength(1);
    await agree();
    expect(requests(a)).toEqual(["hola", "crea Leche", "entre medias"]);
  });

  it("finds by itself the answer that was lost", async () => {
    lose(a, "lost");
    await A.sendTurn("crea Leche");
    a.net = "up";
    await agree();
    expect(last(a)).toMatchObject({ request: "crea Leche", error: null });
  });

  it("keeps a message that did not arrive while he looks at another conversation, and sends it once", async () => {
    lose(a, "down");
    await A.sendTurn("crea Leche");
    a.net = "up";
    await B.sendTurn("entre medias");
    A.newConversation();
    await A.openConversation(id);
    expect(requests(a)).toEqual(["hola", "crea Leche", "entre medias"]);
    const mine = a.state.chat.find((e) => e.request === "crea Leche") as Any;
    expect(mine.error).toBeTruthy();
    await A.retryTurn(mine.id);
    await agree();
    expect(requests(a)).toEqual(["hola", "entre medias", "crea Leche"]);
    expect(t.asked.filter((x) => x === "crea Leche")).toHaveLength(1);
  });

  it("answers the same message sent twice at once with one turn", async () => {
    const body = { text: "lento una vez", conversation: id, sent: "sent-ejemplo-1" };
    const two = [t.w.call("POST", "agent/turn", body), t.w.call("POST", "agent/turn", body)];
    await waits(1);
    t.go();
    const [x, y] = await Promise.all(two);
    expect(x.body.run).toBe(y.body.run);
    // And later, its answer again.
    const z = await t.w.call("POST", "agent/turn", body);
    expect(z).toMatchObject({ status: 200, body: { run: x.body.run, status: "done" } });
    expect(await t.kept(id)).toHaveLength(2);
  });
});

describe("a correction whose answer was lost", () => {
  it("is not done twice, even when it could not be looked for first", async () => {
    lose(a, "lost");
    await A.correctTurn(last(a).id, "crea Leche");
    a.net = (m, p) => (m === "GET" && p.includes("agent/conversations/") ? "down" : "up");
    const mine = a.state.chat.find((e) => e.error) as Any;
    await A.retryTurn(mine.id);
    a.net = "up";
    await agree();
    expect(t.asked.filter((x) => x === "crea Leche")).toHaveLength(1);
  });
});

describe("a card on both", () => {
  it("goes when the other answers it, and what was half written in it is in the bar", async () => {
    await A.sendTurn("pregunta Pan");
    await B.askTalk();
    const card = last(b);
    expect(card.result.pending.kind).toBe("ask");
    await A.answerAsk(last(a).id, { yes: true });
    await B.askTalk();
    expect(shown(b).at(-1)).toMatchObject({ status: "done", said: "asked | hecho Pan" });
    B.leftInCard(card.id, card.result.pending.id, "mejor mañana");
    expect(B.draftOf(b.state).text).toBe("mejor mañana");
  });

  it("answered too late in his words, they are not sent on their own", async () => {
    await A.sendTurn("pregunta Pan");
    await B.askTalk();
    await A.answerAsk(last(a).id, { yes: true });
    await B.answerInWords(last(b).id, "mejor mañana");
    expect(B.draftOf(b.state).text).toBe("mejor mañana");
    await agree();
    expect(shown(b).at(-1)).toMatchObject({ request: "pregunta Pan", said: "asked | hecho Pan" });
    expect(t.asked).not.toContain("mejor mañana");
  });

  it("does what it asks once, pressed on both", async () => {
    await A.sendTurn("pregunta Pan");
    await B.askTalk();
    await Promise.all([
      A.answerAsk(last(a).id, { yes: true }),
      B.answerAsk(last(b).id, { yes: true }),
    ]);
    await agree();
    expect(shown(a).at(-1)).toMatchObject({ status: "done", said: "asked | hecho Pan" });
  });
});

describe("found by what was said (D-93)", () => {
  const found = async (d: App, q: string) => (await d.findTalks(q))?.found.map((f) => f.title);

  it("what one device sends the other finds at once, and it opens at that message on both", async () => {
    await A.sendTurn("compra piñones para el bizcocho");
    // The other has not looked again: it is the server that is asked.
    const talks = await B.findTalks("PINONES");
    const [f, ...others] = talks?.found ?? [];
    expect(others).toEqual([]);
    expect(f).toMatchObject({ conversation: id, line: ["compra piñones para el bizcocho"] });
    if (!f) return;
    for (const [app, d] of [
      [B, b],
      [A, a],
    ] as const) {
      app.newConversation();
      await app.openTalkAt({ ...f, words: [] });
      const at = d.state.talkAt as Any;
      // On the device that sent it too, which made the message's entry itself.
      expect(d.state.chat.filter((e) => app.isAt(e, at)).map((e) => e.request)).toEqual([
        "compra piñones para el bizcocho",
      ]);
    }
  });

  it("deleted on one it is not found on the other, and brought back it is", async () => {
    await A.sendTurn("compra piñones");
    expect(await found(B, "piñones")).toHaveLength(1);
    await A.removeConversation(id);
    expect(await found(B, "piñones")).toEqual([]);
    a.state.toast?.action?.run();
    await until(() => expect(a.state.conversationId).toBe(id));
    expect(await found(B, "piñones")).toHaveLength(1);
  });
});

describe("deleted on the other", () => {
  it("says so, keeps what he was writing, and brings it back with it", async () => {
    B.setDraftText("a medias");
    await A.removeConversation(id);
    await B.askTalk();
    expect(b.state.conversationId).toBeNull();
    expect(b.state.conversations).toEqual([]);
    expect(B.draftOf(b.state).text).toBe("a medias");
    expect(b.state.toast?.text).toBe(b.state.t("chats.goneElsewhere"));
    b.state.toast?.action?.run();
    await until(() => expect(requests(b)).toEqual(["hola"]));
    expect(b.state.conversationId).toBe(id);
    expect(B.draftOf(b.state).text).toBe("a medias");
  });

  it("keeps the words half written in a card of it", async () => {
    await A.sendTurn("pregunta Pan");
    await B.askTalk();
    const card = last(b);
    await A.removeConversation(id);
    await B.askTalk();
    B.leftInCard(card.id, card.result.pending.id, "mejor mañana");
    expect(B.draftOf(b.state).text).toBe("mejor mañana");
  });

  it("a message sent to it goes to no other conversation, and is not lost", async () => {
    await A.removeConversation(id);
    await B.sendTurn("sigo aquí");
    expect(t.asked).not.toContain("sigo aquí");
    expect(await t.list()).toEqual([]);
    expect(b.state.conversationId).toBeNull();
    expect(B.draftOf(b.state).text).toBe("sigo aquí");
  });

  it("while it answers, the answer is there when it comes back", async () => {
    const going = B.sendTurn("lento crea Pan");
    await waits(1);
    await A.removeConversation(id);
    await B.askTalk();
    // Its turn ends first.
    expect(b.state.conversationId).toBe(id);
    t.go();
    await going;
    await t.w.call("POST", `agent/conversations/${id}/restore`, {});
    expect((await t.kept(id)).at(-1)).toMatchObject({ status: "done" });
  });
});

describe("a long one", () => {
  it("shows its 300 turns", async () => {
    // Kept as the server keeps one, each with its own words, run and time.
    const { store, byAutomation: label } = t.w;
    const from = Number(store.get((b.state.chat[0] as Any).id).entity.values.f_at);
    for (let i = 0; i < 300; i++) {
      const turn = {
        conversation: id,
        request: `mensaje ${i}`,
        run: `run-${i}`,
        status: "done",
        replies: "[]",
        at: String(from + 1 + i),
      };
      const values = Object.entries(turn).map(([k, value]) => [`f_${k}`, { value, label }]);
      store.create("turn", Object.fromEntries(values), { actor: "system" });
    }
    await B.openConversation(id);
    expect(b.state.chat).toHaveLength(301);
    expect(requests(b)[1]).toBe("mensaje 0");
  });
});

describe("the session closed from elsewhere (A-61, task 328)", () => {
  const bar = (conversation: string | null = id) =>
    a.state.chatDrafts[conversation ?? "new"]?.text ?? "";
  const over = (d: Device) => {
    d.net = "over";
  };
  const comes = (words: string, conversation: string | null = id) =>
    until(() => expect(bar(conversation)).toBe(words));

  it("gives back the message that was sent just then, once, to his account alone", async () => {
    over(a);
    await A.sendTurn("crea Pan");
    expect(a.state).toMatchObject({ chat: [], chatDrafts: {}, chatBusy: false });
    a.back("otra");
    await new Promise((r) => setTimeout(r, 50));
    expect(a.state.chatDrafts).toEqual({});
    a.back();
    await comes("crea Pan");
    expect(t.asked).not.toContain("crea Pan");
    expect([...a.files.values()].join().match(/crea Pan/g)?.length ?? 0).toBeLessThan(2);
  });

  it("gives back the first message of a conversation, which had not been made", async () => {
    A.newConversation();
    over(a);
    await A.sendTurn("crea Leche");
    expect(a.state.chat).toEqual([]);
    a.back();
    await comes("crea Leche", null);
  });

  it("a conversation being made as another account signs in is not that one's: the message waits for him", async () => {
    A.newConversation();
    const going = A.sendTurn("crea Leche");
    a.signedIn("otra");
    await going;
    await A.askTalk();
    expect(a.state).toMatchObject({ conversationId: null, chat: [], chatDrafts: {} });
    expect(JSON.stringify(a.state.conversations ?? [])).not.toContain("crea Leche");
    a.signedIn("ejemplo");
    await comes("crea Leche", null);
    expect(t.asked).not.toContain("crea Leche");
  });

  it("nor one made for a model or an automation he chose just then", async () => {
    for (const act of [
      () => A.chooseModel("un-modelo"),
      () => A.runFlowInChat("f_1", "Resumen de ejemplo", {}),
    ]) {
      A.newConversation();
      const going = act();
      a.signedIn("otra");
      const asked = a.asked.length;
      await going;
      expect(a.state).toMatchObject({ conversationId: null, chat: [], view: { kind: "home" } });
      expect(a.asked.slice(asked).filter((x) => /^(POST|PATCH|PUT)/.test(x))).toEqual([]);
      a.signedIn("ejemplo");
    }
  });

  it("what he was writing is there when he is back, also when its conversation cannot be read then", async () => {
    A.setDraftText("en la abierta");
    A.newConversation();
    A.setDraftText("en la nueva");
    await A.openConversation(id);
    over(a);
    await A.askTalk();
    await until(() => expect(a.state.chat).toEqual([]));
    a.back("ejemplo", "down");
    await until(() =>
      expect(a.state.chatDrafts).toMatchObject({ [id]: { text: "en la abierta" } }),
    );
    await new Promise((r) => setTimeout(r, 50));
    expect([bar(), bar(null)]).toEqual(["en la abierta", "en la nueva"]);
  });

  it("the message that did not arrive goes before what he had written after it", async () => {
    over(a);
    const going = A.sendTurn("sí");
    A.setDraftText("sí, y leche");
    await going;
    a.back();
    await comes("sí\nsí, y leche");
  });

  it("gives back a message being corrected and the words of an answer, sent or half written", async () => {
    await A.sendTurn("pregunta Pan");
    const card = last(a);
    over(a);
    await A.answerInWords(card.id, "mejor otra cosa");
    a.back();
    await comes("mejor otra cosa");
    await A.openConversation(id);
    A.setDraftText("");

    const first = a.state.chat[0]?.id as string;
    over(a);
    await A.correctTurn(first, "hola a todos");
    a.back();
    await comes("hola a todos");
    await A.openConversation(id);
    A.setDraftText("");

    A.writingInCard(last(a).id, "c1", "a medio escribir");
    over(a);
    await A.askTalk();
    a.back();
    await comes("a medio escribir");
  });

  it("leaves nothing of his messages in the next account: what waited is not sent as another's, and what was going on ends in the server", async () => {
    const going = A.sendTurn("lento uno");
    await waits(1);
    void A.sendTurn("en cola");
    over(a);
    await A.askTalk();
    await until(() => expect(a.state.chat).toEqual([]));
    a.back("otra");
    expect(a.state).toMatchObject({ chatQueue: [], chatsAway: {}, chatBusy: false });
    t.go();
    await going;
    await new Promise((r) => setTimeout(r, 50));
    expect(a.state).toMatchObject({ chatDrafts: {}, chatQueue: [], chat: [] });
    expect(t.asked).not.toContain("en cola");
    a.back();
    await comes("en cola");
    expect((await t.kept(id)).map((x) => x.request)).toEqual(["hola", "lento uno"]);
  });
});

describe("a bad connection leaves nothing in the wrong place (task 346)", () => {
  const MAKES = "agent/conversations";
  const cut = (d: Device, path: string, what: "lost" | "down" | "late") => {
    d.net = (m, p) => (m === "POST" && p.endsWith(path) ? what : "up");
  };
  const bars = (d: Device) => Object.values(d.state.chatDrafts).map((x: Any) => x.text);
  /** Closed once it has kept what it had, and opened again. */
  const reopened = async (d: Device) => {
    await new Promise((r) => setTimeout(r, 400));
    return d.open();
  };

  for (const how of ["down", "lost", "late"] as const)
    it(`the first message of a conversation that could not be made stays in it (${how})`, async () => {
      A.newConversation();
      cut(a, MAKES, how);
      await A.sendTurn("crea Pan");
      expect(t.asked).not.toContain("crea Pan");
      expect(last(a)).toMatchObject({ request: "crea Pan", result: null });
      expect(last(a).error).toBeTruthy();
      a.net = "up";
      await a.deliver();
      await A.retryTurn(last(a).id);
      expect(last(a)).toMatchObject({ request: "crea Pan", error: null });
      const made = a.state.conversationId as string;
      expect((await t.kept(made)).map((x) => x.request)).toEqual(["crea Pan"]);
      expect((await t.list()).map((c) => c.id).sort()).toEqual([id, made].sort());
    });

  it("a message whose answer was lost is not in the bar too once the app is opened again", async () => {
    cut(a, "agent/turn", "lost");
    await A.sendTurn("crea Leche");
    a.net = "up";
    A = await reopened(a);
    await until(() => expect(requests(a)).toEqual(["hola", "crea Leche"]));
    expect(bars(a)).toEqual([]);
  });

  it("one that did not arrive is in the bar, and only there", async () => {
    cut(a, "agent/turn", "down");
    await A.sendTurn("crea Leche");
    a.net = "up";
    A = await reopened(a);
    await until(() => expect(requests(a)).toEqual(["hola"]));
    expect(bars(a)).toEqual(["crea Leche"]);
  });

  it("closed while a message is on its way, it is in the bar if it did not arrive, and there if it did", async () => {
    for (const [net, words, bar] of [
      ["down", "crea Leche", ["crea Leche"]],
      ["lost", "crea Pan", []],
    ] as const) {
      cut(a, "agent/turn", net as "down");
      a.holds = (m, p) => m === "POST" && p.endsWith("agent/turn");
      void A.sendTurn(words);
      A = await reopened(a);
      a.holds = null;
      a.net = "up";
      const kept = net === "down" ? ["hola"] : ["hola", words];
      await until(() => expect(requests(a)).toEqual(kept));
      expect(bars(a)).toEqual(bar);
      A.setDraftText("");
    }
  });

  it("opened with no network, what is in the bar is sent as it is: there once, in its conversation", async () => {
    for (const net of ["lost", "down"] as const) {
      const words = `crea ${net}`;
      cut(a, "agent/turn", net);
      await A.sendTurn(words);
      a.net = "down";
      A = await reopened(a);
      await until(() => expect(a.state.conversationId).toBeNull());
      expect(bars(a)).toEqual([words]);
      a.net = "up";
      const going = A.sendTurn(words);
      A.setDraftText("");
      await going;
      expect(a.state.conversationId).toBe(id);
      expect(bars(a)).toEqual([]);
      await agree();
      expect(t.asked.filter((x) => x === words)).toHaveLength(1);
    }
    expect(requests(a)).toEqual(["hola", "crea lost", "crea down"]);
    expect(await t.list()).toHaveLength(1);
  });

  it("opened with no network, two of them and what he added: only what the server does not have goes", async () => {
    cut(a, "agent/turn", "lost");
    await A.sendTurn("crea Leche");
    await A.sendTurn("crea Pan");
    a.net = "down";
    A = await reopened(a);
    await until(() => expect(a.state.conversationId).toBeNull());
    expect(bars(a)).toEqual(["crea Leche\ncrea Pan"]);
    const send = async (words: string) => {
      const going = A.sendTurn(words);
      A.setDraftText("");
      await going;
    };
    A.setDraftText("crea Leche\ncrea Pan\ncrea Vino");
    // Still with none: they stay where he sees them.
    await send("crea Leche\ncrea Pan\ncrea Vino");
    await until(() => expect(bars(a)).toEqual(["crea Leche\ncrea Pan\ncrea Vino"]));
    expect(a.state.chatBusy).toBe(false);
    a.net = "up";
    await send("crea Leche\ncrea Pan\ncrea Vino");
    expect(a.state.conversationId).toBe(id);
    await until(() => expect(requests(a)).toHaveLength(4));
    await until(() => expect(a.state.chatBusy).toBe(false));
    expect(bars(a)).toEqual([]);
    await agree();
    expect(requests(a)).toEqual(["hola", "crea Leche", "crea Pan", "crea Vino"]);
    expect(await t.list()).toHaveLength(1);
  });

  describe("opened with no network, what he sends while the server says what it has", () => {
    const CHECK = (m: string, p: string) => m === "GET" && p.endsWith(`agent/conversations/${id}`);
    const send = (words: string) => {
      const going = A.sendTurn(words);
      A.setDraftText("");
      return going;
    };
    beforeEach(async () => {
      cut(a, "agent/turn", "down");
      await A.sendTurn("crea Leche");
      a.net = "down";
      A = await reopened(a);
      await until(() => expect(a.state.conversationId).toBeNull());
      a.net = "up";
    });

    it("closed then, it is in the bar", async () => {
      a.holds = CHECK;
      void send("crea Leche");
      A = await reopened(a);
      a.holds = null;
      a.arrive();
      await until(() => expect(bars(a)).toEqual(["crea Leche"]));
    });

    it("an example touched is a message of its own, and the bar's words stay", async () => {
      await A.sendTurn("hola de ejemplo");
      expect(a.state.conversationId).not.toBe(id);
      expect(bars(a)).toEqual(["crea Leche"]);
      expect((await t.kept(id)).map((x) => x.request)).toEqual(["hola"]);
    });

    it("another message waits after it, in the same conversation", async () => {
      a.holds = CHECK;
      void send("crea Leche");
      await until(() => expect(a.waiting).toBe(1));
      void send("crea Vino");
      a.arrive();
      await until(() => expect(requests(a)).toEqual(["hola", "crea Leche", "crea Vino"]));
      await until(() => expect(a.state.chatBusy).toBe(false));
      await agree();
      expect(await t.list()).toHaveLength(1);
    });

    it("if it cannot be asked, all he wrote is in the bar, in order", async () => {
      a.net = "down";
      a.holds = CHECK;
      void send("crea Leche");
      await until(() => expect(a.waiting).toBe(1));
      void send("crea Vino");
      a.arrive();
      await until(() => expect(bars(a)).toEqual(["crea Leche\ncrea Vino"]));
      expect(a.state).toMatchObject({ chatBusy: false, chatQueue: [] });
    });

    it("sent while Boni answers in another, or taken back and sent again, it is there once", async () => {
      await A.sendTurn("de otra");
      const other = a.state.conversationId;
      cut(a, "agent/turn", "lost");
      A.setDraftText("");
      await A.openConversation(id);
      await A.sendTurn("crea Pan");
      await A.sendTurn("crea Vino");
      a.net = "down";
      A = await reopened(a);
      await until(() => expect(a.state.conversationId).toBeNull());
      a.net = "up";
      await A.openConversation(other as string);
      const slow = A.sendTurn("lento va");
      await waits(1);
      A.newConversation();
      const words = a.state.chatDrafts.new?.text as string;
      expect(words).toContain("crea Pan\ncrea Vino");
      await send(words);
      A.unqueue(a.state.chatQueue[0]?.id as string);
      await send(a.state.chatDrafts[id]?.text as string);
      t.go();
      await slow;
      await until(() => expect(a.state).toMatchObject({ chatBusy: false, chatQueue: [] }));
      for (const x of ["crea Pan", "crea Vino"])
        expect(t.asked.filter((y) => y.includes(x))).toEqual([x]);
    });
  });

  it("the empty conversation of a first message, used for another, is not given to that one", async () => {
    A.newConversation();
    cut(a, MAKES, "lost");
    await A.sendTurn("crea Leche");
    a.net = "up";
    const empty = (await t.list()).find((c) => c.id !== id)?.id;
    await A.openConversation(empty);
    await A.sendTurn("crea Pan");
    A.newConversation();
    A.setDraftText("");
    await A.sendTurn("crea Vino");
    expect((await t.kept(empty)).map((x) => x.request)).toEqual(["crea Pan"]);
    expect((await t.kept(a.state.conversationId as string)).map((x) => x.request)).toEqual([
      "crea Vino",
    ]);
  });

  it("the first message changed after a restart leaves no empty conversation", async () => {
    A.newConversation();
    cut(a, MAKES, "lost");
    await A.sendTurn("crea Leche");
    a.net = "up";
    A = await reopened(a);
    await until(() => expect(bars(a)).toEqual(["crea Leche"]));
    A.setDraftText("crea Leche entera");
    await A.sendTurn("crea Leche entera");
    expect(await t.list()).toHaveLength(2);
    expect((await t.kept(a.state.conversationId as string)).map((x) => x.request)).toEqual([
      "crea Leche entera",
    ]);
  });

  it("what he wrote after it stays in the bar", async () => {
    cut(a, "agent/turn", "lost");
    await A.sendTurn("crea Leche");
    A.setDraftText("y también\ncrea Leche y pan");
    a.net = "up";
    A = await reopened(a);
    await until(() => expect(requests(a)).toEqual(["hola", "crea Leche"]));
    expect(bars(a)).toEqual(["y también\ncrea Leche y pan"]);
  });

  it("two messages of a conversation that could not be made are of one, and no empty one is left", async () => {
    A.newConversation();
    cut(a, MAKES, "lost");
    await A.sendTurn("crea Pan");
    await A.sendTurn("crea Leche");
    a.net = "up";
    for (const words of ["crea Pan", "crea Leche"])
      await A.retryTurn(a.state.chat.find((e) => e.request === words)?.id as string);
    const made = a.state.conversationId as string;
    expect((await t.kept(made)).map((x) => x.request)).toEqual(["crea Pan", "crea Leche"]);
    expect(await t.list()).toHaveLength(2);
  });

  it("his session closed as a message went, that is not in the bar once he is back if it arrived", async () => {
    cut(a, "agent/turn", "lost");
    await A.sendTurn("crea Leche");
    a.net = "over";
    await A.askTalk();
    await until(() => expect(a.state.chat).toEqual([]));
    a.back();
    await until(() => expect(requests(a)).toEqual(["hola", "crea Leche"]));
    await until(() => expect(bars(a)).toEqual([]));
  });
});
