/**
 * The websites Boni offers to open from a mail (docs/correo.md §9, D-142): which of what he told Boni counts, and what
 * a reader gets of it. Invented words and addresses (`example.org`).
 */
import { ensureSystemTypes } from "@boni/agent";
import { type Label, label } from "@boni/entities";
import type { UserStore } from "@boni/store";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { folder } from "./automations/run.test-util.ts";
import { changeMemory, forgetMemory } from "./memories.ts";
import { sitesOf } from "./sites.ts";

/** Words he has said yes to, or wrote by hand in «Memoria». */
const HIS = label("user", "personal", [{ kind: "user-edit", id: "p_ejemplo" }]);
const f = folder("sites");
let s: UserStore;
beforeEach(() => {
  s = f.store();
  ensureSystemTypes(s);
});
afterEach(() => s.close());
afterAll(f.done);

const tell = (text: string, l: Label = HIS, part?: "you" | "fact") =>
  s.create(
    "memory",
    {
      f_text: { value: text, label: l },
      ...(part ? { f_part: { value: part, label: l } } : {}),
    },
    { actor: "system" },
  ).entity;
const found = () => sitesOf(s).map((x) => [x.address, x.said]);

describe("the websites he has told Boni of (D-142)", () => {
  it("D-142 · an address in what he said is one, as he wrote it and without the marks around it; what a reader gets has none", () => {
    const cases: [string, string, string][] = [
      [
        "La asistencia la paso en https://asistencia.example.org.",
        "https://asistencia.example.org/",
        "La asistencia la paso en this site.",
      ],
      [
        "Partes de avería («http://partes.example.org/nuevo?de=casa#hoy»), los relleno yo",
        "http://partes.example.org/nuevo?de=casa#hoy",
        "Partes de avería («this site»), los relleno yo",
      ],
      [
        "Las guardias, en guardias.example.org",
        "https://guardias.example.org/",
        "Las guardias, en this site",
      ],
      [
        "Las actas están en example.org/actas, siempre",
        "https://example.org/actas",
        "Las actas están en this site, siempre",
      ],
    ];
    for (const [text, address, said] of cases) {
      const { id } = tell(text);
      expect(sitesOf(s)[0], text).toMatchObject({ id: `${id}.0`, address, said });
    }
    expect(sitesOf(s)).toHaveLength(cases.length);
    // What he said last is first: with more than a reader gets, the old ones are the ones left out.
    expect(sitesOf(s).map((x) => x.address)).toEqual(cases.map((c) => c[1]).reverse());
  });

  it("D-142 · two addresses in one sentence are two, each told apart from the other", () => {
    const { id } = tell("Notas en https://notas.example.org y horas en https://horas.example.org");
    expect(sitesOf(s).map((x) => [x.id, x.address, x.said])).toEqual([
      [`${id}.0`, "https://notas.example.org/", "Notas en this site y horas en another site"],
      [`${id}.1`, "https://horas.example.org/", "Notas en another site y horas en this site"],
    ]);
  });

  it("D-142 · no address, nothing said of it, a name in front that hides where it goes, another kind of link, or something longer than an address opens: none", () => {
    for (const text of [
      "Le gusta el café con leche",
      "Su correo es ejemplo.elena@example.org",
      "Entrega el informe.docx cada mes",
      "Se marcha a las 10.30",
      "https://asistencia.example.org",
      "El banco: https://banco.example@otro.example.org/entrar",
      "El banco: https://banco.example:clave@otro.example.org/entrar",
      "La nota está en javascript:alert(1)//asistencia.example.org",
      "La carpeta es file://equipo.example.org/actas",
      `La larga es https://asistencia.example.org/${"a".repeat(2000)}`,
      // Short as he wrote it, too long as the browser reads it.
      `La larga es https://asistencia.example.org/${"ñ".repeat(1500)}`,
      "Dos pegadas: https://una.example.org,https://otra.example.org",
      "Un <b>título</b> y la asistencia en https://asistencia.example.org",
    ])
      tell(text);
    expect(found()).toEqual([]);
  });

  it("D-142 · only a fact in words he has said yes to: not a quote kept with no question, what a model wrote and he has not said yes to, what came from a mail or an import, what he keeps from the models, nor how he wants to be answered", () => {
    const at = "La asistencia la paso en https://asistencia.example.org";
    tell(at, label("model", "personal", [{ kind: "model", id: "plan" }]));
    tell(at, label("external", "personal", [{ kind: "mail", id: "ejemplo.ana@example.com" }]));
    tell(at, label("imported", "personal", [{ kind: "vault", id: "ejemplo" }]));
    tell(at, { ...HIS, noModel: true });
    // Quoted from a message of his with no question: it may be a mail he pasted.
    tell(at, label("user", "public", [{ kind: "turn", id: "r_ejemplo" }]));
    tell(at, HIS, "you");
    expect(found()).toEqual([]);
    tell(at, HIS, "fact");
    expect(found()).toEqual([
      ["https://asistencia.example.org/", "La asistencia la paso en this site"],
    ]);
  });

  it("D-142 · what he corrects or takes out of «Memoria» is what counts from then on", () => {
    const m = tell("La asistencia la paso en https://asistencia.example.org");
    const { memory } = changeMemory(
      s,
      m.id,
      { version: m.version, text: "La asistencia la paso en https://nueva.example.org" },
      "Portátil",
    );
    expect(sitesOf(s).map((x) => [x.id, x.address])).toEqual([
      [`${m.id}.0`, "https://nueva.example.org/"],
    ]);
    forgetMemory(s, m.id, memory.version, "Portátil");
    expect(sitesOf(s)).toEqual([]);
  });

  it("D-142 · nothing else with the look of an address goes to the reader: a name of two parts, a port, an account, a file", () => {
    tell(
      "Asistencia en https://asistencia.example.org con ana@example.org, no ejemplo.org ni intranet.example.org:8080/x ni ftp://ana:clave@ftp.example.org/z ni español.example.org ni 192.168.1.10/partes ni localhost:8080/x ni a。example。org, según guía.pdf",
    );
    expect(found()).toEqual([
      [
        "https://asistencia.example.org/",
        "Asistencia en this site con … no … ni … ni … ni … ni … ni … ni … según …",
      ],
    ]);
  });

  it("D-142 · a memory full of addresses gives ten, the first ones", () => {
    tell(
      Array.from({ length: 40 }, (_, i) => `sitio número${i} https://s${i}.example.org`).join(" "),
    );
    expect(sitesOf(s).map((x) => x.address)).toEqual(
      Array.from({ length: 10 }, (_, i) => `https://s${i}.example.org/`),
    );
  });

  it("D-142 · a long sentence reaches the reader cut, and its label is his words', with no source of a mail", () => {
    tell(`La asistencia la paso en https://asistencia.example.org ${"y más cosas ".repeat(60)}`);
    const [one] = sitesOf(s);
    expect(one?.said.length).toBe(200);
    expect(one?.label).toMatchObject({
      integrity: "user",
      sources: [{ kind: "guide", id: "sites" }],
    });
  });
});
