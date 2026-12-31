import { describe, expect, it } from "vitest";
import {
  appOf,
  bankError,
  daysLeft,
  monthBefore,
  parseBanks,
  parseOffered,
  returnAddress,
} from "./banks.ts";

describe("«Ajustes → Bancos» read from the server", () => {
  it("takes only what it knows, and an answer of another shape as none", () => {
    expect(parseBanks({ error: "x" })).toBeNull();
    const v = parseBanks({
      banks: {
        configured: true,
        connections: [
          { id: "c1", bank: { name: "Banco Ejemplo", country: "ES" }, accounts: [{ key: "k" }, 3] },
          { bank: {} },
        ],
        waiting: { create: [{ id: "l1", amount: "7", candidates: null }], count: { create: 1 } },
      },
    });
    expect(v?.connections).toHaveLength(1);
    expect(v?.connections[0]?.accounts[0]).toMatchObject({ key: "k", on: false, iban4: null });
    expect(v?.waiting.create[0]).toMatchObject({ id: "l1", amount: 0, candidates: [] });
    expect(v?.waiting.count).toEqual({ join: 0, create: 1, doubtful: 0, repeated: 0 });
    expect(parseOffered({ list: [{ name: "Banco Ejemplo" }, { beta: true }] })).toHaveLength(1);
  });

  it("the address to register, the application a key's file is of, and the days left", () => {
    expect(returnAddress("https://boni.example.com/")).toBe(
      "https://boni.example.com/api/agent/banks/callback",
    );
    const id = "00000000-1111-2222-3333-44444444AAAA";
    expect(appOf(`${id} (1).pem`)).toBe(id.toLowerCase());
    expect(appOf("clave.pem")).toBeNull();
    expect(daysLeft(86_400_000 * 1.5, 0)).toBe(2);
    expect(daysLeft(0, 5)).toBe(0);
  });

  it("the month there is to close is the last whole one, in January the year before's", () => {
    expect(monthBefore("2026-12-31")).toBe("2026-11");
    expect(monthBefore("2027-01-01")).toBe("2026-12");
    expect(parseBanks({ banks: { closes: true } })?.closes).toBe(true);
    // A server from before.
    expect(parseBanks({ banks: { money: true } })?.closes).toBe(false);
  });

  it("D-169: the collections his money could go in, none with a server from before", () => {
    const places = [{ id: "t_a", name: "Casa" }, { name: "sin id" }];
    const v = parseBanks({ banks: { places, place: "t_a" } });
    expect([v?.places, v?.place]).toEqual([[{ id: "t_a", name: "Casa" }], "t_a"]);
    expect(parseBanks({ banks: {} })).toMatchObject({ places: [], place: null });
  });

  it("an error it has no words for is said as one", () => {
    expect(bankError("setup")).toBe("banks.error.setup");
    expect(bankError("http_500")).toBe("banks.error.failed");
  });
});
