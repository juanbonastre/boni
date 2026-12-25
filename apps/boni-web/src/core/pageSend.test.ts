/** A page's saves against a server that refuses a stale one (task 209): what reaches it, in the order things happen. */
import { PAGE_LIMITS, type PageBlock, type PageSpec } from "@boni/views";
import { describe, expect, it } from "vitest";
import type { Page } from "./agent.ts";
import type { PageSide } from "./pageMerge.ts";
import { pageSender } from "./pageSend.ts";
import {
  made,
  newPageWrite,
  type PagePatch,
  pageWrite,
  parseUnsent,
  type UnsentWrite,
} from "./unsent.ts";

const ID = "e_01jfx3k9w2m4n6p8q0r2s4t6v8";
const OTHER = "e_01jfx3m5c7d9f1g3h5j7k9m1n3";
const text = (id: string, t: string) => ({ id, type: "text", text: t }) as PageBlock;
const spec = (...blocks: PageBlock[]): PageSpec => ({ version: 1, blocks });
const texts = (p: { spec: PageSpec }) => p.spec.blocks.map((b) => (b as { text?: string }).text);
const first: Page = {
  id: ID,
  title: "Reunión de departamento",
  icon: "📝",
  parent: null,
  position: 1,
  spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios")),
  version: 1,
};

class Stale extends Error {
  constructor(readonly page: Page) {
    super("stale");
  }
}
class Refused extends Error {
  constructor(readonly status: number) {
    super(`http_${status}`);
  }
}
class Offline extends Error {}

/** The server, as `apps/server/src/pages.ts` answers a page's save; `lose`: it writes and the answer never comes. */
function serverOf(...pages: Page[]) {
  const s = {
    pages: new Map(pages.map((p) => [p.id, p])),
    lose: false,
    refuse: 0,
    /** It holds something the window cannot read: its refusal for being stale carries no page. */
    unreadable: false,
    saves: 0,
    /** Another window's save, made with no base. */
    write(id: string, patch: PagePatch) {
      const p = s.pages.get(id) as Page;
      s.pages.set(id, { ...p, ...patch, version: (p.version ?? 0) + 1 });
    },
    async update(id: string, body: PagePatch & { base?: number }): Promise<Page | null> {
      s.saves++;
      await Promise.resolve();
      if (s.refuse) throw new Refused(s.refuse);
      const p = s.pages.get(id) as Page;
      if (body.base !== undefined && body.base !== p.version) throw new Stale(p);
      const { base: _b, ...patch } = body;
      s.write(id, {
        ...patch,
        ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
      });
      if (s.lose) throw new Offline();
      return s.pages.get(id) as Page;
    },
  };
  return s;
}

/** This window: its kept writes, the open page, what waits for its pause, what it shows. */
function windowOf(server: ReturnType<typeof serverOf>, kept: UnsentWrite[] = [], known = [first]) {
  const w = {
    list: kept,
    open: null as PageSide | null,
    pending: null as PagePatch | null,
    held: {} as Readonly<Record<string, readonly unknown[]>>,
    merges: [] as boolean[],
    /** The list as the device was last given it. */
    kept: null as UnsentWrite[] | null,
    clock: 100,
  };
  let n = 0;
  const sender = pageSender({
    list: () => w.list,
    put: (l) => {
      w.list = l;
    },
    bases: new Map(known.map((p) => [p.id, p])),
    update: (id, body) => server.update(id, body),
    stale: (e) => (e instanceof Stale && !server.unreadable ? e.page : null),
    refused: (e) => (e instanceof Refused ? e.status : e instanceof Stale ? 409 : null),
    open: () => w.open,
    pending: () => w.pending,
    keep: () => {
      w.kept = structuredClone([...w.list]);
    },
    merged: (_id, page, changed) => {
      w.pending = null;
      if (w.open) w.open = page;
      w.merges.push(changed);
    },
    held: (h) => {
      w.held = h;
    },
    newId: () => `nuevo${++n}`,
    now: () => ++w.clock,
  });
  /** A change of the page saved (flushPage): kept, then sent. */
  const save = (patch: PagePatch, id = ID) => {
    sender.add(pageWrite(id, patch, ++w.clock));
    return sender.send(id).catch((e: unknown) => e);
  };
  return { w, sender, save };
}

