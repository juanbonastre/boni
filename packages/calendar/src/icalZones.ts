/**
 * What clock a name of a feed is (`TZID`): an IANA zone's, Outlook's and Exchange's own («Romance Standard Time»), one
 * with a prefix, or one the feed describes itself (`VTIMEZONE`). Read as the calendar's own, a name not known put an
 * event hours away from its time (task 278, D-95).
 */
import { daysFromCivil, MS_DAY, MS_HOUR, tzOffsetMs } from "./time.ts";

/** Windows' zones and the IANA one each is, as Unicode's CLDR pairs them (`windowsZones.xml`, territory 001). */
const WINDOWS = new Map(
  `
Dateline Standard Time=Etc/GMT+12
UTC-11=Etc/GMT+11
Aleutian Standard Time=America/Adak
Hawaiian Standard Time=Pacific/Honolulu
Marquesas Standard Time=Pacific/Marquesas
Alaskan Standard Time=America/Anchorage
UTC-09=Etc/GMT+9
Pacific Standard Time (Mexico)=America/Tijuana
UTC-08=Etc/GMT+8
Pacific Standard Time=America/Los_Angeles
US Mountain Standard Time=America/Phoenix
Mountain Standard Time (Mexico)=America/Mazatlan
Mountain Standard Time=America/Denver
British Columbia Standard Time=America/Vancouver
Yukon Standard Time=America/Whitehorse
Alberta Standard Time=America/Edmonton
Central America Standard Time=America/Guatemala
Central Standard Time=America/Chicago
Easter Island Standard Time=Pacific/Easter
Central Standard Time (Mexico)=America/Mexico_City
Canada Central Standard Time=America/Regina
Manitoba Standard Time=America/Winnipeg
SA Pacific Standard Time=America/Bogota
Eastern Standard Time (Mexico)=America/Cancun
Eastern Standard Time=America/New_York
Haiti Standard Time=America/Port-au-Prince
Cuba Standard Time=America/Havana
US Eastern Standard Time=America/Indianapolis
Turks And Caicos Standard Time=America/Grand_Turk
Paraguay Standard Time=America/Asuncion
Atlantic Standard Time=America/Halifax
Venezuela Standard Time=America/Caracas
Central Brazilian Standard Time=America/Cuiaba
SA Western Standard Time=America/La_Paz
Pacific SA Standard Time=America/Santiago
Newfoundland Standard Time=America/St_Johns
Tocantins Standard Time=America/Araguaina
E. South America Standard Time=America/Sao_Paulo
SA Eastern Standard Time=America/Cayenne
Argentina Standard Time=America/Buenos_Aires
Greenland Standard Time=America/Godthab
Montevideo Standard Time=America/Montevideo
Magallanes Standard Time=America/Punta_Arenas
Saint Pierre Standard Time=America/Miquelon
Bahia Standard Time=America/Bahia
UTC-02=Etc/GMT+2
Azores Standard Time=Atlantic/Azores
Cape Verde Standard Time=Atlantic/Cape_Verde
UTC=Etc/UTC
GMT Standard Time=Europe/London
Greenwich Standard Time=Atlantic/Reykjavik
Sao Tome Standard Time=Africa/Sao_Tome
Morocco Standard Time=Africa/Casablanca
W. Europe Standard Time=Europe/Berlin
Central Europe Standard Time=Europe/Budapest
Romance Standard Time=Europe/Paris
Central European Standard Time=Europe/Warsaw
W. Central Africa Standard Time=Africa/Lagos
Jordan Standard Time=Asia/Amman
GTB Standard Time=Europe/Bucharest
Middle East Standard Time=Asia/Beirut
Egypt Standard Time=Africa/Cairo
E. Europe Standard Time=Europe/Chisinau
Syria Standard Time=Asia/Damascus
West Bank Standard Time=Asia/Hebron
South Africa Standard Time=Africa/Johannesburg
FLE Standard Time=Europe/Kiev
Israel Standard Time=Asia/Jerusalem
South Sudan Standard Time=Africa/Juba
Kaliningrad Standard Time=Europe/Kaliningrad
Sudan Standard Time=Africa/Khartoum
Libya Standard Time=Africa/Tripoli
Namibia Standard Time=Africa/Windhoek
Arabic Standard Time=Asia/Baghdad
Turkey Standard Time=Europe/Istanbul
Arab Standard Time=Asia/Riyadh
Belarus Standard Time=Europe/Minsk
Russian Standard Time=Europe/Moscow
E. Africa Standard Time=Africa/Nairobi
Iran Standard Time=Asia/Tehran
Arabian Standard Time=Asia/Dubai
Astrakhan Standard Time=Europe/Astrakhan
Azerbaijan Standard Time=Asia/Baku
Russia Time Zone 3=Europe/Samara
Mauritius Standard Time=Indian/Mauritius
Saratov Standard Time=Europe/Saratov
Georgian Standard Time=Asia/Tbilisi
Volgograd Standard Time=Europe/Volgograd
Caucasus Standard Time=Asia/Yerevan
Afghanistan Standard Time=Asia/Kabul
West Asia Standard Time=Asia/Tashkent
Ekaterinburg Standard Time=Asia/Yekaterinburg
Pakistan Standard Time=Asia/Karachi
Qyzylorda Standard Time=Asia/Qyzylorda
India Standard Time=Asia/Calcutta
Sri Lanka Standard Time=Asia/Colombo
Nepal Standard Time=Asia/Katmandu
Central Asia Standard Time=Asia/Bishkek
Bangladesh Standard Time=Asia/Dhaka
Omsk Standard Time=Asia/Omsk
Myanmar Standard Time=Asia/Rangoon
SE Asia Standard Time=Asia/Bangkok
Altai Standard Time=Asia/Barnaul
W. Mongolia Standard Time=Asia/Hovd
North Asia Standard Time=Asia/Krasnoyarsk
N. Central Asia Standard Time=Asia/Novosibirsk
Tomsk Standard Time=Asia/Tomsk
China Standard Time=Asia/Shanghai
North Asia East Standard Time=Asia/Irkutsk
Singapore Standard Time=Asia/Singapore
W. Australia Standard Time=Australia/Perth
Taipei Standard Time=Asia/Taipei
Ulaanbaatar Standard Time=Asia/Ulaanbaatar
Aus Central W. Standard Time=Australia/Eucla
Transbaikal Standard Time=Asia/Chita
Tokyo Standard Time=Asia/Tokyo
North Korea Standard Time=Asia/Pyongyang
Korea Standard Time=Asia/Seoul
Yakutsk Standard Time=Asia/Yakutsk
Cen. Australia Standard Time=Australia/Adelaide
AUS Central Standard Time=Australia/Darwin
E. Australia Standard Time=Australia/Brisbane
AUS Eastern Standard Time=Australia/Sydney
West Pacific Standard Time=Pacific/Port_Moresby
Tasmania Standard Time=Australia/Hobart
Vladivostok Standard Time=Asia/Vladivostok
Lord Howe Standard Time=Australia/Lord_Howe
Bougainville Standard Time=Pacific/Bougainville
Russia Time Zone 10=Asia/Srednekolymsk
Magadan Standard Time=Asia/Magadan
Norfolk Standard Time=Pacific/Norfolk
Sakhalin Standard Time=Asia/Sakhalin
Central Pacific Standard Time=Pacific/Guadalcanal
Russia Time Zone 11=Asia/Kamchatka
New Zealand Standard Time=Pacific/Auckland
UTC+12=Etc/GMT-12
Fiji Standard Time=Pacific/Fiji
Chatham Islands Standard Time=Pacific/Chatham
UTC+13=Etc/GMT-13
Tonga Standard Time=Pacific/Tongatapu
Samoa Standard Time=Pacific/Apia
Line Islands Standard Time=Pacific/Kiritimati
`
    .trim()
    .split("\n")
    .map((l) => {
      const [name = "", zone = ""] = l.split("=");
      return [name.toLowerCase(), zone] as const;
    }),
);

