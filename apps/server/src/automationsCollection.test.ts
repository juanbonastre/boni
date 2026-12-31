import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSystemTypes } from "@boni/agent";
import { openUserStore, type UserStore } from "@boni/store";
import { SYS } from "@boni/views";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  automationTriggerWords,
  SYS_AUTOMATIONS,
  withAutomationRows,
} from "./automationsCollection.ts";
import { flowBefore } from "./flowsBefore.test-util.ts";
import { withMyData } from "./myData.ts";
import { systemCollections } from "./systemCollections.ts";
import { SYS_DATA } from "./systemIds.ts";

/** «Automatizaciones» as a collection (docs/sistema.md §4.4, F8): a row per automation (automations.test.ts). */
let dir: string;
let store: UserStore;
const NOW = Date.UTC(2026, 10, 5, 10);
const o = { now: NOW, tz: "Europe/Madrid" };
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-flowsrows-"));
  store = openUserStore(join(dir, "user.db"), { now: () => NOW });
  ensureSystemTypes(store);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

const sys = () => withAutomationRows(store, systemCollections(store, { ...o, usdToEur: 0.9 }));

describe("«Automatizaciones» as a collection", () => {
  it("AU-152 · a flow of before makes no row: only its automation does, once converted", () => {
    flowBefore(store, {
      id: "apuntar-x1",
      name: "Apuntar tarea",
      trigger: { manual: true },
      plan: { version: 1, steps: [] },
    });
    expect(sys().rows(SYS_AUTOMATIONS)).toEqual([]);
  });

  it("AU-61 AU-114 · «Se inicia» of a published «Programada» says its hours, from the column kept at publishing; unpublished it says «Programada»", () => {
    expect(automationTriggerWords("schedule")).toBe("Programada");
    const kept = JSON.stringify([
      {
        step: "s_programada",
        rules: [
          { every: "day", at: "08:00" },
          { every: "week", at: "09:00", day: 1 },
        ],
      },
    ]);
    expect(automationTriggerWords("schedule", kept)).toBe(
      "Cada día a las 08:00 · Cada lunes a las 09:00",
    );
    expect(automationTriggerWords("schedule", "no es json")).toBe("Programada");
    expect(automationTriggerWords("manual", kept)).toBe("Disparado por el usuario");
    expect(automationTriggerWords(null)).toBe("—");
  });

  it("is one of Boni's collections in «Mis datos»", () => {
    const base = sys();
    const my = withMyData(store, base, o).rows(SYS_DATA);
    expect(
      my.some(
        (r) =>
          r.id === `${SYS.data.row}${SYS_AUTOMATIONS}` &&
          r.values[SYS.data.title] === "Automatizaciones",
      ),
    ).toBe(true);
  });
});
