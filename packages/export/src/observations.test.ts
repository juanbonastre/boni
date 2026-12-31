// What Boni records by itself goes out with an export and comes back (docs/datos.md §4.6, DT-01 for its series).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openUserStore, type SeriesDef, seriesScope, type UserStore } from "@boni/store";
import { afterEach, beforeEach, expect, it } from "vitest";
import { exportFiles, exportZip } from "./export.ts";
import { importExport } from "./reimport.ts";
import { readZip } from "./zip.ts";

const NOW = Date.UTC(2026, 2, 10, 12);
const JAN = Date.UTC(2026, 0, 5);
const MAR = Date.UTC(2026, 2, 2);
const WHERE: SeriesDef = {
  name: "Sitios",
  kind: "location",
  columns: [
    { id: "lat", name: "Latitud", type: "number" },
    { id: "lon", name: "Longitud", type: "number" },
  ],
  roles: { lat: "lat", lon: "lon" },
  source: "user:movil",
  integrity: "own",
  sensitivity: "sensitive",
  thirdParty: false,
  keepMonths: 24,
};
const HOME = { id: "p_casa", name: "Casa inventada", lat: 40, lon: -3, own: true };
const all = { from: 0, to: Number.MAX_SAFE_INTEGER, limit: 100 };
let dir: string;
let from: UserStore;
let to: UserStore;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "boni-export-obs-"));
  from = openUserStore(join(dir, "a.db"), { now: () => NOW });
  to = openUserStore(join(dir, "b.db"), { now: () => NOW });
});
afterEach(() => {
  from.close();
  to.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A closed month (its file is any bytes here: only the server's analysis opens one), open rows and a deleted stretch. */
function seeded(): string {
  const obs = from.observations;
  obs.open("location", WHERE);
  obs.putPlace(HOME);
  const file = Buffer.alloc(300_000, "PAR1");
  const w = from.fileWriter("application/vnd.apache.parquet", file.length);
  w.write(file);
  const sha256 = w.finish();
  obs.close(
    "location",
    {
      month: "2026-01",
      sha256,
      rows: 7,
      first: JAN,
      last: JAN + 6,
      bytes: file.length,
      upto: 0,
      clean: 0,
      summary: false,
    },
    null,
  );
  obs.append(
    "location",
    [0, 1, 2, 3].map((n) => ({ at: MAR + n * 1000, n, values: { lat: 40, lon: -3 } })),
  );
  obs.cut("location", MAR, MAR + 1000, "user:movil");
  from.access.setGrant("mcp:claude", seriesScope("location"), "none", "user");
  from.observations.set("location", { ai: "visible" });
  return sha256;
}

it("DT-23: a series goes out as files any program reads, and comes back with its months, rows and choices", () => {
  const sha = seeded();
  const zip = exportZip(from);
  const files = readZip(zip);
  const lines = files.get("observaciones/location/abierto.ndjson")?.toString().trim().split("\n");
  expect(lines?.map((l) => JSON.parse(l))).toEqual(
    [1, 2, 3].map((n) => ({ at: MAR + n * 1000, n, values: { lat: 40, lon: -3 } })),
  );
  expect(files.get("observaciones/location/2026-01.parquet")?.length).toBe(300_000);
  expect(files.get("README.md")?.toString()).toContain("observaciones/");

  expect(importExport(files, to).series).toEqual([{ id: "location", rows: 10, state: "created" }]);
  expect(to.observations.series()).toEqual([]); // a dry run writes nothing
  const r = importExport(files, to, { apply: true, trustLabels: true });
  expect(r.series).toEqual([{ id: "location", rows: 10, state: "created" }]);
  expect(r.failed).toEqual([]);
  const s = to.observations.one("location");
  expect(s).toMatchObject({ ...WHERE, on: false, ai: "visible" });
  expect(to.observations.months("location")).toMatchObject([
    { month: "2026-01", sha256: sha, rows: 7 },
  ]);
  expect(to.observations.places()).toEqual([HOME]);
  expect(to.fileInfo(sha)?.size).toBe(300_000);
  expect(to.observations.rows("location", all)).toEqual(from.observations.rows("location", all));
  // What he had deleted is deleted there too, also in the month's file.
  expect(to.observations.cuts("location")).toMatchObject([
    { from: MAR, to: MAR + 1000, state: "trash" },
  ]);
  expect(to.access.level(["mcp:claude"], seriesScope("location"))).toBe("none");
  expect(to.access.level(["mcp:otro"], seriesScope("location"))).toBe("admin");
  // Again: the one that is there is left as it is.
  expect(importExport(files, to, { apply: true }).series).toEqual([
    { id: "location", rows: 0, state: "existing" },
  ]);
});

it("an export someone may have changed brings its series as imported, and a damaged one leaves nothing of it", () => {
  seeded();
  const files = readZip(exportZip(from));
  const less = new Map(files);
  less.delete("observaciones/location/2026-01.parquet");
  const r = importExport(less, to, { apply: true });
  expect(r.failed.map((f) => f.id)).toEqual(["observaciones/location"]);
  expect(to.observations.series()).toEqual([]);
  // Its list damaged, the rest of the export comes in all the same, and it is said.
  const broken = new Map(files).set("observaciones/series.json", Buffer.from("[{"));
  expect(importExport(broken, to, { apply: true }).failed).toEqual([
    { id: "observaciones", error: "damaged" },
  ]);
  expect(to.observations.series()).toEqual([]);
  importExport(files, to, { apply: true });
  expect(to.observations.one("location")?.integrity).toBe("imported");
});

it("with no series the export says nothing of them", () => {
  expect(exportFiles(from).some((e) => e.path.startsWith("observaciones"))).toBe(false);
});