/** Different zones one feed may name or describe, and the length of a name. */
const ZONES_MAX = 200;
const NAME_MAX = 200;
/** The year whose clocks a description is compared with: any of today's rules. */
const YEAR = 2026;

/** One line of a description: `DTSTART`, `TZOFFSETTO` or `RRULE`, with its value. */
interface Clock {
  start: string;
  offset: number | null;
  rule: string;
}
/** A `VTIMEZONE` as the feed writes it. */
export interface ZoneText {
  id: string;
  location: string;
  standard: Clock[];
  daylight: Clock[];
}

/** What was asked already: every row of a calendar whose events say their zone asks, each time it is read. */
const asked = new Map<string, boolean>();
const ASKED_MAX = 1_000;
export const isZone = (tz: string): boolean => {
  let is = asked.get(tz);
  if (is === undefined) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      is = true;
    } catch {
      is = false;
    }
    if (asked.size >= ASKED_MAX) asked.clear();
    asked.set(tz, is);
  }
  return is;
};

/** "+0200" or "-033000" in milliseconds. */
export function offsetOf(text: string): number | null {
  const m = /^([+-])(\d{2})(\d{2})(\d{2})?$/.exec(text.trim());
  if (!m) return null;
  const ms = ((Number(m[2]) * 60 + Number(m[3])) * 60 + Number(m[4] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

const yearOf = (stamp: string) => Number(stamp.slice(0, 4)) || 0;
/** The one that rules last: of those written, the one that begins the latest. */
const lastOf = (clocks: readonly Clock[]) =>
  clocks.reduce<Clock | null>((a, b) => (a && a.start > b.start ? a : b), null);

/** The first month whose 15th day comes after the clock changes: no change is told apart from its neighbours nearer. */
function monthAfter(c: Clock): number {
  const nth = /BYDAY=(-?\d)/i.exec(c.rule)?.[1];
  const month = Number(/BYMONTH=(\d{1,2})/i.exec(c.rule)?.[1] ?? c.start.slice(4, 6)) || 1;
  const late = nth ? Number(nth) < 0 || Number(nth) > 2 : Number(c.start.slice(6, 8)) > 15;
  return (month - 1 + (late ? 1 : 0)) % 12;
}

/** The offset on the 15th of each month of the clock a feed describes; null when it does not say it. */
function monthsOf(z: ZoneText): number[] | null {
  const std = lastOf(z.standard) ?? lastOf(z.daylight);
  if (!std || std.offset === null) return null;
  const dst = z.standard.length ? lastOf(z.daylight) : null;
  const out = Array<number>(12).fill(std.offset);
  if (!dst || dst.offset === null) return out;
  // A summer time it had once, and no more.
  const until = /UNTIL=(\d{4})/i.exec(dst.rule)?.[1];
  const still = until
    ? Number(until) > yearOf(std.start)
    : !!dst.rule || yearOf(dst.start) >= yearOf(std.start) - 1;
  if (!still) return out;
  const to = monthAfter(std);
  for (let m = monthAfter(dst), n = 0; m !== to && n < 12; m = (m + 1) % 12, n++)
    out[m] = dst.offset;
  return out;
}

const known = new Map<string, string>();
const monthsKey = (months: readonly number[]) => months.join(" ");
const keyOf = (zone: string) =>
  monthsKey(
    Array.from({ length: 12 }, (_, m) => tzOffsetMs(daysFromCivil(YEAR, m + 1, 15) * MS_DAY, zone)),
  );

/** The zone whose clock is the one described: `near` when it is that one, else the first alike. */
function zoneLike(z: ZoneText, near: string): string | null {
  const months = monthsOf(z);
  if (!months) return null;
  const key = monthsKey(months);
  if (keyOf(near) === key) return near;
  // No summer time: the bare offset, whose sign is written the other way round. A place with that clock today may have
  // had another some years ago.
  const hours = (months[0] ?? 0) / MS_HOUR;
  const bare = `Etc/GMT${hours > 0 ? "-" : "+"}${Math.abs(hours)}`;
  if (new Set(months).size === 1 && Number.isInteger(hours) && isZone(bare)) return bare;
  if (!known.size)
    for (const zone of WINDOWS.values()) {
      const k = keyOf(zone);
      if (!known.has(k)) known.set(k, zone);
    }
  return known.get(key) ?? null;
}

/** The zones one feed names. Asking costs, so past `ZONES_MAX` different names a new one is not known. */
export class FeedZones {
  private readonly names = new Map<string, string | null>();
  private readonly texts = new Map<string, ZoneText>();

  describe(z: ZoneText): void {
    if (this.texts.size < ZONES_MAX && z.id.length <= NAME_MAX) this.texts.set(z.id, z);
  }

  /** The IANA zone `name` is, or null. */
  of(name: string, near: string): string | null {
    let zone = this.names.get(name);
    if (zone === undefined) {
      if (name.length > NAME_MAX || this.names.size >= ZONES_MAX) return null;
      zone = this.find(name, near);
      this.names.set(name, zone);
    }
    return zone;
  }

  private find(name: string, near: string): string | null {
    const text = this.texts.get(name);
    const plain = name.replace(/^\//, "").trim();
    // A bare abbreviation («EST») is also a zone's old name, with no summer time: what the feed says of it counts first.
    const said = text && !plain.includes("/") && isZone(plain) ? zoneLike(text, near) : null;
    if (said) return said;
    if (isZone(plain)) return plain;
    const windows = WINDOWS.get(plain.toLowerCase());
    if (windows) return windows;
    if (text?.location && isZone(text.location)) return text.location;
    // «/freeassociation.sourceforge.net/Europe/Madrid»: the longest end of it that is a zone.
    const parts = plain.split("/");
    for (const n of [3, 2]) {
      const end = parts.slice(-n).join("/");
      if (parts.length > n && isZone(end)) return end;
    }
    return text ? zoneLike(text, near) : null;
  }
}
