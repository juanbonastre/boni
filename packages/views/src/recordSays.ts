/**
 * What tells one record from another in a list (task 221): its amount, then a word of it (its category, a choice, what
 * it points to, or a text) and its day. Chosen by the fields' roles and types, never by names (D-14), as values that
 * each app writes in its language. The server says it of what «Buscar» finds, the app of the rows it holds.
 */
export interface SaysType {
  titleField: string;
  fields: readonly {
    id: string;
    type: string;
    options?: readonly { id: string; name: string }[];
    archived?: boolean;
    hidden?: boolean;
  }[];
  roles?: { [role: string]: string | undefined };
}
export interface RecordSays {
  amount?: { amount: number; currency: string };
  words?: string;
  /** A civil day, or an instant (a date-time). */
  date?: string;
}

/** A plain number that plays the amount's part is in the currency the charts count in. */
const CURRENCY = "EUR";
const MAX_WORDS = 80;
/** Of what points to many records, these are named: each title is read apart. */
const MAX_NAMED = 3;

/**
 * A title that names nothing: a key made for a record that came without one, numbers joined by dashes
 * («2026-12-21-62-662»), or an id. A day («2026-12-21», a diary's) is a name.
 */
export const isCodeTitle = (title: string): boolean =>
  /^\d+([-_./]\d+){3,}$/.test(title.trim()) ||
  /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(title.trim()) ||
  /^(?=.*\d)[0-9A-HJKMNP-TV-Z]{26}$/i.test(title.trim());

/** `titleOf`: the title of a record a relation points to. */
export function recordSays(
  def: SaysType,
  values: Readonly<Record<string, unknown>>,
  titleOf: (id: string) => string | undefined,
): RecordSays {
  const { roles = {} } = def;
  const fields = def.fields.filter((f) => f.id !== def.titleField && !f.archived && !f.hidden);
  const out: RecordSays = {};

  const money = fields.find((f) => f.id === roles.amount) ?? fields.find((f) => f.type === "money");
  const v = money && values[money.id];
  if (typeof v === "number") out.amount = { amount: v, currency: CURRENCY };
  else if (v && typeof v === "object" && "amount" in v && typeof v.amount === "number")
    out.amount = {
      amount: v.amount,
      currency: "currency" in v && typeof v.currency === "string" ? v.currency : CURRENCY,
    };

  const day =
    fields.find((f) => f.id === (roles.date ?? roles.start)) ??
    fields.find((f) => f.type === "date" || f.type === "datetime");
  const d = day && values[day.id];
  if (typeof d === "string" && d) out.date = d;

  const word = (f: (typeof fields)[number]): string => {
    const x = values[f.id];
    const ids = (Array.isArray(x) ? x : [x]).filter((y): y is string => typeof y === "string");
    if (f.type === "text") return ids[0]?.trim() ?? "";
    const names = ids
      .slice(0, MAX_NAMED)
      .map((id) =>
        f.type === "relation" ? titleOf(id) : f.options?.find((o) => o.id === id)?.name,
      );
    return names.filter(Boolean).join(", ");
  };
  const first = (list: typeof fields) => {
    for (const f of list) {
      const w = word(f);
      if (w) return w;
    }
    return "";
  };
  const of = (...types: string[]) => fields.filter((f) => types.includes(f.type));
  const chosen = [
    ...fields.filter((f) => f.id === roles.category),
    ...of("select"),
    ...of("relation"),
  ];
  // Free text (a time zone, an address) says little beside a name: only for one that has none, or says nothing else.
  const title = values[def.titleField];
  const words = isCodeTitle(typeof title === "string" ? title : "")
    ? first([...of("text"), ...chosen])
    : first(chosen) || (out.amount || out.date ? "" : first(of("text")));
  if (words) out.words = words.length > MAX_WORDS ? `${words.slice(0, MAX_WORDS - 1)}…` : words;
  return out;
}
