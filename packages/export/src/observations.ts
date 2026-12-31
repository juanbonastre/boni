import { randomUUID } from "node:crypto";
import type { Label } from "@boni/entities";
import {
  type AiLevel,
  type ClosedMonth,
  type FileWriter,
  MAX_OBS_ROWS,
  type ObsInput,
  type Place,
  type Series,
  type SeriesDef,
  StoreError,
  type UserStore,
} from "@boni/store";
import type { ReimportReport } from "./reimport.ts";
import { type ZipArchive, type ZipEntry, ZipError } from "./zip.ts";

/**
 * What Boni records by itself (docs/datos.md §4.6), in an export and back:
 *   observaciones/series.json           each series as Boni keeps it, its closed months and what the owner deleted of it
 *   observaciones/<serie>/<mes>.parquet a closed month, the same file Boni keeps (any tool of data opens it)
 *   observaciones/<serie>/<mes>.json    one whose rows expired: what was worked out of them
 *   observaciones/<serie>/abierto.ndjson the rows of no file yet, one per line
 *   observaciones/sitios.json           the places he gave a name to, a list of the account (D-179)
 * A stretch in the trash is not in `abierto.ndjson`; in its month's file it still is until its time ends, so the
 * series says it and an import deletes it again.
 */
export const OBSERVATIONS_FOLDER = "observaciones";

const PLACES = `${OBSERVATIONS_FOLDER}/sitios.json`;

/** A place as an export has it; one of before does not say how it was made. */
type Said = Omit<Place, "own"> & Partial<Pick<Place, "own">>;
interface Exported extends Series {
  /** Those of the account again, where an importer of before looks for them. */
  places?: Said[];
  months: Omit<ClosedMonth, "upto" | "clean" | "bytes">[];
  deleted: { from: number; to: number }[];
}
const nameOf = (id: string, m: { month: string; summary: boolean }) =>
  `${OBSERVATIONS_FOLDER}/${id}/${m.month}.${m.summary ? "json" : "parquet"}`;

/** The series' files, read when each one's turn comes, and the places. None, when there is neither. */
export function observationFiles(store: UserStore): ZipEntry[] {
  const { observations: obs } = store;
  const series = obs.series();
  const places = obs.places();
  const list = places.length
    ? [{ path: PLACES, data: Buffer.from(`${JSON.stringify(places, null, 2)}\n`) }]
    : [];
  if (!series.length) return list;
  const all: Exported[] = series.map((s) => ({
    ...s,
    places: places.map(({ own: _, ...p }) => p),
    months: obs.months(s.id).map(({ upto: _, clean: __, bytes: ___, ...m }) => m),
    deleted: obs.cuts(s.id).map(({ from, to }) => ({ from, to })),
  }));
  const out: ZipEntry[] = [
    ...list,
    {
      path: `${OBSERVATIONS_FOLDER}/series.json`,
      data: Buffer.from(`${JSON.stringify(all, null, 2)}\n`),
    },
  ];
  for (const s of all) {
    for (const m of s.months)
      out.push({
        path: nameOf(s.id, m),
        stored: true,
        chunks: function* () {
          for (const d of store.fileChunks(m.sha256))
            yield Buffer.from(d.buffer, d.byteOffset, d.byteLength);
        },
      });
    out.push({
      path: `${OBSERVATIONS_FOLDER}/${s.id}/abierto.ndjson`,
      chunks: () => openRows(store, s),
    });
  }
  return out;
}

function* openRows(store: UserStore, s: Series): Generator<Buffer> {
  let after: { at: number; n: number } | undefined;
  for (;;) {
    const page = store.observations.rows(s.id, {
      from: 0,
      to: Number.MAX_SAFE_INTEGER,
      limit: MAX_OBS_ROWS,
      ...(after ? { after } : {}),
    });
    if (!page.length) return;
    yield Buffer.from(
      page
        .map((r) => {
          const values = Object.fromEntries(
            s.columns.flatMap((c, i) => (r.vals[i] == null ? [] : [[c.id, r.vals[i]]])),
          );
          return `${JSON.stringify({ at: r.at, n: r.n, values })}\n`;
        })
        .join(""),
    );
    after = page[page.length - 1];
  }
}

type Reader = Pick<ZipArchive, "read" | "size" | "chunks">;

/**
 * The series of an export into a store that does not have them, each one whole or not at all, and off: what records it
 * is another server's device until one is chosen here. One that is there is left as it is.
 */
