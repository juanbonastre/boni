/**
 * A collection read in parts (task 213): the server gives at most 2,000 rows an answer and says where the next goes
 * on from. The rows can change meanwhile (a cell edited here, what changed elsewhere, one deleted), so a part is put
 * together with what is on the screen, never over it.
 */

interface Row {
  id: string;
  updated: number;
}

/** What is not here yet of a collection: how many rows, where the next part goes on from, and if it is on its way. */
export interface RowsLeft {
  n: number;
  next: string | null;
  loading: boolean;
}

/** One reading of a collection: the rows its parts brought, those here before it, and those written or deleted since. */
export interface Reading {
  got: Set<string>;
  before: Set<string>;
  written: Set<string>;
  gone: Set<string>;
  /** Those before it are the device's copy's (DT-52), not what the server had given: how many there are in all. */
  kept?: number;
}

export const newReading = (rows: readonly Row[] = []): Reading => ({
  got: new Set(),
  before: new Set(rows.map((r) => r.id)),
  written: new Set(),
  gone: new Set(),
});

/**
 * The rows here with a part of them: the newer of the two for one that is in both (one just written here, whose
 * answer has not come, stays), the new ones after, and none deleted since the reading began.
 */
export function withPart<R extends Row>(here: readonly R[], part: readonly R[], reading: Reading) {
  const by = new Map(part.filter((r) => !reading.gone.has(r.id)).map((r) => [r.id, r]));
  const out = here.map((r) => {
    const news = by.get(r.id);
    by.delete(r.id);
    if (!news || news.updated < r.updated) return r;
    return news.updated === r.updated && reading.written.has(r.id) ? r : news;
  });
  return [...out, ...by.values()];
}

/** A part came: its rows are the ones the collection has. */
export const partGot = (part: readonly Row[], reading: Reading) => {
  for (const r of part) reading.got.add(r.id);
};

/** Whether the parts brought fewer rows than the collection has: one of them moved to the front while they came. */
export const someMoved = (reading: Reading, total: number) => {
  let got = 0;
  for (const id of reading.got) if (!reading.gone.has(id)) got++;
  return got < total;
};

/**
 * The rows once the last part is here: without the ones from before that no part brought (deleted elsewhere), but for
 * those written here since, which moved to the front as the parts came.
 */
export const whenWhole = <R extends Row>(here: readonly R[], reading: Reading) =>
  here.filter(
    (r) => reading.got.has(r.id) || reading.written.has(r.id) || !reading.before.has(r.id),
  );

/**
 * A collection shown from what this device keeps (docs/datos.md DT-52), now as the server has it and in its order: but
 * for what was written or deleted here since, which its answer may be from before.
 */
export function overKept<R extends Row>(here: readonly R[], got: readonly R[], reading: Reading) {
  const mine = new Map(here.map((r) => [r.id, r]));
  const came = new Set(got.map((r) => r.id));
  return [
    ...here.filter((r) => reading.written.has(r.id) && !came.has(r.id)),
    ...got
      .filter((r) => !reading.gone.has(r.id))
      .map((r) => {
        const own = mine.get(r.id);
        return own && reading.written.has(r.id) && own.updated >= r.updated ? own : r;
      }),
  ];
}
