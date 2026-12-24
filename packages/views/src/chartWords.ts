/**
 * What the chart engine says by itself (a period, a month on an axis, the rest of a list), in the app's language. The
 * Spanish is what the golden cases hold and what a client that names no language gets.
 */
export type ChartLang = "es" | "en";

export interface ChartWords {
  months: readonly string[];
  /** As the tables write them (the browser's own: «sept», «Sept»; problem 349). */
  monthsShort: readonly string[];
  /** From Monday. */
  weekdays: readonly string[];
  /** Before a quarter's number. */
  quarter: string;
  always: string;
  undated: string;
  soFar: string;
  against: string;
  /** How many are not counted, for they are in another currency. */
  foreign: (n: number) => string;
  rest: string;
  others: string;
  /** The axis' name by its step. */
  axis: Readonly<Record<"day" | "week" | "month" | "quarter" | "year" | "weekday", string>>;
  yes: string;
  no: string;
  /** A record deleted for good that others still name. */
  purged: string;
  /** What a profile calls a record without a value, by its Spanish text. */
  empty: Readonly<Record<string, string>>;
}

const list = (s: string): readonly string[] => s.split(" ");

const ES: ChartWords = {
  months: list(
    "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre",
  ),
  monthsShort: list("ene feb mar abr may jun jul ago sept oct nov dic"),
  weekdays: list("lun mar mie jue vie sab dom"),
  quarter: "T",
  always: "Desde siempre",
  undated: "sin fecha",
  soFar: " - hasta hoy",
  against: "frente a",
  foreign: (n) => `sin contar ${n} en otra moneda`,
  rest: "Resto",
  others: "Otros",
  axis: {
    day: "Dia",
    week: "Semana",
    month: "Mes",
    quarter: "Trimestre",
    year: "Ano",
    weekday: "Dia de la semana",
  },
  yes: "Sí",
  no: "No",
  purged: "Borrado para siempre",
  empty: {},
};

const EN: ChartWords = {
  months: list(
    "January February March April May June July August September October November December",
  ),
  monthsShort: list("Jan Feb Mar Apr May Jun Jul Aug Sept Oct Nov Dec"),
  weekdays: list("Mon Tue Wed Thu Fri Sat Sun"),
  quarter: "Q",
  always: "All time",
  undated: "undated",
  soFar: " - so far",
  against: "compared with",
  foreign: (n) => `${n} in another currency not counted`,
  rest: "Rest",
  others: "Others",
  axis: {
    day: "Day",
    week: "Week",
    month: "Month",
    quarter: "Quarter",
    year: "Year",
    weekday: "Day of the week",
  },
  yes: "Yes",
  no: "No",
  purged: "Deleted forever",
  empty: {
    "(vacío)": "(empty)",
    "(vacio)": "(empty)",
    "(sin grupo)": "(no group)",
    "(sin categoria)": "(no category)",
    "(sin cuenta)": "(no account)",
    "(sin comercio)": "(no shop)",
    "(sin concepto)": "(no concept)",
    "(nadie)": "(nobody)",
    "(sin proyecto ni evento)": "(no project or event)",
    "(sin estado)": "(no status)",
    "(sin origen)": "(no source)",
  },
};

export const chartWords = (lang: ChartLang = "es"): ChartWords => (lang === "en" ? EN : ES);

/** A language as a request says it: English when it says so, else none (the engine's Spanish). */
export const chartLang = (v: unknown): ChartLang | undefined => (v === "en" ? "en" : undefined);
