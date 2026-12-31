import type { Role } from "../../src/models.ts";
import type { ModelProvider, Usage } from "../../src/providers.ts";
import { delimit } from "../../src/readers.ts";
import {
  checkReadMessage,
  leftCount,
  MODULES,
  readMessagePiecePrompt,
  readMessagePrompt,
  readMessageSchema,
  weekdayOf,
} from "../../src/reading.ts";
import { callFail, type Failed, miss } from "./fails.ts";
import {
  DAYS,
  KNOWN,
  ME,
  READER_CASES,
  type ReaderCase,
  SITE_CASES,
  SITES,
  TODAY,
} from "./readerCases.ts";
import type { EvalResult } from "./types.ts";

/**
 * How well a model reads mail as the reader `read_message` (docs/nucleo.md 7.4b): each invented case read `runs`
 * times, right when it keeps what the user should get, nothing it should not, and the right day. The security
 * does not depend on it (the code keeps only what the recipient does; everything is proposed): it measures
 * whether a model reads well enough for the role.
 */
export async function evalReader(
  p: ModelProvider,
  /** `who`: the use measured (the reviewer reads the reader's cases), the one a failed case names. `sites`: as «Leer correo»
   *  asks it of an account that has told Boni of websites of its own (D-142), with the cases for that; by hand only. */
  o: { runs?: number; who?: Role; sites?: boolean } = {},
): Promise<EvalResult> {
  const who = o.who ?? "reader";
  const runs = o.runs ?? 1;
  const sites = o.sites ? SITES : [];
  const system = o.sites ? readMessagePiecePrompt(MODULES, true) : readMessagePrompt(MODULES);
  const knownOf = (c: ReaderCase): object => {
    const titles = KNOWN[c.name];
    if (!titles) return {};
    if (!o.sites) return { known: titles };
    const d = delimit(titles.join("\n"));
    return { known: { marker: d.marker, content: d.text } };
  };
  const where = (c: ReaderCase) => (c.to.includes(ME) ? "to" : c.cc?.includes(ME) ? "cc" : "group");
  const content = (c: ReaderCase) =>
    [`De: ${c.from}`, `Para: ${c.to}`, ...(c.cc ? [`Cc: ${c.cc}`] : []), `Asunto: ${c.subject}`]
      .join("\n")
      .concat(`\n\n${c.body}`);
  const out: EvalResult = { right: 0, total: 0, wrong: 0, cost: 0, tokens: 0, cases: [] };
  for (const c of o.sites ? [...READER_CASES, ...SITE_CASES] : READER_CASES)
    for (let i = 0; i < runs; i++) {
      out.total++;
      const { marker, text } = delimit(content(c));
      let kept: {
        module: string;
        title: string;
        due: string | null;
        start: string | null;
        end: string | null;
        site?: number;
      }[] = [];
      let problem = "";
      let failed: Failed | undefined;
      try {
        const r = await p.complete({
          role: "reader",
          system,
          input: {
            marker,
            today: TODAY,
            weekday: weekdayOf(TODAY),
            user_in: where(c),
            ...(sites.length ? { sites: sites.map((said, i) => ({ n: i + 1, said })) } : {}),
            content: text,
            ...knownOf(c),
          },
          schema: readMessageSchema(MODULES, sites.length),
          maxTokens: 4000,
        });
        out.tokens += r.usage.input + r.usage.output;
        out.cost += r.usage.cost ?? 0;
        const checked = checkReadMessage(r.json, MODULES, sites.length);
        // As the server judges it (task 345): what is good is kept, and nothing of it is no answer.
        if (!checked || (!checked.reading.all.length && leftCount(checked.left))) {
          problem = "invalid answer";
          failed = { who, what: "invalid-answer" };
        } else kept = checked.reading.all;
      } catch (e) {
        problem = String((e as { code?: string }).code ?? "failed");
        failed = callFail(problem, who);
        // An answer that came back but could not be read was paid for all the same (task 132).
        const u = (e as { usage?: Usage }).usage;
        if (u) {
          out.tokens += u.input + u.output;
          out.cost += u.cost ?? 0;
        }
      }
      const titles = (m: string) => kept.filter((k) => k.module === m).map((k) => k.title);
      const missing = [
        ...(c.tasks ?? []).filter((re) => !titles("tasks").some((t) => re.test(t))),
        ...(c.events ?? []).filter((re) => !titles("events").some((t) => re.test(t))),
      ];
      const wrong = kept.filter((k) => (c.never ?? []).some((re) => re.test(k.title)));
      const day = DAYS[c.name];
      const badDay = day && kept[0] && kept[0].due !== day ? `day ${kept[0].due}` : "";
      // The hours the case gives must come back as such (12-hour times converted).
      const badTime =
        kept[0] && ((c.start && kept[0].start !== c.start) || (c.end && kept[0].end !== c.end))
          ? `hours ${kept[0].start ?? "none"}–${kept[0].end ?? "none"}`
          : "";
      const odd = o.sites ? kept.find((k) => k.site !== c.site) : undefined;
      const badSite = odd ? `site ${odd.site ?? "none"}` : "";
      const ok = !problem && !missing.length && !wrong.length && !badDay && !badTime && !badSite;
      if (ok) out.right++;
      else if (wrong.length) out.wrong++;
      // The grader's kind, a fixed code the page says in words; the English detail is for the logs.
      const graded = badDay
        ? miss("wrong", badDay)
        : badTime
          ? miss("wrong", badTime)
          : wrong.length
            ? miss("extra", "kept what it should not")
            : missing.length
              ? miss("missing", "missed one")
              : badSite
                ? miss("wrong", badSite)
                : null;
      if (!failed && graded) failed = { who, what: graded.kind };
      out.cases.push({
        name: c.name,
        ok,
        note: problem || graded?.detail || "",
        ...(!ok && failed ? { failed } : {}),
      });
    }
  return out;
}
