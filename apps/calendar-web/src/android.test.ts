import { afterEach, describe, expect, it } from "vitest";
import { type AndroidNative, androidHost, androidStorage } from "./android.ts";
import { type HostStorage, SERVER_TOKEN_KEY } from "./host.ts";

/** The app's sealed session (Vault.kt); `works` false: a phone whose key store fails. */
function phoneVault(works = true) {
  const kept = { text: null as string | null, works };
  let moves = 0;
  const native = {
    session: () => (kept.works ? kept.text : null),
    keepSession(text: string) {
      kept.text = text || null;
    },
    moveSession(text: string) {
      moves++;
      if (kept.works) kept.text = text;
      return kept.works;
    },
  };
  return { native, kept, moves: () => moves };
}

function memory(start: Record<string, string> = {}): HostStorage & { all: Map<string, string> } {
  const all = new Map(Object.entries(start));
  return { all, get: (k) => all.get(k) ?? null, set: (k, v) => void all.set(k, v) };
}

/** A stand-in for the Android app: answers later, like the real one (its threads, then __boniReply). */
function fakeNative(answers: Record<string, unknown>) {
  const calls: { method: string; args: unknown[] }[] = [];
  const box = new Map<string, string>();
  const native: AndroidNative = {
    ...phoneVault().native,
    call(id, method, args) {
      calls.push({ method, args: JSON.parse(args) });
      const value = answers[method];
      box.set(
        id,
        JSON.stringify(
          value instanceof Error
            ? { ok: false, code: "not-found", message: value.message }
            : { ok: true, value: value ?? null },
        ),
      );
      setTimeout(() =>
        (window as unknown as { __boniReply: (id: string) => void }).__boniReply(id),
      );
    },
    take(id) {
      const v = box.get(id) ?? "";
      box.delete(id);
      return v;
    },
  };
  return { native, calls };
}

afterEach(() => {
  delete (window as { __boniReply?: unknown }).__boniReply;
});

describe("the Android host", () => {
  it("passes calls with their arguments and resolves with the app's answers; a record opens in Boni's app", async () => {
    const { native, calls } = fakeNative({
      fetchText: new Error("No network"),
      networkAllowed: false,
    });
    const host = androidHost(native);
    // «Abrir en Boni» opens the record in Boni's Android app; a phone has no peek.
    expect(host.notes).toMatchObject({ noteApp: "boni", peek: false });
    const [text, allowed, opened] = await Promise.all([
      host.fetchText("https://example.com/a.ics"),
      host.network.allowed(),
      host.notes?.openNote?.("e_ejemplo1"),
    ]);
    expect(text).toMatchObject({ ok: false, message: "No network" });
    expect(allowed).toBe(false);
    expect(opened).toEqual({ ok: true, value: null });
    expect(calls).toEqual([
      { method: "fetchText", args: ["https://example.com/a.ics"] },
      { method: "networkAllowed", args: [] },
      { method: "openBoniNote", args: ["e_ejemplo1"] },
    ]);
  });

  it("downloads through the app, and a lost answer is an error, not a hang", async () => {
    const { native } = fakeNative({ fetchText: "BEGIN:VCALENDAR" });
    const host = androidHost(native);
    expect(await host.fetchText("https://example.com/x.ics")).toEqual({
      ok: true,
      value: "BEGIN:VCALENDAR",
    });
    const broken: AndroidNative = {
      ...phoneVault().native,
      call: (id) =>
        setTimeout(() =>
          (window as unknown as { __boniReply: (id: string) => void }).__boniReply(id),
        ),
      take: () => "not json",
    };
    expect(await androidHost(broken).fetchText("https://example.com/b.ics")).toMatchObject({
      ok: false,
      code: "bad-answer",
    });
  });
});

describe("D-147 · the session on Android", () => {
  const storageOver = (vault: ReturnType<typeof phoneVault>, local: HostStorage) =>
    androidStorage({ ...fakeNative({}).native, ...vault.native }, local);

  const TOKEN = "token-de-ejemplo";
  const everything = (local: ReturnType<typeof memory>) => JSON.stringify([...local.all]);

  it("goes to the phone's vault, never to the page's storage, where the rest stays", () => {
    const vault = phoneVault();
    const local = memory();
    const storage = storageOver(vault, local);
    expect(storage.get(SERVER_TOKEN_KEY)).toBeFalsy();
    storage.set(SERVER_TOKEN_KEY, TOKEN);
    storage.set("boni-calendar:device-name", "telefono");
    expect(vault.kept.text).toContain(TOKEN);
    expect(storage.get(SERVER_TOKEN_KEY)).toBe(TOKEN);
    expect(local.get("boni-calendar:device-name")).toBe("telefono");
    expect(everything(local)).not.toContain(TOKEN);
    // The app opens again.
    expect(storageOver(vault, local).get(SERVER_TOKEN_KEY)).toBe(TOKEN);
    storage.set(SERVER_TOKEN_KEY, "");
    expect(vault.kept.text).toBeNull();
    expect(storage.get(SERVER_TOKEN_KEY)).toBeFalsy();
  });

  it("an update keeps the session that was in the page's storage, and takes it out of there", () => {
    const vault = phoneVault();
    const local = memory({ [SERVER_TOKEN_KEY]: TOKEN });
    for (let opens = 0; opens < 3; opens++) {
      expect(storageOver(vault, local).get(SERVER_TOKEN_KEY)).toBe(TOKEN);
      expect(everything(local)).not.toContain(TOKEN);
    }
    expect(vault.kept.text).toContain(TOKEN);
    expect(vault.moves()).toBe(1);
  });

  it("a phone that cannot seal it signs nobody out: it stays, and the next time the app opens tries again", () => {
    const vault = phoneVault(false);
    const local = memory({ [SERVER_TOKEN_KEY]: TOKEN });
    const storage = storageOver(vault, local);
    for (let i = 0; i < 3; i++) expect(storage.get(SERVER_TOKEN_KEY)).toBe(TOKEN);
    expect(vault.moves()).toBe(1);
    vault.kept.works = true;
    expect(storageOver(vault, local).get(SERVER_TOKEN_KEY)).toBe(TOKEN);
    expect(vault.kept.text).toContain(TOKEN);
    expect(everything(local)).not.toContain(TOKEN);
  });

  it("an app that ended before the page's storage reached the disk never puts one account's session beside another's name", () => {
    const vault = phoneVault();
    const local = memory();
    const storage = storageOver(vault, local);
    storage.set(SERVER_TOKEN_KEY, "token-de-ana");
    const disk = Object.fromEntries(local.all);
    // Another account in, and the app ends: the phone has its token, the page's storage is still the one before.
    storage.set(SERVER_TOKEN_KEY, "token-de-bea");
    expect(storageOver(vault, memory(disk)).get(SERVER_TOKEN_KEY)).toBe("");
    // Signed out, the same.
    storage.set(SERVER_TOKEN_KEY, "");
    expect(storageOver(vault, memory(disk)).get(SERVER_TOKEN_KEY)).toBe("");
  });

  it("one the phone cannot open now is there again when it can", () => {
    const vault = phoneVault();
    const local = memory();
    const storage = storageOver(vault, local);
    storage.set(SERVER_TOKEN_KEY, TOKEN);
    vault.kept.works = false;
    expect(storage.get(SERVER_TOKEN_KEY)).toBe("");
    vault.kept.works = true;
    expect(storageOver(vault, local).get(SERVER_TOKEN_KEY)).toBe(TOKEN);
  });
});
