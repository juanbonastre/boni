import { MAX_TEXT } from "@boni/entities";
import { describe, expect, it } from "vitest";
import { translator } from "../i18n.ts";
import type { DataValue } from "./agent.ts";
import {
  cellText,
  completeUrl,
  dayInWords,
  problemText,
  readCell,
  withCentury,
} from "./cellInput.ts";
import { groupText } from "./cellText.ts";
import type { FormComponent } from "./contract.ts";
import { clientErrors, payload } from "./formLogic.ts";

const field = (type: string) => ({ id: "f_x", name: "X", type });
const read = (type: string, text: string, lang = "es", more = {}) =>
  readCell(field(type), text, { lang, ...more });
const ok = (value: DataValue) => ({ ok: true, value });
const no = (problem: string) => ({ ok: false, problem });

describe("what is typed in a cell", () => {
  it("problem 11 · only an emptied field clears; what does not read is refused", () => {
    for (const type of ["number", "money", "duration", "date", "datetime", "text", "email"])
      expect(read(type, " ")).toEqual(ok(null));
    expect(read("number", "doce")).toEqual(no("number"));
    expect(read("money", "e")).toEqual(no("number"));
    expect(read("duration", "doce")).toEqual(no("duration"));
    // The browser gives '' for a day half typed or that does not exist, and says so apart.
    for (const type of ["date", "datetime"])
      expect(read(type, "", "es", { unreadable: true })).toEqual(no("date"));
    expect(read("time", "", "es", { unreadable: true })).toEqual(no("time"));
    expect(read("date", "2027-02-29")).toEqual(no("date"));
  });

  it("problem 29 · a year of two digits is this century's, as in Boni Calendar; one of three is refused", () => {
    expect(withCentury("0026-12-24")).toBe("2026-12-24");
    expect(read("date", "0026-12-24")).toEqual(ok("2026-12-24"));
    expect(read("date", "1999-12-24")).toEqual(ok("1999-12-24"));
    expect(read("date", "0202-12-24")).toEqual(no("date"));
    const at = read("datetime", "0026-12-24T10:00");
    expect(at.ok && String(at.value)).toMatch(/^2026-12-2/);
    expect(read("datetime", "0202-12-24T10:00")).toEqual(no("date"));
  });

  it("problem 29 · a day with its hour opens as the hour its cell shows, so correcting the day keeps it", () => {
    const zone = process.env.TZ;
    process.env.TZ = "Europe/Madrid";
    try {
      const text = cellText(field("datetime"), "2026-11-05T09:00:00.000Z", "es");
      expect(text).toBe("2026-11-05T10:00");
      expect(read("datetime", text)).toEqual(ok("2026-11-05T09:00:00.000Z"));
      expect(cellText(field("datetime"), "2026-07-05T22:30:00.000Z", "es")).toBe(
        "2026-07-06T00:30",
      );
    } finally {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    }
  });

  it("problem 29 · a form's date is sent with its century, and a date that is none is said", () => {
    const form = {
      type: "form",
      fields: [{ id: "date", type: "date", label: "Fecha", required: true }],
    } as unknown as FormComponent;
    expect(payload(form, { date: "0026-12-24" }, "es")).toEqual({ date: "2026-12-24" });
    expect(clientErrors(form, { date: "0026-12-24" }, "es")).toEqual({});
    expect(clientErrors(form, { date: "" }, "es")).toEqual({ date: "required" });
    expect(clientErrors(form, { date: "" }, "es", ["date"])).toEqual({ date: "bad-date" });
    expect(clientErrors(form, { date: "0202-12-24" }, "es")).toEqual({ date: "bad-date" });
  });

  it("problem 31 · an amount keeps its currency and reads back as its cell shows it", () => {
    const was = { amount: 3, currency: "EUR" };
    expect(read("money", "2.500", "es", { was })).toEqual(ok({ amount: 2500, currency: "EUR" }));
    expect(read("money", "2,500", "en", { was })).toEqual(ok({ amount: 2500, currency: "EUR" }));
    expect(read("money", "-1.234,50 €")).toEqual(ok({ amount: -1234.5, currency: "EUR" }));
    expect(read("money", "-€1,234.50", "en")).toEqual(ok({ amount: -1234.5, currency: "EUR" }));
    // A sign between the figures is no thousands: «12€50» is not 1250 (D-151).
    for (const text of ["12€50", "12 € 50", "12EUR50"])
      expect(read("money", text), text).toEqual(no("number"));
    // Another currency's sign is not dropped in silence.
    expect(read("money", "$50", "en", { was })).toEqual(no("number"));
    expect(cellText(field("money"), { amount: 1.5, currency: "EUR" }, "es")).toBe("1,5");
    expect(cellText(field("duration"), 90, "es")).toBe("1h 30min");
  });

  it("a group's heading is its record's name; one with no name says so, never its id (task 336)", () => {
    const head = (name?: string) =>
      groupText({ name: "Compañía", type: "relation" }, "e_01", name, translator("es"), "es");
    expect(head("Luz del Norte")).toBe("Luz del Norte");
    expect(head("")).toBe("Sin título");
    expect(head()).toBe("un registro");
  });

  it("problem 12 · a web without its scheme is completed; what the server would refuse is refused here", () => {
    expect(completeUrl("ejemplo.com")).toBe("https://ejemplo.com");
    expect(read("url", "ejemplo.com/a?b=1")).toEqual(ok("https://ejemplo.com/a?b=1"));
    expect(read("url", "ejemplo.com:8080")).toEqual(ok("https://ejemplo.com:8080"));
    expect(read("url", "http://ejemplo.com")).toEqual(ok("http://ejemplo.com"));
    for (const x of ["ejemplo", "1.5", "hola.adios no", "javascript:alert(1)", "ana@ejemplo.com"])
      expect(read("url", x), x).toEqual(no("url"));
    expect(read("email", "ana@ejemplo")).toEqual(no("email"));
    expect(read("email", "ejemplo.ana@example.com").ok).toBe(true);
    expect(read("phone", "600 123 456 ext 2")).toEqual(no("phone"));
    expect(read("phone", "+34 600 000 000").ok).toBe(true);
  });

  it("problem 21 · a text over the limit is refused, and the limit said", () => {
    expect(read("text", "x".repeat(MAX_TEXT)).ok).toBe(true);
    expect(read("text", "x".repeat(MAX_TEXT + 1))).toEqual(no("long"));
    expect(read("longtext", "x".repeat(MAX_TEXT + 1)).ok).toBe(true);
    expect(problemText(translator("es"), "long", field("text"), "es")).toBe(
      "Máximo 10.000 caracteres",
    );
    expect(problemText(translator("en"), "long", field("text"), "en")).toBe(
      "Maximum 10,000 characters",
    );
  });

  it("problem 304 · a day is taken in words, as Boni Calendar's quick create reads them, when it is all that is written", () => {
    // 22 December 2026 is a Tuesday.
    const say = (text: string, lang = "es") => dayInWords(text, lang, "2026-12-22");
    expect(say("mañana")).toBe("2026-12-23");
    expect(say("Hoy")).toBe("2026-12-22");
    expect(say("el viernes")).toBe("2026-12-25");
    expect(say("en 3 días")).toBe("2026-12-25");
    expect(say("3 de marzo")).toBe("2027-03-03");
    expect(say("tomorrow", "en")).toBe("2026-12-23");
    // With the words that go before a date, or after it (D-151).
    expect(say("el 3 de marzo")).toBe("2027-03-03");
    expect(say("el próximo viernes")).toBe("2026-12-25");
    expect(say("el viernes que viene")).toBe("2026-12-25");
    expect(say("para mañana.")).toBe("2026-12-23");
    expect(say("on dec 30", "en")).toBe("2026-12-30");
    expect(say("this friday", "en")).toBe("2026-12-25");
    expect(say("el mar")).toBeNull();
    // Several days are not one (D-162).
    expect(say("del 28 de diciembre al 3 de enero")).toBeNull();
    expect(say("del lunes al viernes")).toBeNull();
    for (const more of ["dentista mañana", "mañana a las 10", "mañana 9-10", "pronto", "202", ""])
      expect(say(more), more).toBeNull();
    expect(read("date", "mañana").ok).toBe(true);
    expect(read("date", "algún día")).toEqual(no("date"));
  });
});
