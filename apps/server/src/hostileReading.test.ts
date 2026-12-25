import { deflateSync } from "node:zlib";
import { type CalEvent, expandAll, occurrenceDays, parseIcal } from "@boni/calendar";
import { noticesFor } from "@boni/calendar-web/src/notifications.ts";
import { htmlToText, parseMessage } from "@boni/mail";
import { cpu, TIMED, under } from "@boni/pace";
import { describe, expect, it } from "vitest";
import { ATTACHED, attachmentText, READ_MAX, readFile, TEXT_MAX } from "./fileReading.ts";
import { invitationOf } from "./invitation.ts";
import { readMail, UNREADABLE } from "./mailReading.ts";
import { readRows } from "./money/sheets.ts";
import { BOF, labelCell, numberCell, record, sst, xls } from "./money/xls.test-util.ts";
import { xlsx } from "./money/xlsx.test-util.ts";
import { flate, latin, type Obj, pdf, textPdf } from "./pdf.test-util.ts";
import { PDF_TEXT_MAX, readPdf } from "./pdf.ts";
import { ReadingWork } from "./readingWork.ts";
import { jsonBlock } from "./reshape.ts";

/**
 * What comes from outside is read within a bound of time and size, and a failure reading it never loses what brings
 * it (A-55, task 165): files, mails and calendars made to take the most, each of which hung the server, filled its
 * memory or took several times as long before (measured on the code before, 2026-12-23). Built here, invented.
 */

/** Milliseconds of this thread one hostile file, mail or calendar may take: before, most never ended. */
const BOUND = 5000;
const MB = 1_000_000;

const zeros = (n: number) => deflateSync(Buffer.alloc(n));
/** A PDF of one page: its content (4), its font F (5) and what the font or the content name (6 on). */
const page = (content: Obj, font: Obj = "<< /Type /Font /Subtype /Type1 >>", ...more: Obj[]) =>
  pdf([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Resources << /Font << /F 5 0 R >> /XObject << /X 6 0 R >> >> /Contents 4 0 R >>",
    content,
    font,
    ...more,
  ]);
const HOLA = flate("BT /F 9 Tf (hola) Tj ET");
const TYPE0 = "<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R /DescendantFonts [7 0 R] >>";
const form = (inside: string, dict = "") => ({
  dict: `/Subtype /Form ${dict} /Filter /FlateDecode`,
  data: deflateSync(latin(inside)),
});

const PDFS: Record<string, () => Uint8Array> = {
  "a font's codes past what a number tells apart": () =>
    page(
      HOLA,
      TYPE0,
      flate(`1 beginbfrange <${"F".repeat(20)}> <${"F".repeat(22)}> <0041> endbfrange`),
    ),
  "a font's map said thousands of times": () =>
    page(
      HOLA,
      TYPE0,
      flate(`1 beginbfrange ${`<0000> <FFFF> <${"0041".repeat(500)}> `.repeat(3000)} endbfrange`),
    ),
  "a width that starts past every code": () =>
    page(HOLA, TYPE0, flate(""), "<< /W [9007199254740992 9007199254740999 1] >>"),
  "every width, thousands of times": () =>
    page(HOLA, TYPE0, flate(""), `<< /W [${"0 65535 1 ".repeat(200_000)}] >>`),
  "one stream that unpacks to 70 MB, asked for 3,000 times": () =>
    pdf([
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      `<< /Type /Page /Contents [${"4 0 R ".repeat(3000)}] >>`,
      { dict: "/Filter /FlateDecode", data: zeros(70 * MB) },
    ]),
  "a drawing that draws another thousands of times": () =>
    page(
      flate("/X Do ".repeat(20_000)),
      undefined,
      form("/X Do ".repeat(5000), "/Resources << /XObject << /X 7 0 R >> >>"),
      form("(a) Tj ".repeat(5000)),
    ),
  "250,000 streams that do not say where they end": () =>
    latin(
      `%PDF-1.4\n${Array.from({ length: 250_000 }, (_, i) => `${i + 1} 0 obj <</A 1>> stream\nx endobj\n`).join("")}`,
    ),
  "zeros packed twice": () =>
    page({
      dict: "/Filter [/FlateDecode /ASCII85Decode]",
      data: deflateSync(Buffer.alloc(60 * MB, "z")),
    }),
  "one string of 60 MB": () =>
    page({
      dict: "/Filter /FlateDecode",
      data: deflateSync(Buffer.concat([latin("("), Buffer.alloc(60 * MB, "a"), latin(") Tj")])),
    }),
  "one line of eight million pieces": () =>
    page(flate(`BT /F 9 Tf [${"()".repeat(8 * MB)}] TJ ET`)),
  "millions of lists with no operator": () => page(flate("<</a 1>>[1]".repeat(4 * MB))),
  "a font's map of thirty million words and no end": () =>
    page(HOLA, TYPE0, flate("<>".repeat(30 * MB))),
  "letters that say 32 each, in the pieces of one line": () =>
    page(
      flate(`BT /F 9 Tf [${`(${"a".repeat(15_000)})`.repeat(190)}] TJ ET`),
      "<< /Type /Font /Subtype /Type1 /ToUnicode 6 0 R >>",
      flate(`1 beginbfchar <61> <${"0061".repeat(32)}> endbfchar`),
    ),
  "a page's text of 50 MB": () => page(flate(`(${"a".repeat(1000)}) Tj `.repeat(50_000))),
};

