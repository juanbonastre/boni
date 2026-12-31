/**
 * What a card of the Bandeja says of an invitation in words (task 288): from when to when, how it repeats, what of it
 * the collection does not keep, and what a change does to a series. Text only: the card paints it.
 */
import type { FollowSaid, InvitationSaid, RuleSaid, SpanSaid } from "./agent.ts";

type T = (key: string, vars?: Record<string, string | number>) => string;
type Day = (day: string) => string;

/** «mié 11 nov, 22:00 – jue 12 nov, 01:30». */
export function spanText(day: Day, s: SpanSaid): string {
  const at = (d: string, time: string | null) => [day(d), time].filter(Boolean).join(", ");
  if (!s.day) return "";
  if (s.endDay) return `${at(s.day, s.start)} – ${at(s.endDay, s.end)}`;
  return `${at(s.day, s.start)}${s.start && s.end ? `–${s.end}` : ""}`;
}

/** «Se repite cada semana, lunes y miércoles, hasta el mié 2 dic». */
export function repeatsText(t: T, day: Day, lang: string, r: RuleSaid | null): string {
  if (!r) return t("inbox.repeats.days");
  const every =
    r.interval > 1
      ? t(`inbox.repeats.${r.freq}.n`, { n: r.interval })
      : t(`inbox.repeats.${r.freq}`);
  const locale = lang === "en" ? "en-GB" : "es-ES";
  // 2023-01-01 was a Sunday, the day the rule counts from.
  const name = (d: number) =>
    new Intl.DateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(
      new Date(`2023-01-0${d + 1}T12:00:00Z`),
    );
  const list = (names: string[]) => new Intl.ListFormat(locale).format(names);
  const names = [...r.byWeekday].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map(name);
  const nth = (n: number, day: string) =>
    t(`inbox.repeats.nth.${n < 0 ? "last" : n}`, { day }).trim();
  // «El segundo y el cuarto martes»; of two weekdays, each with its own.
  const one = r.on?.every((x) => x.wd === r.on?.[0]?.wd) ? r.on[0]?.wd : undefined;
  const several = r.on?.map(({ n, wd }) =>
    wd !== null
      ? nth(n, one === undefined ? name(wd) : "")
      : n < 0
        ? t("inbox.repeats.date.last")
        : t("inbox.repeats.date", { n }),
  );
  const monthly = several
    ? [list(several), typeof one === "number" ? name(one) : ""].filter(Boolean).join(" ")
    : r.nth && nth(r.nth, names[0] ?? "");
  const on = r.freq === "weekly" ? list(names) : monthly;
  return [every, on, r.until ? t("inbox.repeats.until", { day: day(r.until) }) : ""]
    .filter(Boolean)
    .join(", ");
}

/** The lines a card to create adds: where it is, how it repeats, and what of the invitation is left out. */
export function invitationLines(t: T, day: Day, lang: string, i: InvitationSaid): string[] {
  const { repeats: r, until, endKept, where, hourLost } = i;
  return [
    ...(where ? [t("inbox.where", { where })] : []),
    ...(hourLost ? [t("inbox.hour.notKept", { hour: hourLost })] : []),
    ...(r ? [repeatsText(t, day, lang, r.lost ? null : r.rule)] : []),
    ...(r?.lost ? [t("inbox.repeats.lost")] : r && !r.kept ? [t("inbox.repeats.notKept")] : []),
    ...(until && !endKept ? [t("inbox.until.notKept")] : []),
  ];
}

/** What a change does to the rest of the series: «Toda la serie desde hoy: 3 se mueven, 1 se quita». */
export function seriesText(t: T, all: NonNullable<FollowSaid["all"]>): string {
  const said = (["move", "take", "add"] as const).flatMap((k) =>
    all[k] ? [t(`inbox.follow.${k}.${all[k] === 1 ? "one" : "n"}`, { n: all[k] })] : [],
  );
  const whole = t("inbox.follow.all");
  return said.length ? `${whole}: ${said.join(", ")}` : whole;
}
