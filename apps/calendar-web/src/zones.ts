/** Time zones as a person calls them: the city's name in their language, and the ones a search finds (D-141). */
import { type CalEvent, isZone, type Locale, normalizeTitle, toLocal } from "@boni/calendar";

/** The ones offered before anything is searched. */
export const TIMEZONES = [
  "Europe/Madrid",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Lisbon",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Mexico_City",
  "America/Bogota",
  "America/Sao_Paulo",
  "America/Argentina/Buenos_Aires",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Australia/Sydney",
  "Pacific/Auckland",
  "UTC",
];

/** Cities whose name is not the one their zone has, by the last part of it. */
const NAMES: Record<Locale, Record<string, string>> = {
  es: {
    Addis_Ababa: "Adís Abeba",
    Algiers: "Argel",
    Amman: "Amán",
    Asuncion: "Asunción",
    Athens: "Atenas",
    Baghdad: "Bagdad",
    Belgrade: "Belgrado",
    Berlin: "Berlín",
    Bogota: "Bogotá",
    Brussels: "Bruselas",
    Bucharest: "Bucarest",
    Cairo: "El Cairo",
    Calcutta: "Calcuta",
    Canary: "Canarias",
    Cancun: "Cancún",
    Cape_Verde: "Cabo Verde",
    Copenhagen: "Copenhague",
    Cordoba: "Córdoba",
    Curacao: "Curazao",
    Damascus: "Damasco",
    Dhaka: "Daca",
    Dubai: "Dubái",
    Dublin: "Dublín",
    Easter: "Isla de Pascua",
    Faeroe: "Islas Feroe",
    Faroe: "Islas Feroe",
    Fiji: "Fiyi",
    Galapagos: "Galápagos",
    Godthab: "Nuuk",
    Havana: "La Habana",
    Ho_Chi_Minh: "Ciudad Ho Chi Minh",
    Isle_of_Man: "Isla de Man",
    Istanbul: "Estambul",
    Jakarta: "Yakarta",
    Jerusalem: "Jerusalén",
    Johannesburg: "Johannesburgo",
    Kathmandu: "Katmandú",
    Katmandu: "Katmandú",
    Kiev: "Kiev",
    Kolkata: "Calcuta",
    Kyiv: "Kiev",
    Lisbon: "Lisboa",
    Ljubljana: "Liubliana",
    London: "Londres",
    Los_Angeles: "Los Ángeles",
    Luxembourg: "Luxemburgo",
    Macau: "Macao",
    Maldives: "Maldivas",
    Martinique: "Martinica",
    Mauritius: "Mauricio",
    Mazatlan: "Mazatlán",
    Merida: "Mérida",
    Mexico_City: "Ciudad de México",
    Monaco: "Mónaco",
    Moscow: "Moscú",
    New_York: "Nueva York",
    Panama: "Panamá",
    Paris: "París",
    "Port-au-Prince": "Puerto Príncipe",
    Port_of_Spain: "Puerto España",
    Prague: "Praga",
    Rangoon: "Rangún",
    Reunion: "Reunión",
    Reykjavik: "Reikiavik",
    Riyadh: "Riad",
    Rome: "Roma",
    Saigon: "Ciudad Ho Chi Minh",
    Samarkand: "Samarcanda",
    Sao_Paulo: "São Paulo",
    Seoul: "Seúl",
    Shanghai: "Shanghái",
    Singapore: "Singapur",
    Sofia: "Sofía",
    Stockholm: "Estocolmo",
    Sydney: "Sídney",
    Tahiti: "Tahití",
    Tallinn: "Tallin",
    Tbilisi: "Tiflis",
    Tehran: "Teherán",
    Tokyo: "Tokio",
    Tunis: "Túnez",
    Ulaanbaatar: "Ulán Bator",
    Vatican: "Vaticano",
    Vienna: "Viena",
    Vilnius: "Vilna",
    Warsaw: "Varsovia",
    Zurich: "Zúrich",
  },
  en: {
    Asuncion: "Asunción",
    Bogota: "Bogotá",
    Calcutta: "Kolkata",
    Canary: "Canary Islands",
    Cancun: "Cancún",
    Easter: "Easter Island",
    Faeroe: "Faroe Islands",
    Faroe: "Faroe Islands",
    Godthab: "Nuuk",
    Ho_Chi_Minh: "Ho Chi Minh City",
    Katmandu: "Kathmandu",
    Kiev: "Kyiv",
    Rangoon: "Yangon",
    Saigon: "Ho Chi Minh City",
    Sao_Paulo: "São Paulo",
    St_Johns: "St. John’s",
  },
};
/** Cities no zone is called by, whose hour many look for: in what is searched, by the zone they are in. */
const ALSO: Record<string, string> = {
  "America/Chicago": "Dallas Houston",
  "America/Los_Angeles": "San Francisco Las Vegas Seattle",
  "America/New_York": "Miami Boston Washington Atlanta Orlando",
  "America/Sao_Paulo": "Rio de Janeiro",
  "Asia/Calcutta": "Kolkata Delhi Mumbai Bombay Bangalore",
  "Asia/Dubai": "Abu Dhabi Abu Dabi",
  "Asia/Saigon": "Hanoi",
  "Asia/Shanghai": "Beijing Pekin",
  "Asia/Tokyo": "Osaka Kioto Kyoto",
  "Europe/Berlin": "Munich Frankfurt Hamburgo Hamburg",
  "Europe/Istanbul": "Ankara",
  "Europe/London": "Edimburgo Edinburgh Manchester",
  "Europe/Madrid": "Barcelona Sevilla Valencia",
  "Europe/Rome": "Milan Venecia Venice Napoles Naples",
};

