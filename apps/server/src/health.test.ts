// What of Boni's own stops working is told once, and once more when it works again (task 208, A-53; health.ts): one
// notice per failure and never one per try, none for a cut that passes, and words that say what to do. Each source is
// the real one (the mailbox over IMAP, the calendars, the models' calls, the copies, the phone's notices) with the
// other end invented here; the clock is the test's.
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer as createHttp } from "node:http";
import { type AddressInfo, createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ModelProvider, ProviderError } from "@boni/agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type External, saveExternals } from "./account.ts";
import { AgentHost } from "./agent.ts";
import { addUser, login, tokenHash } from "./auth.ts";
import { backupCode, startBackups } from "./backups.ts";
import { type Db, openDb } from "./db.ts";
import { Feeds, feedCode, makeFetcher } from "./feeds.ts";
import { AT_ONCE, forgetGone, HEALTH, recheckCalendars, type Thing, watched } from "./health.ts";
import { backText, downText, type HealthKind, type Said } from "./healthWords.ts";
import { makeApp } from "./http.ts";
import { Mails } from "./mail.ts";
import { AccountModels } from "./models.ts";
import { noteDisk, resetSlowness } from "./perf.ts";
import { Push, REFUSED_WAITS } from "./reminders.ts";
import { deviceKeys } from "./webpush.test-util.ts";

// A provider that refuses is asked again at once here (A-53).
Object.assign(HEALTH, { askAgainMs: 1 });

const PASSWORD = "una contraseña larga de ejemplo";
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 4 December 2026, 10:05 in Madrid. */
const START = Date.UTC(2026, 11, 4, 9, 5);
const key = randomBytes(32);

let dir: string;
let db: Db;
let now: number;
let host: AgentHost;
let log: string[];
let phone: string[];
let desktop: string[];
const closing: (() => unknown)[] = [];

/** The server as it starts: a host on the same data, its phone and its desktop app connected. */
function open(o: { desktop?: boolean } = {}): AgentHost {
  host = new AgentHost({ dataDir: dir, providers: null, now: () => now, tz: "Europe/Madrid" });
  host.pushNotice = (_a, text) => phone.push(text);
  if (o.desktop !== false) listen();
  return host;
}
const listen = () =>
  host.subscribe(
    1,
    (event, data) => event === "notify" && desktop.push((data as { text: string }).text),
  );