export function importObservations(
  zip: Reader,
  store: UserStore,
  o: { apply: boolean; labelOf: (l: Label) => Label },
  report: ReimportReport,
): void {
  const raw = zip.read(`${OBSERVATIONS_FOLDER}/series.json`);
  const listed = zip.read(PLACES);
  if (!raw && !listed) return;
  try {
    const said = listed
      ? (JSON.parse(listed.toString("utf8")) as Said[])
      : (JSON.parse((raw as Buffer).toString("utf8")) as Exported[]).flatMap((s) => s.places ?? []);
    if (o.apply) bringPlaces(store, said);
  } catch {
    if (listed) report.failed.push({ id: PLACES, error: "damaged" });
  }
  if (!raw) return;
  let all: unknown;
  try {
    all = JSON.parse(raw.toString("utf8"));
  } catch {
    // The rest of the export comes in all the same.
  }
  if (!Array.isArray(all)) {
    report.failed.push({ id: OBSERVATIONS_FOLDER, error: "damaged" });
    return;
  }
  for (const s of all as Exported[]) {
    const key = String(s?.id);
    if (store.observations.one(key)) {
      report.series.push({ id: key, rows: 0, state: "existing" });
      continue;
    }
    try {
      const rows = o.apply
        ? store.batch(() => bringSeries(zip, store, s, o.labelOf))
        : s.months.reduce((n, m) => n + (m.summary ? 0 : m.rows), 0) + linesOf(zip, s.id).length;
      report.series.push({ id: key, rows, state: "created" });
    } catch (e) {
      // This one is damaged or odd; anything else (a full disk) stops the import.
      const odd = e instanceof ZipError || e instanceof StoreError || e instanceof TypeError;
      if (!odd && !(e instanceof SyntaxError)) throw e;
      report.failed.push({
        id: `${OBSERVATIONS_FOLDER}/${key}`,
        // A SyntaxError quotes the text it met: the owner's data is in no message.
        error: e instanceof StoreError || e instanceof ZipError ? e.message : "damaged",
      });
    }
  }
}

/** The places that are not here: one that is, by its id or by its name where it was, is left as it is. */
function bringPlaces(store: UserStore, said: readonly Said[]): void {
  const { observations: obs } = store;
  const same = (a: Said, b: Said) => a.name === b.name && a.lat === b.lat && a.lon === b.lon;
  store.batch(() => {
    for (const p of said)
      if (!obs.hasPlace(p.id) && !obs.places().some((x) => same(x, p)))
        obs.putPlace({
          // An id of before was where it is (observations.ts of the store).
          id: /^p_/.test(p.id) ? p.id : `p_${randomUUID()}`,
          name: p.name,
          lat: p.lat,
          lon: p.lon,
          own: p.own === true,
        });
  });
}

const linesOf = (zip: Reader, id: string): string[] =>
  (zip.read(`${OBSERVATIONS_FOLDER}/${id}/abierto.ndjson`)?.toString("utf8") ?? "")
    .split("\n")
    .filter((l) => l.trim());

function bringSeries(
  zip: Reader,
  store: UserStore,
  s: Exported,
  labelOf: (l: Label) => Label,
): number {
  const obs = store.observations;
  const { integrity, sensitivity, thirdParty } = labelOf({
    integrity: s.integrity,
    sensitivity: s.sensitivity,
    thirdParty: s.thirdParty === true,
    sources: [],
  });
  const def: SeriesDef = { ...s, integrity, sensitivity, thirdParty };
  const ai: AiLevel = s.ai === "visible" ? "visible" : "restricted";
  // Everything kept while it comes in; what the owner chose, once it is here.
  obs.open(s.id, { ...def, keepMonths: null }, ai);
  let rows = 0;
  const lines = linesOf(zip, s.id);
  for (const m of s.months) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m.month)) throw new StoreError("invalid", "bad month");
    const name = nameOf(s.id, m);
    const bytes = zip.size(name);
    if (bytes === null) throw new StoreError("not-found", `${name} is not in the export`);
    if (!store.fileInfo(m.sha256)) {
      let w: FileWriter | undefined;
      try {
        w = store.fileWriter(
          m.summary ? "application/json" : "application/vnd.apache.parquet",
          bytes,
        );
        for (const part of zip.chunks(name)) w.write(part);
        w.finish(m.sha256);
      } catch (e) {
        w?.abort();
        throw e;
      }
    }
    obs.close(
      s.id,
      { ...m, summary: m.summary === true, bytes, upto: 0, clean: obs.purged() },
      null,
    );
    if (!m.summary) rows += m.rows;
  }
  for (let i = 0; i < lines.length; i += MAX_OBS_ROWS)
    rows += obs.append(
      s.id,
      lines.slice(i, i + MAX_OBS_ROWS).map((l) => JSON.parse(l) as ObsInput),
    ).added;
  for (const c of [...s.deleted].reverse()) obs.cut(s.id, c.from, c.to, "import");
  obs.set(s.id, { on: false, keepMonths: s.keepMonths });
  return rows;
}