describe("a page's saves, one at a time, each on the version the last left (task 209)", () => {
  it("a save the server took with its answer lost, then typed on: sent again with its text once", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.lose = true;
    expect(
      await save({
        spec: spec(text("k3j9x2aa", "Orden del día: actas"), text("p0q8w7bb", "Horarios")),
      }),
    ).toBeInstanceOf(Offline);
    server.lose = false;
    // Kept (no answer): typed on in the same block, its next save goes on the version it had.
    const typed = spec(
      text("k3j9x2aa", "Orden del día: actas y horarios"),
      text("p0q8w7bb", "Horarios"),
    );
    w.open = { title: first.title, icon: first.icon, spec: typed };
    await save({ spec: typed });
    expect(texts(server.pages.get(ID) as Page)).toEqual([
      "Orden del día: actas y horarios",
      "Horarios",
    ]);
    // Nothing of another window's in it: no notice.
    expect(w.merges).toEqual([false]);
    expect(w.list).toEqual([]);
  });

  it("a lost answer, more saves that never got there and the page changed elsewhere: its text once (task 267)", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    const typed = (t: string) => spec(...first.spec.blocks, text("n1n1n1n1", t));
    const send = (t: string) => {
      w.open = { title: first.title, icon: first.icon, spec: typed(t) };
      return save({ spec: w.open.spec });
    };
    server.lose = true;
    await send("Traer");
    server.lose = false;
    server.write(ID, { spec: spec(text("n1n1n1n1", "Traer"), ...first.spec.blocks) });
    const { update } = server;
    server.update = () => Promise.reject(new Offline());
    for (let i = 1; i < 8; i++) await send(`Traer${" las actas".slice(0, i)}`);
    server.update = update;
    await send("Traer las actas");
    expect([...texts(server.pages.get(ID) as Page)].sort()).toEqual([
      "Horarios",
      "Orden del día",
      "Traer las actas",
    ]);
  });

  it("the same across a start: the write kept on the device knows its unanswered save", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.lose = true;
    await save({
      spec: spec(text("k3j9x2aa", "Orden del día: actas"), text("p0q8w7bb", "Horarios")),
    });
    server.lose = false;
    // The window closed; the next start reads the device's list and sends it, typed on before closing.
    const kept = parseUnsent(JSON.stringify(w.list)).map((x) =>
      x.kind === "page"
        ? {
            ...x,
            patch: {
              spec: spec(
                text("k3j9x2aa", "Orden del día: actas y más"),
                text("p0q8w7bb", "Horarios"),
              ),
            },
          }
        : x,
    );
    const next = windowOf(server, kept, []);
    await next.sender.send(ID);
    expect(texts(server.pages.get(ID) as Page)).toEqual(["Orden del día: actas y más", "Horarios"]);
  });

  it("a resend queued behind a save that merges sends what the merge left, never the copy it took before", async () => {
    const server = serverOf(first);
    const { w, sender, save } = windowOf(server);
    // Another window wrote the second line.
    server.write(ID, {
      spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios: martes")),
    });
    const mine = spec(text("k3j9x2aa", "Orden del día (jueves)"), text("p0q8w7bb", "Horarios"));
    w.open = { title: first.title, icon: first.icon, spec: mine };
    // The save, and the minute's resend of what is kept, one behind the other.
    const saving = save({ spec: mine });
    const resend = sender.send(ID);
    await Promise.all([saving, resend]);
    expect(texts(server.pages.get(ID) as Page)).toEqual([
      "Orden del día (jueves)",
      "Horarios: martes",
    ]);
    expect(w.merges).toEqual([true]);
  });

  it("a name refused (by a 400 or a 429) stays kept and said not saved, and goes with the next change", async () => {
    for (const status of [400, 429]) {
      const server = serverOf(first);
      const { w, save } = windowOf(server);
      server.refuse = status;
      expect(await save({ title: "Acta del 12 de enero" })).toBeInstanceOf(Refused);
      expect(w.held).toEqual({ [ID]: [] });
      server.refuse = 0;
      await save({
        spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios: martes")),
      });
      const now = server.pages.get(ID) as Page;
      expect(now.title).toBe("Acta del 12 de enero");
      expect(texts(now)).toEqual(["Orden del día", "Horarios: martes"]);
      expect(w.held).toEqual({});
    }
  });

  it("a page not open, renamed from the list while its save merges: the name stays in the merge", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.write(ID, {
      spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios: martes")),
    });
    const saving = save({
      spec: spec(text("k3j9x2aa", "Orden del día (jueves)"), text("p0q8w7bb", "Horarios")),
    });
    // Typed in the list while it is in flight: waiting for its pause.
    w.pending = { title: "Reunión del jueves" };
    await saving;
    const now = server.pages.get(ID) as Page;
    expect(now.title).toBe("Reunión del jueves");
    expect(texts(now)).toEqual(["Orden del día (jueves)", "Horarios: martes"]);
  });

  it("two pages past a limit are each said not saved; one brought within it goes, the other stays said", async () => {
    const other: Page = { ...first, id: OTHER, title: "Viaje a Lisboa" };
    const server = serverOf(first, other);
    const { w, save } = windowOf(server, [], [first, other]);
    const long = "a".repeat(PAGE_LIMITS.text + 1);
    await save({ spec: spec(text("k3j9x2aa", long)) });
    await save({ spec: spec(text("q7w8e9r0", long)) }, OTHER);
    expect(Object.keys(w.held).sort()).toEqual([ID, OTHER].sort());
    await save({ spec: spec(text("k3j9x2aa", "corto")) });
    expect(Object.keys(w.held)).toEqual([OTHER]);
    expect(texts(server.pages.get(ID) as Page)).toEqual(["corto"]);
    expect(texts(server.pages.get(OTHER) as Page)).toEqual(["Orden del día", "Horarios"]);
  });

  it("a page past a limit, changed elsewhere meanwhile: brought within it, both windows' texts are saved", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    const mine = (t: string) => spec(text("k3j9x2aa", t), text("p0q8w7bb", "Horarios"));
    await save({ spec: mine("a".repeat(PAGE_LIMITS.text + 1)) });
    server.write(ID, {
      spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios: martes")),
    });
    expect([server.saves, Object.keys(w.held)]).toEqual([0, [ID]]);
    await save({ spec: mine("Orden del día (jueves)") });
    expect(texts(server.pages.get(ID) as Page)).toEqual([
      "Orden del día (jueves)",
      "Horarios: martes",
    ]);
    expect(w.held).toEqual({});
  });

  it("a write kept on the device with its base, sent at the next start, merges with what changed meanwhile", async () => {
    const server = serverOf(first);
    // Kept as the window closed (its save never left): made on version 1.
    const closing = windowOf(server);
    closing.sender.add(
      pageWrite(
        ID,
        { spec: spec(text("k3j9x2aa", "Orden del día (jueves)"), text("p0q8w7bb", "Horarios")) },
        5,
      ),
    );
    const device = JSON.stringify(closing.w.list);
    // Another window writes meanwhile; the next start has no copy of the page yet.
    server.write(ID, {
      spec: spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", "Horarios: martes")),
    });
    const next = windowOf(server, parseUnsent(device), []);
    await next.sender.send(ID);
    expect(texts(server.pages.get(ID) as Page)).toEqual([
      "Orden del día (jueves)",
      "Horarios: martes",
    ]);
  });

  it("typed while its save is in flight: the rest is kept made on the answer, and goes with no merge", async () => {
    const server = serverOf(first);
    const { w, sender, save } = windowOf(server);
    const saving = save({ title: "Acta" });
    sender.add(pageWrite(ID, { icon: "📄" }, 1_000));
    await saving;
    // Its base is what the server answered, with the marks of the saves answered gone.
    expect(w.list).toMatchObject([{ base: { version: 2, title: "Acta" } }]);
    expect(w.list[0]).not.toHaveProperty("sent");
    w.clock = 1_000;
    await sender.send(ID);
    expect(server.pages.get(ID)).toMatchObject({ title: "Acta", icon: "📄", version: 3 });
    expect(w.merges).toEqual([]);
    expect(w.list).toEqual([]);
  });

  it("a page gone from the server takes its kept write with it: nothing held, nothing sent again", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.refuse = 404;
    expect(await save({ title: "Acta" })).toBeInstanceOf(Refused);
    expect(w.list).toEqual([]);
    expect(w.held).toEqual({});
  });

  const lineOne = (t: string) => spec(text("k3j9x2aa", t), text("p0q8w7bb", "Horarios"));
  const lineTwo = (t: string) => spec(text("k3j9x2aa", "Orden del día"), text("p0q8w7bb", t));
  const shown = (s: PageSpec, title = first.title): PageSide => ({
    title,
    icon: first.icon,
    spec: s,
  });

  it("1: typed on a page whose copy never came, or kept with no base: joined with the server's, never made on a copy read later", async () => {
    // Kept by an app before task 209, or typed before any copy was here: it says no base.
    const bare = pageWrite(ID, { spec: lineOne("Orden del día (jueves)") }, 5);
    for (const typed of [false, true]) {
      const server = serverOf(first);
      server.write(ID, { spec: lineTwo("Horarios: martes") });
      const kept = typed ? [] : parseUnsent(JSON.stringify([bare]));
      const { w, sender } = windowOf(server, kept, []);
      if (typed) sender.add(bare);
      w.open = shown(lineOne("Orden del día (jueves)"));
      // The page is read before it goes: the write is still not made on that copy.
      sender.arrived(server.pages.get(ID) as Page);
      await sender.send(ID);
      const now = texts(server.pages.get(ID) as Page);
      expect(now).toContain("Orden del día (jueves)");
      expect(now).toContain("Horarios: martes");
      expect(w.list).toEqual([]);
    }
  });

  it("2: what another tab left on the device is joined with this one's screen, shown, sent once and gone", async () => {
    const server = serverOf(first);
    const there = windowOf(server);
    there.sender.add(pageWrite(ID, { spec: lineTwo("Horarios: martes") }, 5));
    const left = there.w.list[0] as UnsentWrite & { kind: "page" };
    const both = ["Orden del día (jueves)", "Horarios: martes"];
    // With a change of its own kept, on the same copy or on a newer one; and with only its screen.
    for (const mine of ["kept", "newer", "screen"]) {
      const s = serverOf(first);
      const { w, sender, save } = windowOf(s);
      w.open = shown(lineOne("Orden del día (jueves)"));
      if (mine === "kept") sender.add(pageWrite(ID, { spec: w.open.spec }, 6));
      else await save({ spec: w.open.spec });
      if (mine === "newer") sender.add(pageWrite(ID, { icon: "📄" }, 200));
      sender.adopt(left);
      expect(texts(w.open), mine).toEqual(both);
      expect(w.merges, mine).toEqual([true]);
      w.clock = 1_000;
      await sender.send(ID);
      expect(texts(s.pages.get(ID) as Page), mine).toEqual(both);
      expect(w.list, mine).toEqual([]);
      const saves = s.saves;
      await sender.send(ID);
      expect(s.saves, mine).toBe(saves);
    }
  });

  it("3: its save was taken with the answer lost, and another device renamed the page since: the name stays, the text is there once", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.lose = true;
    await save({ spec: lineOne("Orden del día: actas") });
    server.lose = false;
    server.write(ID, { title: "Reunión del jueves" });
    const typed = lineOne("Orden del día: actas y horarios");
    w.open = shown(typed);
    await save({ spec: typed });
    const now = server.pages.get(ID) as Page;
    expect(now.title).toBe("Reunión del jueves");
    expect(texts(now)).toEqual(["Orden del día: actas y horarios", "Horarios"]);
    expect(w.open.title).toBe("Reunión del jueves");
  });

  it("3: its save was taken with the answer lost and nothing typed since: sent again as it is, on the version it made, for an answer to take it off the device", async () => {
    const server = serverOf(first);
    const { w, sender, save } = windowOf(server);
    server.lose = true;
    await save({ spec: lineOne("Orden del día: actas") });
    server.lose = false;
    await sender.send(ID);
    expect(texts(server.pages.get(ID) as Page)).toEqual(["Orden del día: actas", "Horarios"]);
    expect(server.pages.get(ID)?.version).toBe(3);
    expect(w.list).toEqual([]);
    expect(w.merges).toEqual([false]);
  });

  it("4: a text the phone's worker sent is known when typed on: once in the page, and nothing held", async () => {
    for (const changed of [false, true]) {
      const server = serverOf(first);
      const { w, sender, save } = windowOf(server);
      server.refuse = 403;
      await save({ spec: lineOne("Orden del día: actas") });
      expect(w.held).toEqual({ [ID]: [] });
      server.refuse = 0;
      // The worker sent it with the page hidden, and took it out of the device's list; or something was typed after.
      server.write(ID, { spec: lineOne("Orden del día: actas") });
      if (changed) sender.add(pageWrite(ID, { icon: "📄" }, 1_000));
      else w.list = [];
      sender.sentFor(ID, { spec: lineOne("Orden del día: actas") });
      if (!changed) expect(w.held).toEqual({});
      const typed = lineOne("Orden del día: actas y horarios");
      w.clock = 1_000;
      w.open = { ...shown(typed), icon: changed ? "📄" : first.icon };
      await save({ spec: typed });
      expect(texts(server.pages.get(ID) as Page)).toEqual([
        "Orden del día: actas y horarios",
        "Horarios",
      ]);
      expect(w.held).toEqual({});
      expect(w.merges).toEqual([false]);
    }
  });

  it("8: brought back within its limit with no connection, it is no longer said over it", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    await save({ spec: lineOne("a".repeat(PAGE_LIMITS.text + 1)) });
    expect(w.held[ID]).toMatchObject([{ limit: "text", block: "k3j9x2aa" }]);
    server.lose = true;
    expect(await save({ spec: lineOne("corto") })).toBeInstanceOf(Offline);
    expect(w.held).toEqual({});
    expect(w.list).toHaveLength(1);
  });

  it("9: a page said not saved and gone from the server is said no more", async () => {
    const server = serverOf(first);
    const { w, sender, save } = windowOf(server);
    server.refuse = 403;
    await save({ title: "Acta" });
    expect(w.held).toEqual({ [ID]: [] });
    server.refuse = 404;
    expect(await sender.send(ID).catch((e: unknown) => e)).toBeInstanceOf(Refused);
    expect(w.held).toEqual({});
    expect(w.list).toEqual([]);
  });

  it("problem 545 · a page the server says is too large is held with its text, not sent again until it changes, and said until it goes in", async () => {
    const server = serverOf(first);
    const { w, sender, save } = windowOf(server);
    server.refuse = 413;
    expect(await save({ spec: lineOne("enorme") })).toBeInstanceOf(Refused);
    expect(w.held[ID]).toMatchObject([{ limit: "size", max: PAGE_LIMITS.size }]);
    // The minute's turn: nothing goes, nothing is lost.
    for (let i = 0; i < 3; i++) expect(await sender.send(ID)).toBeNull();
    expect(server.saves).toBe(1);
    expect(w.list).toMatchObject([{ patch: { spec: lineOne("enorme") } }]);
    // Changed and still too large: asked once more, still said.
    await save({ spec: lineOne("enorme aún") });
    expect(server.saves).toBe(2);
    expect(w.held[ID]).toMatchObject([{ limit: "size" }]);
    server.refuse = 0;
    await save({ spec: lineOne("corto") });
    expect(texts(server.pages.get(ID) as Page)).toEqual(["corto", "Horarios"]);
    expect(w.held).toEqual({});
    expect(w.list).toEqual([]);
  });

  it("10: a space typed at the end of the name does not undo another device's rename", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.write(ID, { title: "Reunión del jueves" });
    w.open = shown(first.spec, `${first.title} `);
    await save({ title: `${first.title} ` });
    expect(server.pages.get(ID)?.title).toBe("Reunión del jueves");
    expect(w.open.title).toBe("Reunión del jueves");
  });

  it("D-65 · task 320 · refused as stale, what is kept is on the device before it is sent again", async () => {
    const server = serverOf(first);
    const { w, sender } = windowOf(server);
    server.write(ID, { title: "De otro" });
    sender.add(pageWrite(ID, { icon: "🍞" }, ++w.clock));
    const saves: unknown[] = [];
    const update = server.update;
    server.update = (id, body) => {
      saves.push(w.kept && w.kept.map((x) => x.kind === "page" && x.patch.icon));
      return update(id, body);
    };
    await sender.send(ID);
    expect(saves).toEqual([null, ["🍞"]]);
  });

  it("11: stale against a page this version cannot read: held, with every block still there", async () => {
    const server = serverOf(first);
    const { w, save } = windowOf(server);
    server.write(ID, { icon: "📄" });
    server.unreadable = true;
    w.open = shown(lineOne("Orden del día: actas"));
    expect(await save({ spec: w.open.spec })).toBeInstanceOf(Stale);
    expect(w.held).toEqual({ [ID]: [] });
    expect(texts(w.open)).toEqual(["Orden del día: actas", "Horarios"]);
    expect(w.list).toMatchObject([{ patch: { spec: w.open.spec }, base: { version: 1 } }]);
    expect(texts(server.pages.get(ID) as Page)).toEqual(["Orden del día", "Horarios"]);
  });

  it("12: a new page whose create was not answered, written elsewhere meanwhile: both texts", async () => {
    const empty: Page = { ...first, title: "", icon: "", spec: spec(), version: 1 };
    const server = serverOf(empty);
    const { w, sender } = windowOf(server, [newPageWrite(ID, null, 1)], []);
    w.open = { title: "Acta", icon: "", spec: spec(text("a1a1a1a1", "Escrito aquí")) };
    sender.add(pageWrite(ID, { title: "Acta", spec: w.open.spec }, 2));
    server.write(ID, { spec: spec(text("b2b2b2b2", "Escrito en el móvil")) });
    // Asked again, the create answers the page as it is by now.
    w.list = made(w.list, ID);
    sender.arrived(server.pages.get(ID) as Page);
    await sender.send(ID);
    const now = server.pages.get(ID) as Page;
    expect(now.title).toBe("Acta");
    expect([...texts(now)].sort()).toEqual(["Escrito aquí", "Escrito en el móvil"]);
    expect(texts({ spec: w.open.spec })).toEqual(texts(now));
  });
});