/** «Nueva York»: a zone's city, in the person's language. */
export function zoneName(tz: string, locale: Locale): string {
  const city = tz.split("/").at(-1) ?? tz;
  return NAMES[locale][city] ?? city.replaceAll("_", " ");
}

/** Every zone the device knows, with what each may be searched by; made the first time something is searched. */
const known: Partial<Record<Locale, { tz: string; words: string }[]>> = {};
function allZones(locale: Locale): { tz: string; words: string }[] {
  const place = (tz: string) => {
    try {
      // «hora de Japón»: the country is often what is known of it.
      const parts = new Intl.DateTimeFormat(locale, { timeZone: tz, timeZoneName: "shortGeneric" });
      return parts.formatToParts(0).find((p) => p.type === "timeZoneName")?.value ?? "";
    } catch {
      return "";
    }
  };
  known[locale] ??= [...Intl.supportedValuesOf("timeZone"), "UTC"].map((tz) => ({
    tz,
    words: normalizeTitle(
      `${zoneName(tz, locale)} ${tz.replace(/[/_]/g, " ")} ${ALSO[tz] ?? ""} ${place(tz)}`,
    ),
  }));
  return known[locale];
}

/** The zones that what is typed finds, the ones whose city begins with it first. */
export function findZones(typed: string, locale: Locale, max = 12): string[] {
  const said = normalizeTitle(typed.replace(/[/_]/g, " "));
  if (!said) return [];
  const all = allZones(locale);
  const at = (x: { tz: string; words: string }) =>
    x.words.startsWith(said) ? 0 : x.words.includes(` ${said}`) ? 1 : 2;
  const names = new Set<string>();
  return all
    .filter((x) => x.words.includes(said))
    .sort((a, b) => at(a) - at(b))
    .flatMap(({ tz }) => {
      // Two old names of one city are one line.
      const name = zoneName(tz, locale);
      if (names.has(name)) return [];
      names.add(name);
      return [tz];
    })
    .slice(0, max);
}

/** The place whose hour an event also says: its own zone, where the clock is not the one it is shown by. */
export function otherClock(ev: CalEvent): string | null {
  const w = ev.when;
  if (!ev.zone || w.kind !== "timed" || !isZone(ev.zone)) return null;
  const [here, there] = [toLocal(w.start, w.tz), toLocal(w.start, ev.zone)];
  return here.minute === there.minute && here.day === there.day ? null : ev.zone;
}
