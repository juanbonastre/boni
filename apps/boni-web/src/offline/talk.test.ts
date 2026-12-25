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