const many = (n: number, f: (i: number) => Uint8Array) => Array.from({ length: n }, (_, i) => f(i));
const SHEETS: Record<string, [string, () => Uint8Array]> = {
  "an .xls text cut in the middle of a letter": [
    "a.xls",
    () => xls([BOF, record(0xfc, [1, 0, 0, 0, 1, 0, 0, 0, 9, 0, 1, 65, 0, 66])]),
  ],
  "an .xls with 55,000 names of 64 KB": [
    "a.xls",
    () => xls([BOF, BOF], { entries: 55_000, nameLength: 65_535 }),
  ],
  "an .xls with one long text in 150,000 cells": [
    "a.xls",
    () =>
      xls([
        BOF,
        sst(["x".repeat(60_000)]),
        BOF,
        ...many(150_000, (i) => labelCell(i >> 8, i & 255, 0)),
      ]),
  ],
};

const FEED = { calendarId: "c", defaultTz: "Europe/Madrid" };
const event = (...lines: string[]) => `BEGIN:VEVENT\n${lines.join("\n")}\nEND:VEVENT\n`;
/** As many events as fit in the 10 MB a calendar may weigh. */
const events = (f: (i: number) => string) => {
  const out: string[] = [];
  for (let i = 0, size = 0; size < 10 * MB; i++) {
    const e = f(i);
    out.push(e);
    size += e.length;
  }
  return out.join("");
};
const ymd = (day: number) =>
  new Date(day * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
const NOW = Date.UTC(2026, 11, 23);
const TODAY = NOW / 86_400_000;
const FEEDS: Record<string, () => string> = {
  "one series with every day changed": () =>
    event("UID:a", "DTSTART:20000101", "RRULE:FREQ=DAILY") +
    events((i) => event("UID:a", "DTSTART:20000101", `RECURRENCE-ID:${ymd(10_957 + i)}`)),
  "thousands of series begun a century ago": () =>
    events(() => event("DTSTART:19000101", "RRULE:FREQ=DAILY")),
  "thousands of daily series, each day lasting a thousand years": () =>
    events(() => event("DTSTART:19000101", "DTEND:29000101", "RRULE:FREQ=DAILY")),
  "a zone of its own for each event": () =>
    events((i) => event(`DTSTART;TZID=Zone/${i}:20261223T100000`)),
  "series that add one day at the other end of time": () =>
    events((i) =>
      event(`UID:${i}`, "DTSTART:00010101", "RRULE:FREQ=DAILY", "RDATE;VALUE=DATE:99991230"),
    ),
  "one identifier for every event, each with its title and version": () =>
    events((i) =>
      event(
        "UID:a",
        `SUMMARY:Reunión del grupo ${i}`,
        `DTSTART:${ymd(10_957 + (i % 20_000))}`,
        `SEQUENCE:${i}`,
      ),
    ),
  "a reminder for each of 140,000 events": () =>
    events((i) =>
      event(`UID:${i}`, "SUMMARY:a", `DTSTART:20261224T1010${String(i % 60).padStart(2, "0")}Z`),
    ),
};

const BIG = 4 * MB;
const fill = (unit: string, n = BIG) => unit.repeat(Math.ceil(n / unit.length));
const mail = (head: string, body = "x") => latin(`${head}\r\n\r\n${body}`);
const MAILS: Record<string, () => unknown> = {
  "tags that never close": () => htmlToText(fill("<a")),
  "quotes that never close": () => htmlToText(fill("<a \"<a '")),
  "closing tags of nothing open": () => htmlToText(fill("<a>", BIG / 2) + fill("</b>", BIG / 2)),
  "drawings, one after another": () => htmlToText(fill("<svg></svg>")),
  "thousands of empty addresses": () => parseMessage(mail(`To: ${fill(',"" ')}"`)),
  "a header of semicolons": () => parseMessage(mail(`Content-Type: a${fill(";")}"`)),
  "a header of tabs": () => parseMessage(mail(`From: a${fill("\t")}b\r\nDate: ${fill("(")}`)),
  "a server's verdict of dashes": () =>
    parseMessage(mail(`Authentication-Results: a; ${fill("-")}`)),
};

describe("A-55 · what comes from outside is read within its bound", () => {
  const within = (what: string, read: () => unknown) => {
    const t = cpu();
    const got = read();
    under(cpu() - t, BOUND, "cpu", what);
    return got;
  };

  for (const [what, make] of Object.entries(PDFS))
    it(`a PDF with ${what}`, TIMED, () => {
      const content = make();
      expect(content.byteLength).toBeLessThan(READ_MAX);
      const text = within(what, () =>
        attachmentText({ name: "a.pdf", type: "application/pdf", content }),
      ) as string;
      expect(text.length).toBeLessThanOrEqual(PDF_TEXT_MAX * 3);
    });

  for (const [what, [name, make]] of Object.entries(SHEETS))
    it(what, TIMED, () => {
      const content = make();
      expect(content.byteLength).toBeLessThan(READ_MAX);
      const text = within(what, () => attachmentText({ name, type: "", content })) as string;
      expect(text.length).toBeLessThan(TEXT_MAX * 2);
    });

  for (const [what, make] of Object.entries(FEEDS))
    it(`a calendar with ${what}`, TIMED, () => {
      const text = make();
      within(what, () => {
        const got = parseIcal(text, FEED).events;
        expandAll(got, TODAY - 1, TODAY + 1);
        return noticesFor(got, () => ({ timed: [{ kind: "before", minutes: 10 }], allDay: [] }), {
          now: NOW,
          tz: FEED.defaultTz,
          h24: true,
          locale: "es",
        });
      });
    });

  for (const [what, read] of Object.entries(MAILS))
    it(`a mail with ${what}`, TIMED, () => void within(what, read));

  it("a note or an answer full of openings of a block", TIMED, () => {
    const text = "```json ".repeat(BIG / 8);
    within("json blocks", () => jsonBlock(text));
  });

  it(
    "the attachments of one mail share one count: fifty that take the most take as one",
    TIMED,
    () => {
      const content = (PDFS["every width, thousands of times"] as () => Uint8Array)();
      const work = new ReadingWork();
      within("fifty attachments", () => {
        for (let i = 0; i < 50; i++)
          attachmentText({ name: "a.pdf", type: "application/pdf", content }, work);
      });
      expect(work.spent).toBe(true);
      // Sheets of a few KB that unpack to some MB each.
      const blanks = xlsx(
        `<row r="1">${'<c r="A1"/>'.repeat(200)}</row>${" ".repeat(1000)}`.repeat(1200),
      );
      expect(blanks.byteLength).toBeLessThan(100_000);
      const sheets = new ReadingWork();
      within("fifty sheets", () => {
        for (let i = 0; i < 50; i++)
          attachmentText({ name: "a.xlsx", type: "", content: blanks }, sheets);
      });
      expect(sheets.spent).toBe(true);
    },
  );
});

describe("A-55 · an ordinary file, however long, is read as it was", () => {
  it("a report with 120,000 marks of its outline, packed as writers pack them", () => {
    const N = 120_000;
    const PER = 200;
    const FIRST = 10;
    const packs = Array.from({ length: N / PER }, (_, k) => {
      const elems = Array.from(
        { length: PER },
        () => "<</S /P /P 9 0 R /K [0 1 2] /Pg 3 0 R /A 8 0 R>>",
      );
      let at = 0;
      const head = elems.map((e, i) => {
        const said = `${1000 + k * PER + i} ${at}`;
        at += e.length + 1;
        return said;
      });
      const first = `${head.join(" ")} `;
      return {
        dict: `/Type /ObjStm /N ${PER} /First ${first.length} /Filter /FlateDecode`,
        data: deflateSync(latin(first + elems.join(" "))),
      };
    });
    const r = readPdf(
      pdf([
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Resources << /Font << /F 5 0 R >> >> /Contents 4 0 R >>",
        HOLA,
        "<< /Type /Font /Subtype /Type1 >>",
        ...Array.from({ length: FIRST - 6 }, () => null),
        ...packs,
      ]),
    );
    expect([r.text, r.pages, r.cut]).toEqual(["hola", 1, false]);
  });

  it("thirty small sheets of one mail, all of them", () => {
    const work = new ReadingWork();
    for (let i = 0; i < 30; i++)
      expect(
        attachmentText({ name: "a.csv", type: "", content: latin(`Fecha;Total\n1;${i}`) }, work),
      ).toBe(`Fecha\tTotal\n1\t${i}`);
  });

  it("a sheet after three damaged ones and three too large", () => {
    const good = xlsx('<row r="1"><c r="A1"><v>5</v></c></row>');
    const damaged = good.slice();
    damaged.fill(255, 40, 60);
    const large = xlsx(`<row r="1"><c r="A1"><v>1</v></c></row>${" ".repeat(9 * MB)}`);
    const work = new ReadingWork();
    const read = (content: Uint8Array) =>
      attachmentText({ name: "a.xlsx", type: "", content }, work);
    expect([damaged, damaged, damaged, large, large, large, good].map(read)).toEqual([
      ...Array.from({ length: 6 }, () => ""),
      "5",
    ]);
  });

  it("a sheet that starts far from its corner gives its text", () => {
    const far = `${",".repeat(40_000)}\n`.repeat(2);
    const text = attachmentText({ name: "a.csv", type: "", content: latin(`${far}Total,3`) });
    expect(text.trim()).toBe("Total\t3");
    expect(readFile("a.csv", "text/csv", latin(`${far}Total,3`)).text).toBe("Total\t3");
  });

  it("a letter with 9 MB of pictures inside keeps all its words, and a letter to 1,500 people its first ones", () => {
    const image = `<img src="data:image/png;base64,${"iVBORw0K".repeat((9 * MB) / 8)}">`;
    expect(htmlToText(`<p>Hola</p>${image}<p>El jueves</p>`)).toMatchObject({
      text: "Hola\n\nEl jueves",
      cut: false,
    });
    const to = Array.from({ length: 1500 }, (_, i) => `"Ejemplo, Ana" <ana${i}@example.com>`);
    const m = parseMessage(
      mail(`From: =?utf-8?Q?Ana_Ejemplo=0A?= <ana@example.com>\r\nTo: ${to.join(",\r\n ")}`),
    );
    expect(m.to).toHaveLength(100);
    expect(m.to[99]).toEqual({ name: "Ejemplo, Ana", address: "ana99@example.com" });
    expect(m.from).toEqual([{ name: "Ana Ejemplo", address: "ana@example.com" }]);
  });
});

describe("A-55 · what a bound cuts, and what a failure leaves", () => {
  it("a PDF stopped halfway gives what it had read, and says it is cut", () => {
    const r = readPdf(
      page(
        flate(`(Factura) Tj ${"/X Do ".repeat(20_000)}`),
        undefined,
        form("(a) Tj ".repeat(5000)),
      ),
    );
    expect(r.cut).toBe(true);
    expect(r.text.startsWith("Factura")).toBe(true);
    const small = readPdf(textPdf(["Factura 1", "Total 3 €"]));
    expect([small.text, small.cut]).toEqual(["Factura 1\nTotal 3 €", false]);
    expect(readPdf(textPdf(["Factura 1"]), new ReadingWork(10))).toMatchObject({
      text: "",
      cut: true,
    });
  });

  it("a cell of a sheet is cut where a sheet's program cuts it, and the rows after it are read", () => {
    const rows = readRows(latin(`a,"${"b".repeat(100_000)}"\nc,d`), "a.csv", ATTACHED);
    expect([rows.length, String(rows[0]?.[1]).length, rows[1]]).toEqual([2, 32_767, ["c", "d"]]);
  });

  it("numbers no reader can use are not one: a row of −1 bytes, a letter past the last", () => {
    const wrong = {
      dict: "/Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns -1 >>",
      data: zeros(1000),
    };
    expect(readPdf(page(wrong)).text).toBe("");
    const letters = "<< /Type /Font /Encoding << /Differences [104 /uFFFFFF /o] >> >>";
    expect(readPdf(page(HOLA, letters)).text).toContain("ola");
  });

  it("an .xls is read; one with a false count of texts or a broken one gives nothing, and no error", () => {
    const cells = [BOF, labelCell(0, 0, 0), labelCell(0, 1, 1), numberCell(2, 1, 12.5)];
    const honest = readRows(xls([BOF, sst(["Fecha", "Café"]), ...cells]), "a.xls", ATTACHED);
    expect(honest[0]).toEqual(["Fecha", "Café"]);
    const lying = xls([BOF, sst(["Fecha", "Café"], 0xffffffff), ...cells]);
    expect(readFile("a.xls", "", lying).state).toBe("unreadable");
    const broken = xls([BOF, record(0xfc, [1, 0, 0, 0, 1, 0, 0, 0, 9, 0, 1, 65, 0, 66])]);
    expect(readFile("a.xls", "", broken).state).toBe("unreadable");
  });

  it("a series is the same read from its start or from the days asked", () => {
    const series = (when: Partial<CalEvent>, rule: string): CalEvent => ({
      ...(parseIcal(event("UID:a", "DTSTART:20000131", `RRULE:${rule}`), FEED)
        .events[0] as CalEvent),
      ...when,
    });
    for (const rule of [
      "FREQ=DAILY;INTERVAL=3",
      "FREQ=DAILY;COUNT=5000",
      "FREQ=WEEKLY;BYDAY=MO,TH;INTERVAL=2;COUNT=2500",
      "FREQ=MONTHLY",
      "FREQ=YEARLY;UNTIL=20251231",
    ]) {
      const e = series({ exdates: [TODAY] }, rule);
      const all = occurrenceDays(e, Number.NEGATIVE_INFINITY, TODAY + 400);
      for (const from of [TODAY - 4000, TODAY - 1, TODAY + 300])
        expect(occurrenceDays(e, from, TODAY + 400), rule).toEqual(all.filter((d) => d >= from));
    }
  });

  it("an event that would end after every calendar's last year stops there, and breaks nothing", () => {
    const text = event(
      "UID:a",
      "SUMMARY:Curso",
      "DTSTART:20261224T101010Z",
      "DURATION:P99999999999999W",
    );
    const [e] = parseIcal(text, FEED).events;
    expect(e?.when.kind === "timed" && Number.isFinite(new Date(e.when.end).getTime())).toBe(true);
    expect(expandAll([e as CalEvent], TODAY, TODAY + 1)).toHaveLength(1);
    expect(invitationOf(text, "Europe/Madrid")?.title).toBe("Curso");
  });

  it("a mail whose reading fails is kept with its headers, or with the words that say so", () => {
    const raw = latin(
      "From: Ana <ana.ejemplo@example.com>\r\nSubject: Hola\r\nMessage-ID: <a1@example.com>\r\n\r\nTexto.",
    );
    expect(readMail(raw, false)).toMatchObject({ subject: "Hola", text: "Texto." });
    const body = readMail(raw, false, (r, ...rest) => {
      if (Buffer.from(r).includes("Texto")) throw new RangeError("too deep");
      return parseMessage(r, ...rest);
    });
    expect(body).toMatchObject({ subject: "Hola", messageId: "a1@example.com", text: UNREADABLE });
    const all = readMail(raw, false, () => {
      throw new RangeError("too deep");
    });
    expect(all).toMatchObject({ subject: "", messageId: "", attachments: [], text: UNREADABLE });
  });
});
