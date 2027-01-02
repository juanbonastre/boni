/**
 * An account as full as one of years (D-192): the invented life of `life.ts` with thousands of records more, and a page of
 * text in most. With seventy tasks and no notes, no conversation ever reached what one turn may read, and the owner of a
 * real account did with his first question. Nothing in it is anyone's, and it is always the same, record by record.
 */
import { civilFromDays, daysFromCivil, MS_DAY, pad2 } from "@boni/calendar";
import { label } from "@boni/entities";
import { BODY, type UserStore, type Writes } from "@boni/store";
import { LIFE_NOW, LIFE_TODAY, seedLife } from "./life.ts";

/** What there is of each, over what `seedLife` makes. */
export const FULL = { tasks: 2_000, pending: 300, expenses: 3_000, mails: 1_200, notes: 300 };

const OWN = label("own", "public", [{ kind: "vault", id: "eval" }]);
const today = daysFromCivil(...(LIFE_TODAY.split("-").map(Number) as [number, number, number]));
const dayAt = (n: number): string => {
  const x = civilFromDays(today + n);
  return `${x.y}-${pad2(x.m)}-${pad2(x.d)}`;
};
const pick = <T>(xs: readonly T[], i: number): T => xs[i % xs.length] as T;

const PHRASES = [
  "Quedó pendiente de la última vez que se habló.",
  "El presupuesto inventado era de 240 €, sin contar el transporte.",
  "Hay que mirar antes lo que dice el contrato de ejemplo.",
  "Si no contestan en una semana, volver a llamar por la mañana.",
  "La primera opción es más barata, pero tarda más.",
  "Lo apuntado aquí vale también para la segunda parte.",
  "Falta confirmar el sitio y la hora con los demás.",
  "Ya se hizo una parte; lo que queda es ordenar los papeles.",
];
/** A text of about so many letters, another for each `i`. */
const textOf = (i: number, chars: number): string => {
  let s = `Apunte número ${i}.`;
  for (let n = i; s.length < chars; n += 3) s += `${n % 4 ? " " : "\n\n"}${pick(PHRASES, n)}`;
  return s;
};

const VERBS = ["Revisar", "Preparar", "Enviar", "Comparar", "Pedir", "Cerrar", "Arreglar"];
const THINGS = [
  "el informe anual",
  "la reserva del local",
  "las cortinas del salón",
  "el curso de dibujo",
  "la copia de las llaves",
  "los apuntes de la charla",
  "el cambio de tarifa",
  "la lista de invitados",
  "la bicicleta",
];
const PRIORITIES = ["Alta", "Media", "Baja"];

/** The whole invented life into an empty store, and years of the same. */
export function seedFullLife(store: UserStore): void {
  seedLife(store);
  const { types } = store.schema();
  /** A record by the names of its columns, an option by its name. */
  const add = (type: string, title: string, values: Record<string, unknown>, body?: string) => {
    const def = types[type];
    if (!def) throw new Error(type);
    const writes: Writes = { [def.titleField]: { value: title, label: OWN } };
    for (const [name, v] of Object.entries(values)) {
      const f = def.fields.find((x) => x.name === name);
      if (!f) throw new Error(`${type}.${name}`);
      writes[f.id] = { value: f.options?.find((o) => o.name === v)?.id ?? v, label: OWN };
    }
    if (body !== undefined) writes[BODY] = { value: body, label: OWN };
    store.create(type, writes, { actor: "import" });
  };

  for (let i = 0; i < FULL.tasks; i++) {
    const done = i >= FULL.pending;
    // Of those to do, one in five has no day and the rest are spread over the months around today.
    const n = done ? -3 - (i % 900) : i % 5 === 0 ? null : 20 + ((i * 7) % 200) - (i % 3) * 110;
    add(
      "t_tareas",
      `${pick(VERBS, i)} ${pick(THINGS, i * 4 + Math.floor(i / 7))} (${i + 101})`,
      {
        ...(n === null ? {} : { Fecha: dayAt(n) }),
        Hecha: done,
        Prioridad: pick(PRIORITIES, i + Math.floor(i / 5)),
      },
      textOf(i, 500 + ((i * 137) % 1_700)),
    );
  }
  const shops = ["Supermercado Ejemplo", "Bar Inventado", "Metro de Ejemplo", "Librería Ejemplo"];
  const kinds = ["Supermercado", "Comida", "Transporte", "Ocio"];
  for (let i = 0; i < FULL.expenses; i++)
    // Before the year of `seedLife`, whose figures its conversations look for.
    add("t_gastos", pick(shops, i), {
      Fecha: dayAt(-300 - (i % 1_400)),
      Importe: Math.round((6 + ((i * 53) % 700) / 10) * 100) / 100,
      Categoría: pick(kinds, i),
    });
  for (let i = 0; i < FULL.notes; i++)
    add("t_notas", `Cuaderno ${i + 1}`, {}, textOf(i, 1_500 + ((i * 211) % 6_000)));
  for (let i = 0; i < FULL.mails; i++) {
    const l = label("external", "personal", [{ kind: "mail", id: `eval-full-${i}` }], true);
    const at = (v: unknown) => ({ value: v, label: l });
    store.create(
      "t_correo",
      {
        f_asunto: at(`Aviso de ejemplo ${i + 1}`),
        f_de: at(`Tienda Ejemplo <avisos${i % 40}@example.net>`),
        f_cuerpo: at(textOf(i, 800 + ((i * 97) % 5_000))),
        f_recibido: at(new Date(LIFE_NOW - (5 + i / 4) * MS_DAY).toISOString()),
      },
      { actor: "import" },
    );
  }
}
