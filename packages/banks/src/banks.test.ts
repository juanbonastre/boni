import { generateKeyPairSync, verify } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  allowedRequest,
  type BankCode,
  type BankEntry,
  centsOf,
  EnableBanking,
  entryReader,
  readKey,
  type Transport,
  tokenFor,
} from "./index.ts";

/** Everything here is invented: the application, the bank, its accounts and its movements. */
const APP = "00000000-1111-2222-3333-444444444444";
const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PEM = pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const key = pair.privateKey;

type Answer = { status: number; json: unknown } | "no answer";
/** The provider with a bank that gives these answers, in order, and what was asked of it. */
function bank(...answers: Answer[]) {
  const asked: { method: string; url: URL; body: unknown }[] = [];
  const transport: Transport = async (r) => {
    asked.push({ method: r.method, url: new URL(r.url), body: r.body && JSON.parse(r.body) });
    const a = answers.shift();
    if (!a || a === "no answer") throw new Error("ECONNRESET");
    return a;
  };
  const waits: number[] = [];
  const provider = new EnableBanking({
    app: APP,
    key,
    transport,
    now: () => Date.UTC(2027, 0, 10),
    wait: async (ms) => void waits.push(ms),
  });
  return { provider, asked, waits };
}
const ok = (json: unknown): Answer => ({ status: 200, json });
const no = (status: number, error?: string): Answer => ({ status, json: error ? { error } : null });

const entry = (o: Record<string, unknown> = {}) => ({
  entry_reference: "r1",
  transaction_amount: { amount: "12.30", currency: "EUR" },
  credit_debit_indicator: "DBIT",
  status: "BOOK",
  booking_date: "2027-01-05",
  value_date: "2027-01-03",
  creditor: { name: "Panadería Ejemplo" },
  remittance_information: ["Pago en", "Panadería Ejemplo"],
  ...o,
});
const read = (...raw: unknown[]) => {
  const r = entryReader("acc");
  return raw.map((x) => r(x));
};
async function all(gen: AsyncGenerator<{ entries: BankEntry[] }>) {
  const out: BankEntry[] = [];
  for await (const p of gen) out.push(...p.entries);
  return out;
}

describe("a movement of the bank (D-123)", () => {
  it("has exact hundredths, never through a float", () => {
    expect(
      ["0.10", "12.3", "-7", "1234567.89", "1.005", "+2.00", "0.00", "-0"].map(centsOf),
    ).toEqual([10, 1230, -700, 123456789, 101, 200, 0, 0]);
    expect(["", "1,20", "1e3", "NaN", null, 5, "1.2.3"].map(centsOf)).toEqual(Array(7).fill(null));
  });

  it("takes its sign from the side it is on, its day from when it was made, and its words", () => {
    const [out, back] = read(
      entry(),
      entry({ credit_debit_indicator: "CRDT", debtor: { name: "Ana Ejemplo" } }),
    );
    expect(out).toMatchObject({
      cents: -1230,
      date: "2027-01-03",
      booked: "2027-01-05",
      text: "Pago en Panadería Ejemplo",
      party: "Panadería Ejemplo",
    });
    expect(back).toMatchObject({ cents: 1230, party: "Ana Ejemplo" });
    // A day that far from the booking is another thing.
    expect(read(entry({ value_date: "2026-11-01" }))[0]?.date).toBe("2027-01-05");
    // With no words of its own, who is at the other end; without that, what kind it is.
    expect(read(entry({ remittance_information: [] }))[0]?.text).toBe("Panadería Ejemplo");
    expect(
      read(
        entry({
          remittance_information: null,
          creditor: null,
          bank_transaction_code: { description: "Comisión" },
        }),
      )[0]?.text,
    ).toBe("Comisión");
    // Foreign text is one line, with no control characters, and has an end.
    const long = read(entry({ remittance_information: [`a\u0000b\nc${"x".repeat(9000)}`] }))[0];
    expect(long?.text.startsWith("a b cxx")).toBe(true);
    expect(long?.text.length).toBe(500);
  });

  it("leaves out what is not booked yet, and what is no movement", () => {
    expect(
      read(
        entry({ status: "PDNG" }),
        entry({ transaction_amount: { amount: "x", currency: "EUR" } }),
        entry({ transaction_amount: null }),
        entry({ credit_debit_indicator: "?" }),
        entry({ booking_date: "2027-02-31", value_date: null }),
        null,
        "x",
      ),
    ).toEqual(Array(7).fill(null));
  });

  it("keeps its reference from one reading to the next, and two equal ones apart", () => {
    const plain = entry({ entry_reference: null, transaction_id: "a" });
    const again = { ...plain, transaction_id: "b" };
    const [a, b, c] = read(plain, again, entry());
    expect(new Set([a?.ref, b?.ref, c?.ref]).size).toBe(3);
    expect(read(again, plain, entry()).map((x) => x?.ref)).toEqual([a?.ref, b?.ref, c?.ref]);
    // The same bank's reference in another account is another movement.
    expect(entryReader("other")(entry())?.ref).not.toBe(c?.ref);
    // One the bank gives to two amounts, too.
    const two = entry({ transaction_amount: { amount: "9.99", currency: "EUR" } });
    expect(read(entry(), two).map((x) => x?.ref)[1]).not.toBe(c?.ref);
    // Nor one it gives again another day: some start their count anew.
    expect(read(entry({ booking_date: "2027-02-05" }))[0]?.ref).not.toBe(c?.ref);
    // Its words may be said another way later: with the bank's reference it is the same one.
    expect(read(entry({ remittance_information: ["otro"] }))[0]?.ref).toBe(c?.ref);
  });
});

