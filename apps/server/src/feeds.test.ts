import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Account, External } from "./account.ts";
import { Feeds, makeFetcher } from "./feeds.ts";
import { noticesOfAccount, renewCalendars } from "./reminders.ts";

/**
 * External calendars that fail, answer something else, take long or change (task 278, D-95), from a service of its own
 * on this computer: the server's copy and the reminders a phone gets of it. Everything is invented.
 */
const HOUR = 3_600_000;
const event = (at: number, title = "Reunión", uid = "a@example.com") =>
  [
    "BEGIN:VEVENT",
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(at)}`,
    `DTEND:${stamp(at + HOUR)}`,
    `UID:${uid}`,
    `SUMMARY:${title}`,
    "END:VEVENT",
  ].join("\r\n");
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
const ical = (...events: string[]) =>
  ["BEGIN:VCALENDAR", ...events, "END:VCALENDAR", ""].join("\r\n");
/** Two hours from now, on the minute. */
const soon = Math.ceil(Date.now() / 60_000) * 60_000 + 2 * HOUR;

/** What the service answers at each path. */
const answers = new Map<string, (res: ServerResponse) => void>();
const asked: string[] = [];
const held: ServerResponse[] = [];
const service = createServer((req, res) => {
  asked.push(req.url ?? "");
  (answers.get(req.url ?? "") ?? ((r) => r.writeHead(404).end()))(res);
});
const says = (path: string, text: string) => answers.set(path, (r) => r.end(text));
let base = "";
let dir = "";
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "boni-feeds-"));
  await new Promise<void>((r) => service.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
});
afterEach(() => {
  for (const r of held.splice(0)) r.destroy();
  asked.length = 0;
});
afterAll(() => {
  service.close();
  rmSync(dir, { recursive: true, force: true });
});

const cal = (id: string): External => ({
  id: `ext-${id}`,
  name: id,
  url: `${base}/${id}`,
  color: "#336699",
  reminders: { timed: "10m", allDay: "none" },
});
const fetcher = makeFetcher({ allowPrivate: true });
const folder = (user: number) => join(dir, String(user), "feeds");
/** The reminders a phone of `user` gets: each one's title and its minutes from `soon`. */
const reminders = async (feeds: Feeds, user: number, externals: External[], waitMs?: number) =>
  (
    await noticesOfAccount(
      { snapshot: async () => ({ version: 1, collections: [], views: [], rows: [] }) as never },
      { prefs: {}, externals, updated: 0 } satisfies Account,
      feeds,
      user,
      { tz: "Europe/Madrid", hours: 24, locale: "es", h24: true, waitMs },
    )
  ).map((n) => `${n.title} ${(n.at - soon) / 60_000}`);

describe("an external calendar that does not answer well (task 278, D-95)", () => {
  it("a page instead of the calendar, a cut one or a failure leave the copy there was, and its reminders", async () => {
    const c = cal("campus");
    const feeds = new Feeds(fetcher);
    const codes: (string | null)[] = [];
    feeds.onDownload = (_user, _id, code) => codes.push(code);
    const good = ical(event(soon), event(soon + HOUR, "Otra", "b@example.com"));
    says("/campus", good);
    expect(await reminders(feeds, 1, [c])).toEqual(["Reunión -10", "Otra 50"]);
    const bad: ((r: ServerResponse) => void)[] = [
      (r) => r.end("<html>Inicia sesión</html>"),
      (r) => r.end(good.slice(0, good.lastIndexOf("SUMMARY"))),
      (r) => r.end(good.slice(0, good.lastIndexOf("BEGIN:VEVENT"))),
      (r) => r.writeHead(503).end(),
      (r) => r.destroy(),
    ];
    for (const answer of bad) {
      answers.set("/campus", answer);
      await expect(feeds.get(1, c.id, c.url, true)).rejects.toThrow();
      expect(await reminders(feeds, 1, [c])).toEqual(["Reunión -10", "Otra 50"]);
    }
    expect(codes).toEqual([null, "not-calendar", "failed", "failed", "http-503", "network"]);
    // One really emptied is empty.
    says("/campus", ical());
    await feeds.get(1, c.id, c.url, true);
    expect(await reminders(feeds, 1, [c])).toEqual([]);
  });

  it("the copy outlasts a restart of the server, and goes with the calendar", async () => {
    const [c, other] = [cal("curso"), cal("otro")];
    says("/curso", ical(event(soon)));
    says("/otro", ical(event(soon, "Otra")));
    const before = new Feeds(fetcher, folder);
    expect(await reminders(before, 2, [c, other])).toHaveLength(2);
    // Its address is a secret: the file does not say it.
    expect(readFileSync(join(folder(2), "ext-curso.json"), "utf8")).not.toContain(base);
    answers.set("/curso", (r) => r.writeHead(500).end());
    const after = new Feeds(fetcher, folder);
    expect(await reminders(after, 2, [c])).toEqual(["Reunión -10"]);
    // Another address under the same name is another calendar.
    expect(new Feeds(fetcher, folder).peek(2, c.id, `${base}/nueva`)).toBeNull();
    after.keepOnly(2, [other.id]);
    expect(readdirSync(folder(2))).toEqual(["ext-otro.json"]);
    expect(new Feeds(fetcher, folder).peek(2, c.id, c.url)).toBeNull();
  });

  it("one taken away while it comes leaves nothing behind", async () => {
    const c = cal("lento");
    const feeds = new Feeds(fetcher, folder);
    let answer = () => {};
    answers.set("/lento", (r) => {
      answer = () => r.end(ical(event(soon)));
    });
    const got = feeds.get(3, c.id, c.url);
    await expect.poll(() => asked).toContain("/lento");
    feeds.keepOnly(3, []);
    answer();
    await got;
    expect(feeds.peek(3, c.id, c.url)).toBeNull();
    expect(existsSync(join(folder(3), "ext-lento.json"))).toBe(false);
  });

  it("the ones that never answer are waited for once, all together, and the rest remind", async () => {
    const mute = ["m1", "m2", "m3"].map(cal);
    for (const c of mute) answers.set(new URL(c.url).pathname, (r) => void held.push(r));
    const c = cal("vivo");
    says("/vivo", ical(event(soon)));
    const feeds = new Feeds(fetcher);
    // The server's whole wait is one calendar's, not the three's: the phone gives up at thirty seconds.
    const waits: number[] = [];
    const latest = feeds.latest.bind(feeds);
    let now = 0;
    feeds.latest = async (user, id, url, ms) => {
      waits.push(now);
      const copy = await latest(user, id, url, ms);
      now++;
      return copy;
    };
    expect(await reminders(feeds, 1, [...mute, c], 50)).toEqual(["Reunión -10"]);
    expect(waits).toEqual([0, 0, 0, 0]);
    // Asked twice at once, it is downloaded once.
    asked.length = 0;
    says("/vivo", ical(event(soon)));
    await Promise.all([1, 2, 3].map(() => feeds.get(1, c.id, c.url, true)));
    expect(asked).toEqual(["/vivo"]);
  });
});

describe("an external calendar that changes with no app open (task 278, D-95)", () => {
  it("is asked for again for the phones, which are told only of a real change", async () => {
    const c = cal("equipo");
    says("/equipo", ical(event(soon)));
    const feeds = new Feeds(fetcher);
    const told: number[] = [];
    feeds.onChange = (user) => told.push(user);
    await feeds.get(1, c.id, c.url);
    told.length = 0;
    // The same events with the time of this download in them, as Google writes it, are no change.
    says("/equipo", ical(event(soon).replace(/DTSTAMP:\S+/, "DTSTAMP:20260101T000000Z")));
    await feeds.get(1, c.id, c.url, true);
    expect(told).toEqual([]);
    says("/equipo", ical(event(soon + HOUR)));
    await feeds.get(1, c.id, c.url, true);
    expect(told).toEqual([1]);
    expect(await reminders(feeds, 1, [c])).toEqual(["Reunión 50"]);
    // Only for an account with a phone that asks for its reminders.
    const got: string[] = [];
    const asks = {
      get: async (_user: number, id: string) => {
        got.push(id);
        return { text: "", at: 0 };
      },
    };
    renewCalendars({ reminds: () => false }, asks, 1, [c]);
    expect(got).toEqual([]);
    renewCalendars({ reminds: () => true }, asks, 1, [c]);
    expect(got).toEqual([c.id]);
  });
});
