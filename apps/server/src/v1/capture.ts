import { sameName } from "@boni/entities";
import { accountName, addDays } from "@boni/views";
import { cmp, type Dec, dec, parseDec, share } from "./decimal.ts";
import type { MovementDraft } from "./movement.ts";
import { CASH, type MoneyAsks, type MoneyLink } from "./storeMoney.ts";

/**
 * "Apuntar gasto": the form the clients render, its validation and the movement draft, ported from the
 * first Boni's expenses/capture.py. The form's JSON is exactly what that server sent (every default
 * written out), because the Boni apps render it as it comes.
 */
export const ACTION = "expenses.capture";
export const SCREEN_ID = "capture-expense";
export const opt = (value: string, label: string) => ({ value, label, hint: null });
const KINDS = [opt("gasto", "Gasto"), opt("ingreso", "Ingreso")];
const MAX_AMOUNT = dec("100000");

export const base = (id: string, label: string, required = false) => ({
  id,
  label,
  required,
  help: null as string | null,
  visible_when: null as unknown,
});
export const choice = (id: string, label: string, extra: Record<string, unknown>) => ({
  ...base(id, label),
  type: "choice",
  options: null,
  source: null,
  searchable: false,
  style: "chips",
  default: null,
  ...extra,
});
export const multi = (id: string, label: string, extra: Record<string, unknown>) => ({
  ...base(id, label),
  type: "multi_choice",
  options: null,
  source: null,
  searchable: false,
  default: [],
  ...extra,
});
export const amount = (id: string, label: string, extra: Record<string, unknown>) => ({
  ...base(id, label),
  type: "amount",
  currency: "EUR",
  default: null,
  min: 0.01,
  max: null,
  ...extra,
});
export const text = (id: string, label: string, extra: Record<string, unknown>) => ({
  ...base(id, label),
  type: "text",
  default: null,
  max_length: null,
  multiline: false,
  placeholder: null,
  ...extra,
});

/** Where a relation's records are asked for (`GET /api/v1/options/<source>`). */
export const LINK_SOURCE = "link-";
/** What a device noted down before the column for it went: said, never saved without it in silence. */
export const GONE = "Ese campo ya no está en el formulario";
/** How a column's id starts: none of the form's own fields does. */
const FIELD_ID = "f_";

/** An account with no money in Boni: the form it would have, which says so when it is sent. */
const ALL: MoneyAsks = {
  accounts: [{ value: "efectivo", label: "Efectivo" }],
  anyAccount: true,
  category: true,
  merchant: true,
  people: true,
  share: true,
  invited: true,
};

/**
 * `links`: the movements' other relations, each a list to choose from, by the name the owner gave it. `asks`: what his
 * collection has a column for; the form asks for nothing it could not keep.
 */
