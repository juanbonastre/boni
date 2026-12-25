import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fakePlanner, leaf, rec } from "@boni/agent";
import { type FieldType, label, type Role } from "@boni/entities";
import type { ProposalRow } from "@boni/store";
import { afterEach, describe, expect, it } from "vitest";
import { AgentHost, acceptCorrected } from "./agent.ts";
import { ACCEPT_RUN } from "./automations/acceptRunName.ts";
import { keepAsked } from "./automations/record.ts";
import { acceptEdits } from "./proposalEdits.ts";
import { acceptProblem } from "./proposalTimes.ts";

/** Invented collections by the parts of their when: a day with hours (with or without an end day), and two instants. */
const TZ = "Europe/Madrid";
const USER = label("user", "personal", []);
const COLLECTIONS: Record<string, [string, FieldType, Role][]> = {
  actos: [
    ["dia", "date", "date"],
    ["hora", "time", "time"],
    ["hasta", "time", "endTime"],
    ["dia-fin", "date", "endDate"],
  ],
  clases: [
    ["fecha", "date", "date"],
    ["empieza", "time", "time"],
    ["acaba", "time", "endTime"],
  ],
  viajes: [
    ["salida", "datetime", "start"],
    ["vuelta", "datetime", "end"],
  ],
};

let close: (() => void) | null = null;
afterEach(() => close?.());

function env() {
  const dir = mkdtempSync(join(tmpdir(), "boni-proposal-times-"));
  const planner = fakePlanner([]);
  const host = new AgentHost({ dataDir: dir, providers: { planner, reader: planner }, tz: TZ });
  close = () => {
    host.close();
    rmSync(dir, { recursive: true, force: true });
    close = null;
  };
  const store = host.store(1);
  const id = (type: string, key: string) => `f_${type}_${key.replace("-", "_")}`;
  for (const [key, when] of Object.entries(COLLECTIONS)) {
    const fields = [["titulo", "text"] as const, ...when].map(([k, type]) => ({
      id: id(key, k),
      key: k,
      name: k,
      type,
      label: USER,
    }));
    store.applySchema(
      {
        op: "create_type",
        type: {
          id: `t_${key}`,
          key,
          name: key,
          fields,
          titleField: id(key, "titulo"),
          sensitivity: "personal",
          schemaVersion: 1,
          label: USER,
        },
      },
      { actor: "user" },
    );
    store.applySchema(
      {
        op: "set_roles",
        type: `t_${key}`,
        roles: Object.fromEntries(when.map(([k, , role]) => [role, id(key, k)])),
      },
      { actor: "user" },
    );
  }
  const values = (v: Record<string, string>) =>
    rec(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, leaf(x, USER)])), USER);
  const propose = (type: string, v: Record<string, string>): ProposalRow => {
    const p = host.agent(1).propose({
      tool: "entities.create",
      args: { type: leaf(type, USER), values: values({ titulo: "Charla", ...v }) },
      origin: "background",
    });
    return store.journal.proposal(p) as ProposalRow;
  };
  const accept = (p: ProposalRow, edits?: unknown) =>
    acceptCorrected(host, { account: 1, device: "d", trust: "personal" }, p.id, edits);
  /** The one record of a collection, by its fields' keys. */
  const saved = (type: string) => {
    const e = store.list(`t_${type}`)[0]?.entity;
    return (
      e &&
      Object.fromEntries((COLLECTIONS[type] ?? []).map(([k]) => [k, e.values[id(type, k)] ?? null]))
    );
  };
  return { host, store, propose, accept, saved, values, id };
}

const TALK = { dia: "2031-10-29", hora: "10:00", hasta: "11:00" };