describe("Enable Banking (D-123)", () => {
  it("signs each request with the application's key, for an hour", () => {
    const [head, body, sig] = tokenFor(APP, key, 1000).split(".") as [string, string, string];
    const said = (x: string) => JSON.parse(Buffer.from(x, "base64url").toString());
    expect(said(head)).toEqual({ typ: "JWT", alg: "RS256", kid: APP });
    expect(said(body)).toEqual({
      iss: "enablebanking.com",
      aud: "api.enablebanking.com",
      iat: 1000,
      exp: 4600,
    });
    const good = verify(
      "RSA-SHA256",
      Buffer.from(`${head}.${body}`),
      pair.publicKey,
      Buffer.from(sig, "base64url"),
    );
    expect(good).toBe(true);
  });

  it("takes only a private key it can sign with", () => {
    expect(readKey(PEM)).not.toBeNull();
    expect(readKey(pair.publicKey.export({ type: "spki", format: "pem" }) as string)).toBeNull();
    const ec = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
    expect(readKey(ec.export({ type: "pkcs8", format: "pem" }) as string)).toBeNull();
    expect(readKey("hola")).toBeNull();
  });

  it("only reads: no request that moves money can leave, nor is there one in the code", () => {
    for (const r of [
      "POST /payments",
      "GET /payments/x",
      "PUT /sessions/x",
      "POST /accounts/x/transactions",
      "GET /accounts/x/transactions/../../payments",
      "DELETE /application",
      "GET /accounts/x/balances",
    ]) {
      const [method, path] = r.split(" ") as [string, string];
      expect(allowedRequest(method, path), r).toBe(false);
    }
    const here = new URL(".", import.meta.url);
    for (const f of readdirSync(here).filter((n) => n.endsWith(".ts") && !n.includes(".test.")))
      expect(readFileSync(new URL(f, here), "utf8"), f).not.toMatch(/\/payments/i);
  });

  it("lists the banks of a country, with how long each lets him in", async () => {
    const { provider, asked } = bank(
      ok({
        aspsps: [
          { name: "Banco Ejemplo", country: "ES", maximum_consent_validity: 15552000 },
          { name: "Caja Inventada", country: "ES", maximum_consent_validity: 604800, beta: true },
          { name: "Elsewhere", country: "FI" },
          null,
        ],
      }),
    );
    expect(await provider.institutions("ES")).toEqual([
      { name: "Banco Ejemplo", country: "ES", maxDays: 180, beta: false },
      { name: "Caja Inventada", country: "ES", maxDays: 7, beta: true },
    ]);
    expect(asked[0]?.url.href).toBe(
      "https://api.enablebanking.com/aspsps?country=ES&psu_type=personal",
    );
  });

  it("asks for the movements alone, and gives a consent with no whole IBAN", async () => {
    const { provider, asked } = bank(
      ok({ url: "https://banco.example/entrar" }),
      ok({
        session_id: "s-1",
        access: { valid_until: "2027-07-01T00:00:00Z" },
        accounts: [
          {
            uid: "u-1",
            identification_hash: "hash-1",
            account_id: { iban: "ES00 0000 0000 0000 0000 1234" },
            product: "Cuenta corriente",
            currency: "EUR",
          },
          { uid: "u-2", identification_hash: "hash-2", currency: "XXXX" },
          { uid: "u-3" },
        ],
      }),
    );
    const url = await provider.startLink({
      bank: { name: "Banco Ejemplo", country: "ES" },
      validUntil: Date.UTC(2027, 6, 1),
      redirect: "https://boni.example/x",
      state: "st",
      language: "es",
    });
    expect(url).toBe("https://banco.example/entrar");
    expect(asked[0]?.body).toMatchObject({
      access: { valid_until: "2027-07-01T00:00:00.000Z", balances: false, transactions: true },
      psu_type: "personal",
      state: "st",
    });
    const consent = await provider.finishLink("c-1");
    expect(consent).toMatchObject({ session: "s-1", validUntil: Date.UTC(2027, 6, 1) });
    expect(consent.accounts).toMatchObject([
      { uid: "u-1", iban4: "1234", name: "Cuenta corriente", currency: "EUR" },
      { uid: "u-2", iban4: null, name: "", currency: null },
    ]);
    expect(JSON.stringify(consent)).not.toMatch(/hash-1|0000 1234|00001234/);
  });

  it("two accounts of one consent with the same identifier are two, and the same two the next time", async () => {
    const euros = {
      uid: "u-1",
      identification_hash: "hash-1",
      account_id: { iban: "ES00 0000 0000 0000 0000 1234" },
      product: "Cuenta",
      currency: "EUR",
    };
    const dollars = { ...euros, uid: "u-2", currency: "USD" };
    const keys = async (...accounts: unknown[]) => {
      const { provider } = bank(
        ok({ session_id: "s", access: { valid_until: "2027-07-01T00:00:00Z" }, accounts }),
      );
      return Object.fromEntries(
        (await provider.finishLink("c")).accounts.map((a) => [a.currency, a.key]),
      );
    };
    const both = await keys(euros, dollars);
    expect(new Set(Object.values(both)).size).toBe(2);
    expect(await keys(dollars, euros)).toEqual(both);
    // Alone, it is called as it was before there was another.
    expect(await keys(euros)).toEqual({ EUR: both.EUR });
    // One the provider says twice is one.
    expect(Object.keys(await keys(euros, { ...euros, uid: "u-3" }))).toEqual(["EUR"]);
  });

  it("reads page after page, also past an empty one, always with the same question", async () => {
    const { provider, asked } = bank(
      ok({ transactions: [entry()], continuation_key: "k1" }),
      ok({ transactions: [], continuation_key: "k2" }),
      ok({ transactions: [entry({ entry_reference: "r2" })], continuation_key: null }),
    );
    const got = await all(provider.entries({ key: "a", uid: "u-1" }, "2027-01-01"));
    expect(got).toHaveLength(2);
    expect(asked.map((a) => a.url.search)).toEqual([
      "?date_from=2027-01-01&transaction_status=BOOK",
      "?date_from=2027-01-01&transaction_status=BOOK&continuation_key=k1",
      "?date_from=2027-01-01&transaction_status=BOOK&continuation_key=k2",
    ]);
    // A booked one that cannot be made out is counted; one still to be booked comes later.
    const odd = bank(
      ok({
        transactions: [entry(), entry({ transaction_amount: null }), entry({ status: "PDNG" })],
        continuation_key: null,
      }),
    );
    for await (const p of odd.provider.entries({ key: "a", uid: "u" }, "2027-01-01"))
      expect([p.entries.length, p.lost]).toEqual([1, 1]);
    // One that says the same place for ever is cut.
    const stuck = bank(
      ok({ transactions: [], continuation_key: "k" }),
      ok({ transactions: [], continuation_key: "k" }),
    );
    await all(stuck.provider.entries({ key: "a", uid: "u" }, "2027-01-01", { longest: true }));
    expect(stuck.asked).toHaveLength(2);
    expect(stuck.asked[0]?.url.searchParams.get("strategy")).toBe("longest");
  });

  it("tells a day's limit from a consent that ended, by the word and not by the number", async () => {
    const why = async (a: Answer): Promise<BankCode> => {
      const { provider, asked } = bank(a);
      const e = await all(provider.entries({ key: "a", uid: "u" }, "2027-01-01")).catch((x) => x);
      expect(asked).toHaveLength(1);
      return e.code;
    };
    expect(await why(no(429, "ASPSP_RATE_LIMIT_EXCEEDED"))).toBe("rate-limit");
    expect(await why(no(429))).toBe("rate-limit");
    expect(await why(no(401, "EXPIRED_SESSION"))).toBe("expired");
    expect(await why(no(401, "UNAUTHORIZED_ACCESS"))).toBe("setup");
    expect(await why(no(422, "ASPSP_PSU_ACTION_REQUIRED"))).toBe("action-required");
    expect(await why(no(422, "constructor"))).toBe("failed");
  });

  it("tries again what the bank or the network failed, three times at most; a code is used once", async () => {
    const back = bank(no(500, "ASPSP_ERROR"), "no answer", ok({ transactions: [entry()] }));
    expect(await all(back.provider.entries({ key: "a", uid: "u" }, "2027-01-01"))).toHaveLength(1);
    expect(back.waits).toEqual([1000, 2000]);
    const down = bank(no(503), no(503), no(503), ok({}));
    await expect(all(down.provider.entries({ key: "a", uid: "u" }, "x"))).rejects.toMatchObject({
      code: "bank-down",
    });
    const once = bank("no answer", ok({}));
    await expect(once.provider.finishLink("c")).rejects.toMatchObject({ code: "network" });
    expect(once.asked).toHaveLength(1);
    const none = bank(ok({ session_id: "s", access: { valid_until: "2027-07-01" }, accounts: [] }));
    await expect(none.provider.finishLink("c")).rejects.toMatchObject({ code: "no-accounts" });
  });
});