export function captureScreen(
  lastAccount: string | null,
  links: readonly MoneyLink[] = [],
  asks: MoneyAsks = ALL,
  title = "Apuntar gasto",
) {
  const accounts = asks.accounts?.map((a) => opt(a.value, a.label)) ?? [];
  // One used on this device and in no movement any more is offered still.
  if (lastAccount && asks.anyAccount && !accounts.some((a) => sameName(a.value, lastAccount)))
    accounts.push(opt(lastAccount, accountName(lastAccount)));
  const last = accounts.find((a) => sameName(a.value, lastAccount ?? "")) ?? accounts[0];
  const shared = { field: "shared", equals: true };
  return {
    api_version: "1",
    id: SCREEN_ID,
    title,
    components: [
      {
        type: "form",
        id: "expense",
        fields: [
          choice("kind", "Tipo", { required: true, options: KINDS, default: "gasto" }),
          amount("amount", "Importe", { required: true, max: 100000.0 }),
          ...(last
            ? [
                choice("account", "Cuenta", {
                  required: true,
                  options: accounts,
                  default: last.value,
                }),
              ]
            : []),
          ...(asks.category
            ? [
                choice("category", "Categoría", {
                  required: true,
                  source: "categories",
                  searchable: true,
                  style: "dropdown",
                }),
              ]
            : []),
          text("concept", "Concepto", { placeholder: "Qué fue", max_length: 200 }),
          ...(asks.merchant ? [text("merchant", "Comercio", { max_length: 120 })] : []),
          ...(asks.people
            ? [multi("people", "Con quién", { source: "people", searchable: true })]
            : []),
          ...(asks.share
            ? [
                { ...base("shared", "Pagué yo por otros"), type: "toggle", default: false },
                ...(asks.invited
                  ? [
                      multi("invited", "A quién he invitado", {
                        source: "people",
                        searchable: true,
                        help: "No te devuelven nada",
                        visible_when: shared,
                      }),
                    ]
                  : []),
                amount("my_share", "Mi parte", {
                  visible_when: shared,
                  help: "Vacio: se calcula (importe x (1 + invitados) / (personas + 1))",
                }),
              ]
            : []),
          ...links.map((l) => {
            const list = { source: `${LINK_SOURCE}${l.id}`, searchable: true };
            return l.many
              ? multi(l.id, l.name, list)
              : choice(l.id, l.name, { ...list, style: "dropdown" });
          }),
          { ...base("date", "Fecha", true), type: "date", default: "today" },
        ],
        submit: { action: ACTION, label: "Guardar" },
      },
    ],
  };
}

/** Python's truthiness (bool(v)): "false" as text is true, 0 and empty lists are false. */
export function pyTruthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === "") return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === "object") return Object.keys(v).length > 0;
  return true;
}
const pyStr = (v: unknown) => (typeof v === "boolean" ? (v ? "True" : "False") : String(v));
function strList(v: unknown): string[] {
  if (v === null || v === undefined) return [];
  if (typeof v === "string") return v ? [v] : [];
  if (Array.isArray(v)) return v.map(pyStr).filter((x) => x);
  return [];
}
const decimal = (v: unknown): Dec | null =>
  v === null || v === undefined || (typeof v === "string" && !v.trim()) ? null : parseDec(v);
const dedupe = (xs: string[]) => [...new Set(xs)];
const len = (s: string) => [...s].length;

/** Python's date.fromisoformat for the forms the apps send ("YYYY-MM-DD", "YYYYMMDD"). */
export function isoDate(s: string): string | null {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(s);
  if (!m || (s.includes("-") && s.length !== 10)) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > dim) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export interface CaptureContext {
  /** null: unknown (the lists could not be read): those checks are skipped. */
  categories: string[] | null;
  /**
   * The people a capture may name, to the record each is (Persona): by its id, as the form offers them, or by the
   * name a device offered before people were records (its title as a slug).
   */
  people: ReadonlyMap<string, string> | null;
  /** The movements' other relations with the ids each may name; none, as null, when they could not be read. */
  links?: readonly (MoneyLink & { ids: ReadonlySet<string> })[] | null;
  /** What his collection has a column for (`captureScreen`); all of it when it could not be read. */
  asks?: MoneyAsks | null;
  /** When the user saved, as civil date and "HH:MM" in the server's zone; null if the app did not say. */
  createdAt: { date: string; time: string } | null;
  today: string;
}