beforeEach(() => {
  resetSlowness();
  dir = mkdtempSync(join(tmpdir(), "boni-health-"));
  db = openDb(join(dir, "system.db"));
  addUser(db, "elena", PASSWORD);
  now = START;
  log = [];
  phone = [];
  desktop = [];
  for (const k of ["log", "warn", "error"] as const)
    vi.spyOn(console, k).mockImplementation((...a: unknown[]) => {
      log.push(a.map(String).join(" "));
    });
  open().store(1);
});
afterEach(async () => {
  for (const f of closing.splice(0).reverse()) await f();
  host.close();
  db.close();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** `t`, whose cause was asked about twice already: told at its first failure here. */
const sure = <T extends object>(t: T) => ({ ...t, twice: true });

const health = () => log.filter((l) => l.startsWith("health "));

/** An empty mailbox whose server takes the password, refuses it (`NO`…) or is down. */
async function mailbox() {
  const state = { login: "OK", up: true };
  const server = createServer((s) => {
    if (!state.up) return s.destroy();
    s.on("error", () => {});
    s.write("* OK ready\r\n");
    let buf = "";
    s.on("data", (d) => {
      buf += d.toString("latin1");
      for (let i = buf.indexOf("\r\n"); i >= 0; i = buf.indexOf("\r\n")) {
        const [tag, ...rest] = buf.slice(0, i).split(" ");
        buf = buf.slice(i + 2);
        const cmd = rest.join(" ");
        if (cmd.startsWith("LOGIN")) s.write(`${tag} ${state.login}\r\n`);
        else if (cmd.startsWith("EXAMINE"))
          s.write(`* 0 EXISTS\r\n* OK [UIDVALIDITY 7] x\r\n${tag} OK\r\n`);
        else if (cmd.startsWith("UID SEARCH")) s.write(`* SEARCH\r\n${tag} OK\r\n`);
        else s.write(`${tag} OK\r\n`);
      }
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  closing.push(() => new Promise((r) => server.close(r)));
  const port = (server.address() as AddressInfo).port;
  const make = () =>
    new Mails({
      db,
      key,
      host,
      now: () => now,
      connect: () => new Socket().connect(port, "127.0.0.1"),
    });
  let mails = make();
  await mails.save(1, { host: "imap.example.com", user: "elena@example.com", password: "ejemplo" });
  return {
    state,
    get mails() {
      return mails;
    },
    /** The server stops and starts again on the same data. */
    restart() {
      host.close();
      open();
      mails = make();
    },
    /** The checks of `ms`, one every five minutes. */
    async during(ms: number) {
      for (const until = now + ms; now < until; ) {
        now += 5 * MIN;
        await mails.check(1);
        host.health.tick(1);
      }
    },
  };
}

describe("A-53 · what stops working is told once, and once more when it works again", () => {
  it("the mailbox refuses the password: told at the second check, with what to do, once in 17 days and a restart; and once when it is back", async () => {
    const m = await mailbox();
    await m.mails.check(1);
    expect(phone).toEqual([]);
    m.state.login = "NO [AUTHENTICATIONFAILED] Invalid credentials (Failure)";
    now += 5 * MIN;
    await m.mails.check(1);
    // Asked again at once by his hand, it is not sure yet.
    now += MIN;
    await m.mails.check(1);
    expect(phone).toEqual([]);
    now += 4 * MIN;
    await m.mails.check(1);
    expect(phone).toEqual([
      "Ha dejado de funcionar: tu correo, desde el 4 de diciembre a las 10:10. El servidor de correo no acepta el usuario o la contraseña; pasa, por ejemplo, al cambiar la contraseña de la cuenta. Crea una contraseña de aplicación nueva en tu cuenta de correo y ponla en Ajustes → Correo.",
    ]);
    expect(desktop).toEqual(phone);
    expect(health()).toEqual([
      "health 1: mail is failing (auth)",
      "health 1: told: mail stopped working (auth)",
    ]);
    await m.during(6 * HOUR);
    m.restart();
    now += 17 * DAY;
    await m.during(HOUR);
    expect(phone).toHaveLength(1);
    expect(desktop).toHaveLength(1);
    m.state.login = "OK";
    await m.during(2 * HOUR);
    expect(phone.slice(1)).toEqual([
      "Vuelve a funcionar: tu correo. Fallaba desde el 4 de diciembre a las 10:10. El correo que llegó mientras tanto está entrando ahora.",
    ]);
    expect(desktop).toEqual(phone);
    expect(health().at(-1)).toMatch(/^health 1: mail works again, after \d+ min$/);
    // Nothing of the mailbox, its address or its server in the log.
    expect(health().join()).not.toMatch(/example|elena/);
  });

  it("a server that is down for 40 minutes tells nothing; one that stays down is told after an hour, once", async () => {
    const m = await mailbox();
    m.state.up = false;
    await m.during(40 * MIN);
    m.state.up = true;
    await m.during(HOUR);
    expect([phone, desktop]).toEqual([[], []]);
    m.state.up = false;
    await m.during(HOUR);
    expect(phone).toEqual([]);
    await m.during(DAY);
    expect(phone).toHaveLength(1);
    expect(phone[0]).toMatch(
      /^Ha dejado de funcionar: tu correo, desde el .+? a las \d\d:\d\d\. El servidor de correo no responde\./,
    );
    m.state.up = true;
    await m.during(10 * MIN);
    expect(phone).toHaveLength(2);
  });

  it("a login refused for now (too many connections) is not a wrong password: nothing is told", async () => {
    const m = await mailbox();
    for (const login of [
      "NO [ALERT] Too many simultaneous connections. (Failure)",
      "NO [UNAVAILABLE] Temporary authentication failure",
    ]) {
      m.state.login = login;
      await m.during(10 * MIN);
      expect(m.mails.state(1).lastError).toBe("protocol");
    }
    m.state.login = "OK";
    await m.during(5 * MIN);
    expect(phone).toEqual([]);
  });

  it("what he turns off or removes is no failure and no return", async () => {
    const m = await mailbox();
    m.state.login = "NO";
    await m.during(10 * MIN);
    expect(phone).toHaveLength(1);
    await m.mails.save(1, { on: false });
    expect(host.health.failing(1)).toEqual({});
    m.state.login = "OK";
    await m.mails.save(1, { on: true });
    await m.during(HOUR);
    expect(phone).toHaveLength(1);
  });

  it("what comes and goes makes no stream: after its return is told, it has to last to be told again", () => {
    const h = host.health;
    const thing = { key: "mail", kind: "mail" as const };
    for (let i = 0; i < 60; i++) {
      h.failed(1, thing, "auth");
      now += 4 * MIN;
      h.failed(1, thing, "auth");
      now += MIN;
      h.works(1, thing.key);
      now += MIN;
    }
    expect(phone).toHaveLength(2);
    // A network that fails an hour in every two: once, not each time.
    now += DAY;
    phone = [];
    for (let i = 0; i < 3; i++) {
      for (let k = 0; k <= 13; k++, now += 5 * MIN) h.failed(1, thing, "network");
      h.works(1, thing.key);
      now += 50 * MIN;
    }
    expect(phone).toHaveLength(2);
  });

  it("two failures hours apart, with nothing tried between, are not one that lasts", () => {
    const thing = { key: "models:openrouter", kind: "models" as const, name: "openrouter" };
    host.health.failed(1, thing, "network");
    now += 12 * HOUR;
    host.health.failed(1, thing, "network");
    expect(phone).toEqual([]);
    now += HOUR;
    host.health.failed(1, thing, "network");
    expect(phone).toHaveLength(1);
  });

  it("one cut of the network that takes down several things is one notice, and one when they are back", async () => {
    const m = await mailbox();
    const cal = { key: "calendar:ext-a", kind: "calendar" as const, name: "Festivos de ejemplo" };
    const late = { key: "calendar:ext-b", kind: "calendar" as const, name: "Trabajo de ejemplo" };
    m.state.up = false;
    for (let i = 0; i < 14; i++) {
      await m.during(5 * MIN);
      if (i % 2) host.health.failed(1, cal, "network");
    }
    expect(phone).toEqual([
      "Boni no consigue conectarse desde el 4 de diciembre a las 10:10. No funciona: tu correo y el calendario «Festivos de ejemplo». Mira si el servidor tiene internet; Boni sigue probando y te avisa cuando vuelva.",
    ]);
    // One asked for only later falls in the same cut: neither its failure nor its return is told.
    for (let i = 0; i < 14; i++, now += 5 * MIN) {
      host.health.failed(1, late, "timeout");
      await m.mails.check(1);
    }
    expect(phone).toHaveLength(1);
    m.state.up = true;
    await m.during(5 * MIN);
    host.health.works(1, cal.key);
    expect(phone).toHaveLength(1);
    host.health.works(1, late.key);
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(
      /^Vuelve a funcionar: tu correo y el calendario «Festivos de ejemplo»\./,
    );
  });

  it("when part of it does not come back, the return of the rest is told an hour later and says what still fails", () => {
    const h = host.health;
    const a = { key: "mail", kind: "mail" as const };
    const b = { key: "calendar:ext-a", kind: "calendar" as const, name: "Festivos de ejemplo" };
    for (let k = 0; k <= 12; k++, now += 5 * MIN) {
      h.failed(1, b, "network");
      h.failed(1, a, "network");
    }
    expect(phone).toHaveLength(1);
    h.works(1, a.key);
    now += 50 * MIN;
    h.tick(1);
    expect(phone).toHaveLength(1);
    h.failed(1, b, "network");
    now += 10 * MIN;
    h.tick(1);
    h.tick(1);
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(/Sigue sin funcionar: el calendario «Festivos de ejemplo»\.$/);
    h.works(1, b.key);
    expect(phone).toHaveLength(3);
  });
});

describe("what changes while it fails", () => {
  const mail = { key: "mail", kind: "mail" as const };
  const cal = { key: "calendar:ext-a", kind: "calendar" as const, name: "Festivos de ejemplo" };
  /** `f` every five minutes for `ms`. */
  const every = (ms: number, f: () => void) => {
    for (const until = now + ms; now < until; now += 5 * MIN) f();
  };

  it("a server that was down and comes back refusing the password: told again, once, with what to do now", () => {
    const h = host.health;
    every(2 * HOUR, () => h.failed(1, mail, "network"));
    expect(phone).toHaveLength(1);
    every(HOUR, () => h.failed(1, mail, "auth"));
    // It comes and goes between the two: neither is told again.
    every(HOUR, () => h.failed(1, mail, "network"));
    every(HOUR, () => h.failed(1, mail, "auth"));
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(/Crea una contraseña de aplicación nueva/);
    expect(health()).toContain("health 1: mail is failing now for another reason (auth)");
    h.works(1, mail.key);
    expect(phone).toHaveLength(3);
  });

  it("a calendar that fails while the mail server is down is told by itself when something else outside answers: it is not the same cut", () => {
    const h = host.health;
    every(90 * MIN, () => h.failed(1, mail, "network"));
    expect(phone).toHaveLength(1);
    h.works(1, "models:openrouter");
    now += MIN;
    every(70 * MIN, () => h.failed(1, cal, "timeout"));
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(/^Ha dejado de funcionar: el calendario/);
  });

  it("what seemed part of a cut and stays down an hour after something outside answers is told by itself", () => {
    const h = host.health;
    const both = () => {
      h.failed(1, mail, "network");
      h.failed(1, cal, "network");
    };
    every(90 * MIN, () => h.failed(1, mail, "network"));
    every(70 * MIN, both);
    expect(phone).toHaveLength(1);
    h.works(1, "models:openrouter");
    every(50 * MIN, both);
    expect(phone).toHaveLength(1);
    every(20 * MIN, both);
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(/^Ha dejado de funcionar: el calendario/);
    every(3 * HOUR, both);
    expect(phone).toHaveLength(2);
  });

  it("one slow answer while the mail server is down is not told as part of it", () => {
    const h = host.health;
    every(50 * MIN, () => h.failed(1, mail, "network"));
    h.failed(1, { key: "models:openrouter", kind: "models", name: "openrouter" }, "timeout");
    every(20 * MIN, () => h.failed(1, mail, "network"));
    expect(phone).toEqual([expect.stringMatching(/^Ha dejado de funcionar: tu correo, desde/)]);
  });

  it("a desktop that heard the first cause and not the second hears that it works again", () => {
    const h = host.health;
    every(90 * MIN, () => h.failed(1, mail, "network"));
    host.close();
    open({ desktop: false });
    host.health.failed(1, sure(mail), "auth");
    host.health.works(1, mail.key);
    listen();
    host.health.tick(1);
    expect(phone).toHaveLength(3);
    expect(desktop).toEqual([phone[0], phone[2]]);
  });

  it("a desktop that connects when part of the cut is over hears only what still fails, and only that return", () => {
    host.close();
    open({ desktop: false });
    const h = host.health;
    every(70 * MIN, () => {
      h.failed(1, mail, "network");
      h.failed(1, cal, "network");
    });
    h.works(1, mail.key);
    every(70 * MIN, () => {
      h.failed(1, cal, "network");
      h.tick(1);
    });
    expect(phone).toHaveLength(2);
    listen();
    h.tick(1);
    expect(desktop).toEqual([expect.stringMatching(/^Ha dejado de funcionar: el calendario/)]);
    // It was said to fail still: not told again as something new.
    every(3 * HOUR, () => h.failed(1, cal, "network"));
    expect(phone).toHaveLength(2);
    h.works(1, cal.key);
    expect(desktop[1]).toMatch(/^Vuelve a funcionar: el calendario/);
    expect([phone, desktop].map((x) => x.length)).toEqual([3, 2]);
  });

  it("what nobody has tried since the cut ended is not said to fail still", () => {
    const h = host.health;
    const models = { key: "models:openrouter", kind: "models" as const, name: "openrouter" };
    every(70 * MIN, () => {
      h.failed(1, mail, "network");
      h.failed(1, models, "network");
    });
    h.works(1, mail.key);
    now += HOUR;
    h.tick(1);
    expect(phone[1]).toMatch(/^Vuelve a funcionar: tu correo\./);
    expect(phone[1]).not.toMatch(/Sigue sin funcionar/);
  });

  it("turned off before the desktop heard that it failed: it does not hear it later", () => {
    host.close();
    open({ desktop: false });
    host.health.failed(1, sure(mail), "auth");
    host.health.drop(1, mail.key);
    listen();
    host.health.tick(1);
    expect(desktop).toEqual([]);
  });

  it("the phone taken away and an automation turned off are forgotten; what is still there is not", () => {
    const h = host.health;
    h.failed(1, { key: "push", kind: "push" }, "push-refused");
    h.failed(1, { key: "automation:a:hora", kind: "automation", name: "Una" }, "failed", true);
    h.failed(1, { key: "automation:b:hora", kind: "automation", name: "Otra" }, "failed", true);
    forgetGone(h, 1, { phone: () => false, automation: (id) => id === "b" });
    expect(Object.keys(h.failing(1))).toEqual(["automation:b:hora"]);
  });

  it("a failure that cannot be kept (the disk is full) is told all the same, and never fails what tells it", () => {
    const s = host.store(1);
    vi.spyOn(s, "setSetting").mockImplementation(() => {
      throw new Error("disk full");
    });
    host.health.failed(1, { key: "copies", kind: "copies" }, "disk-full");
    expect(phone).toHaveLength(1);
    vi.spyOn(host, "store").mockImplementation(() => {
      throw new Error("ejemplo");
    });
    expect(() => host.health.works(1, "copies")).not.toThrow();
  });

  it("a provider told as down and never called again explains no later failure", () => {
    const h = host.health;
    const models = { key: "models:openrouter", kind: "models" as const, name: "openrouter" };
    h.failed(1, sure(models), "bad-key");
    expect(h.explains(1, "model-bad-key-account")).toBe(true);
    now += HOUR;
    expect(h.explains(1, "model-bad-key-account")).toBe(false);
  });
});

describe("a notice reaches the phone and the desktop, each once", () => {
  const thing = { key: "mail", kind: "mail" as const };

  it("a desktop that is off hears it when it connects, also after a restart; a phone that cannot be reached is tried again", async () => {
    host.close();
    open({ desktop: false });
    let up = false;
    const tries: string[] = [];
    const reach = () => {
      host.pushNotice = async (_a, text) => {
        tries.push(text);
        if (up) phone.push(text);
        return up;
      };
    };
    reach();
    host.health.failed(1, sure(thing), "auth");
    await vi.waitFor(() => expect(tries).toHaveLength(1));
    now += MIN;
    host.health.tick(1);
    expect(tries).toHaveLength(1);
    host.close();
    open({ desktop: false });
    reach();
    up = true;
    now += HEALTH.retryMs;
    host.health.tick(1);
    await vi.waitFor(() => expect(phone).toHaveLength(1));
    listen();
    host.health.tick(1);
    host.health.tick(1);
    expect(desktop).toEqual(phone);
    now += HOUR;
    host.health.tick(1);
    expect(tries).toHaveLength(2);
  });

  it("a device that never heard of the failure does not hear of its return", () => {
    host.close();
    open({ desktop: false });
    host.health.failed(1, sure(thing), "auth");
    now += HOUR;
    host.health.works(1, thing.key);
    expect(phone).toHaveLength(2);
    listen();
    host.health.tick(1);
    expect(desktop).toEqual([]);
  });
});

describe("what tells it", () => {
  it("an external calendar whose address is no longer good: tried again by the server, told after an hour by its name, and back once he changes it; one he removed is forgotten", async () => {
    let status = 200;
    const web = createHttp((_req, res) =>
      res.writeHead(status).end(status === 200 ? "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" : "no"),
    );
    await new Promise<void>((r) => web.listen(0, "127.0.0.1", () => r()));
    closing.push(() => new Promise((r) => web.close(r)));
    const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/privado.ics`;
    const feeds = new Feeds(makeFetcher({ allowPrivate: true }));
    const app = makeApp({ db, key, feeds, agent: host });
    closing.push(() => app.close());
    const cal: External = { id: "ext-a", name: "Festivos de ejemplo", url, color: "#112233" };
    saveExternals(db, key, 1, [cal]);
    await feeds.get(1, cal.id, url, true);
    expect(host.health.failing(1)).toEqual({});
    status = 404;
    await expect(feeds.get(1, cal.id, url, true)).rejects.toThrow();
    for (let i = 0; i < 6; i++) {
      now += 10 * MIN;
      recheckCalendars(host.health, feeds, 1, [cal]);
      await vi.waitFor(() => expect(host.health.failing(1)["calendar:ext-a"]?.last).toBe(now));
    }
    expect(phone).toEqual([
      "Ha dejado de funcionar: el calendario «Festivos de ejemplo», desde el 4 de diciembre a las 10:05. Su dirección ya no da el calendario. Copia la dirección nueva donde lo tengas y cámbiala en Boni Calendar, en Ajustes → Calendarios externos.",
    ]);
    // Its address is a secret: never in the log.
    expect(health().join()).not.toMatch(/privado|Festivos/);
    status = 200;
    recheckCalendars(host.health, feeds, 1, [cal]);
    await vi.waitFor(() => expect(phone).toHaveLength(2));
    // One that is not among his calendars (being tried, or removed) is not told about.
    status = 404;
    await expect(feeds.get(1, "ext-otro", url, true)).rejects.toThrow();
    expect(host.health.failing(1)).toEqual({});
    await expect(feeds.get(1, cal.id, url, true)).rejects.toThrow();
    recheckCalendars(host.health, feeds, 1, []);
    expect(host.health.failing(1)).toEqual({});
  });

  it("why a download failed is a fixed code", async () => {
    const code = (f: () => Promise<unknown>) => f().then(() => null, feedCode);
    expect(await code(() => makeFetcher()("http://127.0.0.1/a.ics"))).toBe("not-public");
    expect(await code(() => makeFetcher({ allowPrivate: true })("http://127.0.0.1:1/a.ics"))).toBe(
      "network",
    );
    expect(feedCode(new Error("una frase de fuera"))).toBe("failed");
  });

  /** A provider that fails with `code`, or answers. */
  const provider = (say: { code: string | null }): ModelProvider => ({
    id: "openrouter",
    privacy: "external-api",
    complete: async (req, o) => {
      if (o?.signal?.aborted) throw new ProviderError("aborted");
      if (say.code) throw new ProviderError(say.code);
      return { json: {}, usage: { input: 1, output: 1 }, model: req.role };
    },
  });
  const req = { role: "reader" as const, system: "", input: "", schema: {}, maxTokens: 1 };

  it("the models: a key refused is told once for all of them, whose key it is said; one model withdrawn is that model's; a bad answer, a stop and a rate limit that passes tell nothing", async () => {
    const say = { code: null as string | null };
    const on = (model: string, server = false) =>
      watched(host.health, 1, provider(say), { connection: "openrouter", model, server });
    const a = on("ejemplo/lector");
    const b = on("ejemplo/planificador");
    const call = (p: ModelProvider, signal?: AbortSignal) =>
      p.complete(req, signal ? { signal } : undefined).catch(() => {});
    for (const code of ["not-json", "max-tokens", "refusal", "bad-option", "rate-limit"]) {
      say.code = code;
      await call(a);
    }
    await call(a, AbortSignal.abort());
    say.code = null;
    await call(a);
    expect([phone, host.health.failing(1)]).toEqual([[], {}]);
    say.code = "bad-key";
    for (let i = 0; i < 5; i++) {
      await call(a);
      await call(b);
    }
    expect(phone).toEqual([
      "Ha dejado de funcionar: los modelos de OpenRouter, desde el 4 de diciembre a las 10:05. No acepta tu clave. Crea una nueva en su web y ponla en Ajustes → Modelos.",
    ]);
    say.code = null;
    await call(b);
    expect(phone).toHaveLength(2);
    // One model gone, the others of its provider still answering: no «works again» until it does.
    phone = [];
    say.code = "no-model";
    await call(a);
    say.code = null;
    await call(b);
    await call(b);
    expect(phone).toEqual([
      expect.stringMatching(/^Ha dejado de funcionar: el modelo ejemplo\/lector, desde /),
    ]);
    // Its own time limit is a provider that does not answer; his «Parar» is not.
    const late = AbortSignal.timeout(1);
    await new Promise((r) => late.addEventListener("abort", r));
    await call(on("x"), late);
    expect(host.health.failing(1)["models:openrouter"]?.code).toBe("timeout");
  });

  it("«Modelos» watches the account's calls and the month's budget: spent, told once; raised, told once", async () => {
    const say = { code: "no-credit" as string | null };
    const models = new AccountModels({
      db,
      key,
      host,
      defaults: { reader: { connection: "openrouter", model: "ejemplo/lector" } },
      serverKeys: { openrouter: "sk-ejemplo" },
      now: () => now,
      makeProvider: () => provider(say),
    });
    const p = models.stepProvider(1, "reading", null);
    if ("refused" in p) throw new Error(p.refused);
    await expect(p.provider.complete(req)).rejects.toMatchObject({ code: "no-credit" });
    expect(phone).toHaveLength(1);
    expect(host.health.explains(1, "model-no-credit-server")).toBe(true);
    expect(host.health.explains(1, "budget")).toBe(false);
    phone = [];
    const budget = (monthlyEur: number) => {
      const c = models.config(1);
      models.saveConfig(1, { ...c, budget: { ...c.budget, monthlyEur } });
      now += MIN;
    };
    budget(1);
    host.store(1).journal.modelCall({
      run: "r_ejemplo",
      role: "reader",
      provider: "openrouter",
      model: "ejemplo/lector",
      promptHash: "x",
      request: {},
      response: {},
      usage: { input: 1, output: 1, cost: 50 },
      at: now,
    });
    now += MIN;
    // A «Probar» asks and tells nothing.
    expect(models.overBudget(1, { dry: true })).toBe(true);
    const spent = () => phone.filter((t) => t.includes("lo que Boni hace solo con modelos"));
    expect(spent()).toEqual([]);
    for (let i = 0; i < 3; i++, now += MIN) expect(models.overBudget(1)).toBe(true);
    expect(spent()).toEqual([expect.stringMatching(/Súbelo en Ajustes → Modelos/)]);
    expect(host.health.explains(1, "budget")).toBe(true);
    budget(500);
    expect(models.overBudget(1)).toBe(false);
    expect(spent()).toHaveLength(2);
    await models.idle();
  });

  it("the day's copy: one that fails is tried again in an hour, and told then; a full disk, at once", () => {
    vi.useFakeTimers({ now });
    try {
      let broken: Error | null = new Error("ejemplo");
      const real = db.exec.bind(db);
      vi.spyOn(db, "exec").mockImplementation((sql: string) => {
        if (broken) throw broken;
        return real(sql);
      });
      const codes: (string | null)[] = [];
      const stop = startBackups(db, join(dir, "backups"), 3, undefined, (code) => {
        now = Date.now();
        codes.push(code);
        host.health.report(1, { key: "copies", kind: "copies" }, code);
      });
      closing.push(stop);
      expect([codes, phone]).toEqual([["failed"], []]);
      vi.advanceTimersByTime(66 * MIN);
      expect(codes).toEqual(["failed", "failed"]);
      expect(phone).toEqual([expect.stringMatching(/^Ha dejado de funcionar: la copia diaria/)]);
      broken = null;
      vi.advanceTimersByTime(66 * MIN);
      expect(codes.at(-1)).toBeNull();
      expect(phone).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
    expect(backupCode(Object.assign(new Error("x"), { code: "ENOSPC" }))).toBe("disk-full");
    expect(backupCode(Object.assign(new Error("x"), { errcode: 13 }))).toBe("disk-full");
    expect(AT_ONCE.has("disk-full")).toBe(true);
  });

  it("the phone's notices: a distributor that refuses Boni is told on the desktop; the phone never hears what it missed once it is back", async () => {
    let status = 403;
    const got: string[] = [];
    const ntfy = createHttp((req, res) => {
      got.push(req.url ?? "");
      res.writeHead(status).end();
    });
    await new Promise<void>((r) => ntfy.listen(0, "127.0.0.1", () => r()));
    closing.push(() => new Promise((r) => ntfy.close(r)));
    const at = `127.0.0.1:${(ntfy.address() as AddressInfo).port}`;
    const push = new Push(db, { hosts: [at], now: () => now, refusedWaits: [] });
    closing.push(() => push.close());
    const app = makeApp({ db, key, feeds: new Feeds(async () => ""), agent: host, push });
    closing.push(() => app.close());
    const phoneOf = login(db, "elena", PASSWORD, "pixel-ejemplo");
    push.register(tokenHash(phoneOf?.token ?? ""), 1, `http://${at}/up1`, deviceKeys().keys);
    host.notify(1, "Un aviso de ejemplo", "own");
    await vi.waitFor(() => expect(host.health.failing(1).push?.code).toBe("push-refused"));
    // One refusal is not believed: ntfy refuses a good key while its disk is stalled.
    expect(desktop).toHaveLength(1);
    now += 4 * MIN;
    await push.probe(1);
    expect(desktop).toHaveLength(2);
    expect(desktop[1]).toMatch(
      /^Ha dejado de funcionar: los avisos en el móvil, desde .*BONI_PUSH_TOKEN/,
    );
    // Nothing of it goes to the phone, which it could not reach; it is tried with a message the app leaves out.
    now += HOUR;
    host.health.tick(1);
    await push.probe(1);
    expect(got).toHaveLength(3);
    expect(desktop).toHaveLength(2);
    status = 200;
    await push.probe(1);
    expect(desktop).toHaveLength(3);
    expect(desktop[2]).toMatch(/^Vuelve a funcionar: los avisos en el móvil\./);
    host.health.tick(1);
    expect(got).toHaveLength(4);
    // With only Boni Calendar's address left it is tried with its own message.
    expect([push.shows(1), push.reaches(1)]).toEqual([true, true]);
    // What reached nobody took no place among the ten of the hour.
    for (let i = 0; i < 12; i++) await push.notice(1, `Aviso ${i}`);
    expect(got).toHaveLength(14);
  });

  it("the waits of a refused notice last what makes a cause sure, and ask few times", () => {
    const all = REFUSED_WAITS.reduce((a, b) => a + b, 0);
    expect(all).toBeGreaterThanOrEqual(HEALTH.sureMs);
    expect(all).toBeLessThan(HEALTH.sureMs + MIN);
    expect(REFUSED_WAITS.length).toBeLessThanOrEqual(5);
  });
});

describe("a cause is said only when it is sure (task 352)", () => {
  const mail: Thing = { key: "mail", kind: "mail" };
  const push: Thing = { key: "push", kind: "push" };
  const cal: Thing = { key: "calendar:ext-a", kind: "calendar", name: "Festivos de ejemplo" };
  /** The same failure every `step` minutes for `ms`. */
  const every = (step: number, ms: number, thing: Thing, code: string) => {
    for (const until = now + ms; now < until; now += step * MIN) host.health.failed(1, thing, code);
  };

  it("a good key refused for a minute while the disk is stalled tells nothing", () => {
    noteDisk(28_000, now);
    host.health.failed(1, push, "push-refused");
    now += MIN;
    host.health.works(1, "push");
    expect([desktop, phone]).toEqual([[], []]);
    expect(health()).toEqual([
      "health 1: push is failing (push-refused), with a write that took 28 s",
      "health 1: push works again, after 1 min",
    ]);
  });

  it("refused while the disk stays slow: after an hour it says what is known and never the key; once the disk is well and it is still refused, the key", () => {
    for (const until = now + 65 * MIN; now < until; now += 2 * MIN) {
      noteDisk(12_000, now);
      host.health.failed(1, push, "push-refused");
    }
    expect(desktop).toEqual([
      expect.stringMatching(
        /no es seguro que sea por la clave\..* el disco del servidor iba muy lento \(escribir en él tardó 12 s\): puede ser por eso\.$/,
      ),
    ]);
    expect(desktop[0]).not.toContain("BONI_PUSH_TOKEN");
    now += 5 * MIN;
    every(5, 20 * MIN, push, "push-refused");
    expect(desktop).toHaveLength(2);
    expect(desktop[1]).toMatch(/BONI_PUSH_TOKEN/);
    expect(desktop[1]).not.toMatch(/disco/);
    host.health.works(1, "push");
    expect(desktop).toHaveLength(3);
  });

  it("back after a failure the disk may have caused, it says so", () => {
    noteDisk(28_000, now);
    every(5, 70 * MIN, push, "push-failed");
    host.health.works(1, "push");
    expect(desktop[1]).toMatch(
      /^Vuelve a funcionar: los avisos en el móvil\. .* \(escribir en él tardó 28 s\): pudo ser por eso\.$/,
    );
  });

  it("a slow disk between two tries far apart is said too, and one from before the failure is not", () => {
    noteDisk(40_000, now - HOUR);
    for (let i = 0; i < 8; i++) {
      host.health.failed(1, cal, "timeout");
      noteDisk(20_000, now + 2 * MIN);
      now += 10 * MIN;
    }
    expect(phone).toEqual([expect.stringMatching(/escribir en él tardó 20 s/)]);
  });

  it("a cause already told as sure stays so: a desktop that connects later hears it, whatever the disk did since", () => {
    host.close();
    open({ desktop: false });
    every(5, 10 * MIN, push, "push-refused");
    noteDisk(9000, now);
    host.health.failed(1, push, "push-refused");
    listen();
    host.health.tick(1);
    every(5, 2 * HOUR, push, "push-refused");
    expect(desktop).toEqual([expect.stringMatching(/BONI_PUSH_TOKEN/)]);
  });

  it("a mail server that answers now one thing and now another for an hour: told, without blaming the password", () => {
    for (const until = now + 70 * MIN; now < until; ) {
      host.health.failed(1, mail, "timeout");
      now += 5 * MIN;
      host.health.failed(1, mail, "auth");
      now += 2 * MIN;
      host.health.failed(1, mail, "auth");
      now += 5 * MIN;
    }
    expect(phone).toEqual([expect.not.stringMatching(/Crea una contraseña/)]);
  });

  it("an address that fails for an hour and says once that it is gone is not said to be gone until it says it again", () => {
    every(10, 60 * MIN, cal, "http-500");
    host.health.failed(1, cal, "http-404");
    expect(phone).toEqual([expect.stringMatching(/Aún no se sabe por qué/)]);
    now += 10 * MIN;
    host.health.failed(1, cal, "http-404");
    now += 10 * MIN;
    host.health.failed(1, cal, "http-404");
    expect(phone).toHaveLength(2);
    expect(phone[1]).toMatch(/Su dirección ya no da el calendario/);
  });

  it("a provider that refuses once and answers when asked again a moment later: the call is made, and nothing fails", async () => {
    const answers = ["bad-key", null, "bad-key", "bad-key", "bad-key"];
    let asked = 0;
    const p = watched(
      host.health,
      1,
      {
        id: "x",
        privacy: "zdr",
        model: "x",
        complete: async () => {
          const code = answers[asked++];
          if (code) throw new ProviderError(code);
          return { output: {}, usage: { input: 0, output: 0 } };
        },
      } as unknown as ModelProvider,
      { connection: "openrouter", model: "ejemplo/lector", server: false },
    );
    const req = { role: "reader" as const, system: "", input: "", schema: {}, maxTokens: 1 };
    await expect(p.complete(req)).resolves.toMatchObject({ output: {} });
    expect([asked, host.health.failing(1), phone]).toEqual([2, {}, []]);
    // Refused twice, it is told; known to refuse, it is asked once each time.
    await expect(p.complete(req)).rejects.toThrow("bad-key");
    expect([asked, phone.length]).toEqual([4, 1]);
    await expect(p.complete(req)).rejects.toThrow("bad-key");
    expect([asked, phone.length]).toEqual([5, 1]);
  });
});

describe("a model's refusal, asked again before it is believed (task 352)", () => {
  const req = { role: "reader" as const, system: "", input: "", schema: {}, maxTokens: 1 };
  /** A provider that answers these codes in order, then well. */
  const answering = (codes: (string | null)[]) => {
    const p = { asked: 0 };
    const complete = async () => {
      const code = codes[p.asked++];
      if (code) throw new ProviderError(code);
      return { output: {}, usage: { input: 0, output: 0 } };
    };
    const inner = { id: "x", privacy: "zdr", model: "x", complete } as unknown as ModelProvider;
    const o = { connection: "openrouter", model: "ejemplo/lector", server: false };
    return { p, call: watched(host.health, 1, inner, o) };
  };

  it("stopped while it waits, it was answered once: nothing is told", async () => {
    Object.assign(HEALTH, { askAgainMs: 60_000 });
    try {
      const { p, call } = answering(["bad-key"]);
      const stop = new AbortController();
      const run = call.complete(req, { signal: stop.signal });
      setImmediate(() => stop.abort());
      await expect(run).rejects.toThrow("bad-key");
      expect([p.asked, phone]).toEqual([1, []]);
    } finally {
      Object.assign(HEALTH, { askAgainMs: 1 });
    }
  });

  it("refused for one thing and then for another, neither is told; not reached the second time, the refusal is what it fails with", async () => {
    await expect(answering(["bad-key", "no-credit"]).call.complete(req)).rejects.toThrow(
      "no-credit",
    );
    await expect(answering(["bad-key", "overloaded"]).call.complete(req)).rejects.toThrow(
      "bad-key",
    );
    expect(phone).toEqual([]);
  });

  it("told, and not used for over a week: asked twice again", async () => {
    await expect(answering(["bad-key", "bad-key"]).call.complete(req)).rejects.toThrow();
    expect(phone).toHaveLength(1);
    now += HEALTH.forgetMs + DAY;
    const later = answering(["bad-key"]);
    await expect(later.call.complete(req)).resolves.toBeDefined();
    expect(later.p.asked).toBe(2);
  });
});

describe("the words", () => {
  const KINDS: Record<HealthKind, string[]> = {
    reading: ["not-started"],
    mail: ["auth", "fetch-stopped", "network", "timeout", "protocol", "failed"],
    calendar: ["http-404", "http-500", "network", "not-calendar", "failed"],
    models: ["bad-key", "no-api-key", "no-credit", "spend-limit", "network", "overloaded"],
    model: ["no-model", "forbidden"],
    budget: ["budget"],
    copies: ["disk-full", "failed", "damaged", "incomplete", "store-gone"],
    push: ["push-refused", "push-failed", "network"],
    automation: ["failed"],
    bank: ["expired", "setup", "action-required", "bank-down", "network", "failed"],
  };
  const all = Object.entries(KINDS).flatMap(([kind, codes]) =>
    codes.flatMap((code): Said[] => {
      const s = { kind: kind as HealthKind, code, since: START, name: "x".repeat(300) };
      return [s, { ...s, unsure: true, slow: 28_000 }];
    }),
  );

  it("say what it is and what to do, in both languages, and fit in a notice", () => {
    for (const lang of ["es", "en"] as const)
      for (const s of all) {
        const down = downText([s], lang, "Europe/Madrid");
        const back = backText([s], [], lang, "Europe/Madrid");
        expect(down.length, down).toBeLessThanOrEqual(500);
        expect(back.length, back).toBeLessThanOrEqual(500);
        expect(down, `${s.kind} ${s.code}`).toMatch(
          lang === "es"
            ? /Ajustes →|No tienes que hacer nada|Automatizaciones|en su web|en el servidor|Haz sitio|registro|en marcha|Ejecuciones/
            : /Settings →|you need do nothing|Automations|on its site|on the server|Make room|log|running|Runs/,
        );
        // Never the code itself.
        if (s.code.includes("-")) expect(down).not.toContain(s.code);
      }
    // Who answers meanwhile (A-54), with the longest names there are: it still fits, and only for a model's account.
    for (const [lang, said] of [
      ["es", /Mientras tanto, para «Lectura» Boni usa .+, que ya evaluaste\.$/],
      ["en", /Meanwhile, for “Reading” Boni uses .+, which you already evaluated\.$/],
    ] as const)
      for (const s of all.filter((x) => ["models", "mail"].includes(x.kind) && !x.unsure)) {
        const down = downText(
          [{ ...s, instead: { model: "y".repeat(300), kind: "reading" } }],
          lang,
          "Europe/Madrid",
        );
        expect(down.length, down).toBeLessThanOrEqual(500);
        if (s.kind === "models") expect(down).toMatch(said);
        else expect(down).not.toMatch(said);
      }
    const many = all.slice(0, 12);
    for (const text of [
      downText(many, "es", "Europe/Madrid"),
      backText(many, many, "es", "Europe/Madrid"),
    ])
      expect(text.length, text).toBeLessThanOrEqual(1000);
    expect(downText(many, "es", "Europe/Madrid").length).toBeLessThanOrEqual(500);
  });
});