describe("problem 26 · a proposal's start and end", () => {
  it("problem 26 · correcting only the start keeps the duration, in what is saved", async () => {
    const { propose, accept, saved } = env();
    const r = await accept(propose("actos", TALK), { values: { hora: "12:00" } });
    expect(r).toMatchObject({ done: { error: null } });
    expect(saved("actos")).toEqual({ ...TALK, hora: "12:00", hasta: "13:00", "dia-fin": null });
  });

  it("problem 26 · the end he gives with the start is his, also the one proposed", () => {
    const { store, propose } = env();
    const p = propose("actos", TALK);
    expect(acceptEdits(store, p, { values: { hora: "10:30", hasta: "11:00" } }, TZ)).toEqual({
      values: { hora: "10:30", hasta: "11:00" },
    });
  });

  it("problem 26 · past midnight the end day goes with it; a collection without one ends at 23:59", () => {
    const { store, propose } = env();
    expect(acceptEdits(store, propose("actos", TALK), { values: { hora: "23:30" } }, TZ)).toEqual({
      values: { hora: "23:30", hasta: "00:30", "dia-fin": "2031-10-30" },
    });
    const c = propose("clases", { fecha: "2031-10-29", empieza: "10:00", acaba: "11:00" });
    expect(acceptEdits(store, c, { values: { empieza: "23:30" } }, TZ)).toEqual({
      values: { empieza: "23:30", acaba: "23:59" },
    });
    // One that already passed midnight, moved to another day.
    const night = propose("actos", {
      ...TALK,
      hora: "23:00",
      hasta: "01:00",
      "dia-fin": "2031-10-30",
    });
    expect(acceptEdits(store, night, { values: { dia: "2031-11-01" } }, TZ)).toEqual({
      values: { dia: "2031-11-01", hasta: "01:00", "dia-fin": "2031-11-02" },
    });
  });

  it("problem 26 · all-day: the days move together", () => {
    const { store, propose } = env();
    const p = propose("actos", { dia: "2031-10-29", "dia-fin": "2031-10-31" });
    expect(acceptEdits(store, p, { values: { dia: "2031-11-03" } }, TZ)).toEqual({
      values: { dia: "2031-11-03", "dia-fin": "2031-11-05" },
    });
  });

  it("problem 26 · with a time zone: an end with no offset is read in the account's, and lasts the same", () => {
    const { store, propose } = env();
    const p = propose("viajes", { salida: "2031-07-01T08:00:00.000Z", vuelta: "2031-07-01T12:00" });
    // 12:00 in Madrid in July is 10:00Z: two hours.
    expect(acceptEdits(store, p, { values: { salida: "2031-07-01T15:00:00.000Z" } }, TZ)).toEqual({
      values: { salida: "2031-07-01T15:00:00.000Z", vuelta: "2031-07-01T17:00:00.000Z" },
    });
  });

  it("problem 26 · an end before the start is refused, and the proposal waits", async () => {
    const { store, propose, accept, saved } = env();
    const p = propose("actos", TALK);
    for (const values of [
      { hasta: "09:00" },
      { "dia-fin": "2031-10-28" },
      { hora: "12:00", hasta: "11:00" },
    ])
      expect(await accept(p, { values })).toEqual({ error: "end-before-start" });
    expect(store.journal.proposal(p.id)?.status).toBe("pending");
    expect(saved("actos")).toBeUndefined();
  });

  it("problem 26 · one proposed with its end before its start is not accepted by any path until corrected", async () => {
    const { host, store, propose, accept, saved } = env();
    const p = propose("actos", { ...TALK, hora: "12:00" });
    const refused = { done: { error: "end-before-start" } };
    expect(await accept(p)).toMatchObject(refused);
    expect(await accept(p, { title: "Otra" })).toMatchObject(refused);
    // Boni's own acceptance and the conversation's go straight to the agent.
    expect((await host.agent(1).acceptProposal(p.id, "personal")).error).toBe("end-before-start");
    expect(store.journal.proposal(p.id)?.status).toBe("pending");
    expect(saved("actos")).toBeUndefined();
    expect(await accept(p, { values: { hora: "09:30" } })).toMatchObject({ done: { error: null } });
    expect(saved("actos")).toMatchObject({ hora: "09:30", hasta: "11:00" });
  });

  it("problem 26 · nor a change of a record, nor what a run asked", () => {
    const { store, id } = env();
    const v = (x: string) => ({ value: x, label: USER });
    const made = store.create(
      "t_actos",
      {
        [id("actos", "dia")]: v(TALK.dia),
        [id("actos", "hora")]: v(TALK.hora),
        [id("actos", "hasta")]: v(TALK.hasta),
      },
      { actor: "user" },
    ).entity.id;
    const update = (values: Record<string, string>) =>
      acceptProblem(store, "entities.update", { id: made, values }, null, TZ);
    expect(update({ hora: "12:00" })).toBe("end-before-start");
    expect(update({ hora: "10:30" })).toBeNull();
    expect(update({ titulo: "Otra" })).toBeNull();
    // «Es el mismo»: what the proposal adds to a record that is there.
    expect(acceptProblem(store, "entities.create", { values: { hasta: "09:00" } }, made, TZ)).toBe(
      "end-before-start",
    );
    store.journal.createAutomationRun({
      id: "run1",
      automation: "a1",
      version: null,
      test: false,
      state: "running",
      trigger: "t",
      fields: "{}",
      startedBy: "user",
      device: "d",
      retryOf: null,
      at: 1,
      started: 1,
      doc: "{}",
    });
    const asked = (fields: Record<string, string>) => ({
      step: "s",
      kind: "propose" as const,
      rule: "",
      change: { kind: "create" as const, collection: "actos", fields },
      values: {},
    });
    keepAsked(store, "run1", [asked(TALK), asked({ ...TALK, hora: "12:00" })]);
    const run = (more: Record<string, string | Record<string, string>>) =>
      acceptProblem(store, ACCEPT_RUN, { automation: "a1", run: "run1", ...more }, null, TZ);
    expect(run({})).toBe("end-before-start");
    expect(run({ row: "0" })).toBeNull();
    expect(run({ row: "1" })).toBe("end-before-start");
    expect(run({ row: "1", edits: { hasta: "13:00" } })).toBeNull();
    // «Es el mismo» on a run's row (task 314): judged as the record would be, with only what it lacks.
    const joined = (row: string, into: string) =>
      acceptProblem(store, ACCEPT_RUN, { automation: "a1", run: "run1", row }, into, TZ);
    expect(joined("1", made)).toBeNull();
    const late = store.create(
      "t_actos",
      { [id("actos", "dia")]: v(TALK.dia), [id("actos", "hora")]: v("23:00") },
      { actor: "user" },
    ).entity.id;
    expect(joined("0", late)).toBe("end-before-start");
  });
});