export function validateCapture(
  values: Record<string, unknown>,
  c: CaptureContext,
): { draft: MovementDraft | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const kind = pyTruthy(values.kind) ? pyStr(values.kind) : "gasto";
  if (kind !== "gasto" && kind !== "ingreso") errors.kind = "Tipo no valido";
  const amt = decimal(values.amount);
  if (amt === null || cmp(amt, dec("0")) <= 0) errors.amount = "Pon un importe mayor que 0";
  else if (cmp(amt, MAX_AMOUNT) > 0) errors.amount = "Importe demasiado alto";
  const asks = c.asks ?? ALL;
  const said = (pyTruthy(values.account) ? pyStr(values.account) : "").trim();
  // Said another way («efectivo», «Efectivo»), it is that one.
  const known = asks.accounts?.find((o) => sameName(o.value, said));
  const account = known?.value ?? said;
  if (asks.accounts?.length && !known && !(asks.anyAccount && account && len(account) <= 60))
    errors.account = "Elige una cuenta";
  // The one the form had chosen by itself is nothing he said.
  else if (!asks.accounts && account && account !== CASH) errors.account = GONE;
  const category = (pyTruthy(values.category) ? pyStr(values.category) : "").trim();
  if (!category && asks.category) errors.category = "Elige una categoria";
  else if (category && !asks.category) errors.category = GONE;
  else if (category && c.categories !== null && !c.categories.includes(category))
    errors.category = "Esa categoria no esta en la lista";
  const concept = (pyTruthy(values.concept) ? pyStr(values.concept) : "").trim();
  const merchant = (pyTruthy(values.merchant) ? pyStr(values.merchant) : "").trim();
  if (len(concept) > 200) errors.concept = "Demasiado largo";
  if (len(merchant) > 120) errors.merchant = "Demasiado largo";
  else if (merchant && !asks.merchant) errors.merchant = GONE;
  const who = dedupe(strList(values.people));
  if (who.length && !asks.people) errors.people = GONE;
  const shared = pyTruthy(values.shared);
  if (shared && !asks.share) errors.my_share = GONE;
  const invited = shared ? dedupe(strList(values.invited)) : [];
  for (const p of invited) if (!who.includes(p)) who.push(p); // like the app: invited people are also people
  if (c.people !== null) {
    const unknown = who.filter((p) => !c.people?.has(p));
    if (unknown.length) errors.people = `No encuentro: ${unknown.join(", ")}`;
  }
  const record = (p: string) => c.people?.get(p) ?? p;
  let myShare = shared ? decimal(values.my_share) : null;
  if (shared) {
    if (!who.length) errors.people = "Si pagaste por otros, di con quien";
    else if (myShare === null && amt !== null && cmp(amt, dec("0")) > 0)
      myShare = share(amt, who.length, invited.length);
    if (
      myShare !== null &&
      amt !== null &&
      !(cmp(myShare, dec("0")) >= 0 && cmp(myShare, amt) <= 0)
    )
      errors.my_share = "Tu parte tiene que estar entre 0 y el importe";
  }
  const rawDate = pyTruthy(values.date) ? pyStr(values.date) : "today";
  let d: string | null = rawDate === "today" ? c.today : isoDate(rawDate);
  if (d === null) errors.date = "Fecha no valida";
  if (d !== null && d > addDays(c.today, 1)) errors.date = "La fecha es futura";
  const links: Record<string, string[]> = {};
  for (const l of c.links ?? []) {
    const named = dedupe(strList(values[l.id]));
    if (!named.length) continue;
    if (named.some((x) => !l.ids.has(x))) errors[l.id] = "Eso ya no está en la lista";
    else links[l.id] = l.many ? named : named.slice(0, 1);
  }
  // One that waited on a device whose relation is gone since: said, never saved without it in silence.
  if (c.links)
    for (const [id, v] of Object.entries(values))
      if (id.startsWith(FIELD_ID) && strList(v).length && !c.links.some((l) => l.id === id))
        errors[id] = GONE;
  if (Object.keys(errors).length) return { draft: null, errors };
  d = d as string;
  const time = c.createdAt && c.createdAt.date === d ? c.createdAt.time : null;
  return {
    draft: {
      kind: kind as "gasto" | "ingreso",
      amount: amt as Dec,
      account,
      category,
      concept,
      merchant,
      date: d,
      time,
      people: dedupe(who.map(record)),
      invited: dedupe(invited.map(record)),
      links,
      myShare,
    },
    errors: {},
  };
}
