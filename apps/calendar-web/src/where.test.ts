// The lane of where he was: what the server answers checked, each day's bars by its clock, and which answer is shown.
import { fromLocal, isoToDay } from "@boni/calendar";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Remote, RemoteError } from "./remote.ts";
import { barsByDay, parseStretches, type Stretch, useWhere } from "./where.ts";

const TZ = "Europe/Madrid";
const day = (iso: string) => isoToDay(iso) as number;
const at = (iso: string, minute: number) => fromLocal(day(iso), minute, TZ);
const stretch = (from: number, to: number, o: Partial<Stretch> = {}): Stretch => ({
  id: `s${from}`,
  series: "x1",
  kind: "stay",
  from,
  to,
  lat: 40.4,
  lon: -3.7,
  metres: 0,
  place: null,
  open: false,
  ...o,
});

describe("DT-27 · where he was, beside his events", () => {
  it("only what is whole is shown", () => {
    const good = stretch(1000, 2000, { place: "Gimnasio" });
    const { series: _, ...sent } = good;
    const r = parseStretches({
      series: [
        {
          id: "x1",
          late: true,
          segments: [sent, { ...sent, to: "mañana" }, { ...sent, kind: "nap" }, null],
        },
        "nothing",
      ],
    });
    expect(r).toEqual({ list: [good], late: true });
    expect(parseStretches("<html>")).toEqual({ list: [], late: false });
  });

  it("a night is in its two days, one that ends at midnight only in its own", () => {
    const night = stretch(at("2026-11-03", 22 * 60), at("2026-11-04", 7 * 60));
    const evening = stretch(at("2026-11-05", 20 * 60), at("2026-11-06", 0));
    const bars = barsByDay([night, evening], TZ);
    const of = (iso: string) => bars.get(day(iso))?.map((b) => [b.start, b.end]);
    expect(of("2026-11-03")).toEqual([[1320, 1440]]);
    expect(of("2026-11-04")).toEqual([[0, 420]]);
    expect(of("2026-11-05")).toEqual([[1200, 1440]]);
    expect(of("2026-11-06")).toBeUndefined();
  });

  it("the hour that comes twice in autumn never gives a bar upside down", () => {
    // 2026-10-25: 02:50 the first time, 02:10 the second one, twenty minutes later.
    const from = at("2026-10-25", 170);
    const bars = barsByDay([stretch(from, from + 20 * 60_000)], TZ).get(day("2026-10-25"));
    expect(bars).toHaveLength(1);
    expect(bars?.[0]?.end).toBeGreaterThanOrEqual(bars?.[0]?.start ?? 0);
  });
});

describe("which answer the lane shows", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    useWhere.getState().clear();
    vi.useRealTimers();
  });
  const days = { from: day("2026-11-01"), to: day("2026-11-07") };
  const answer = (id: string, late = false) => {
    const { series: _, ...sent } = stretch(1000, 2000, { id });
    return { series: [{ id: "x1", late, segments: [sent] }] };
  };
  const remote = (segments: Remote["segments"]) => ({ segments }) as unknown as Remote;
  const ids = () => useWhere.getState().list?.map((s) => s.id);

  it("one that is still being worked out is asked for again until it is whole", async () => {
    const segments = vi
      .fn<Remote["segments"]>()
      .mockResolvedValueOnce(answer("part", true))
      .mockResolvedValueOnce(answer("whole"));
    const done = useWhere.getState().load(remote(segments), days, TZ);
    await vi.advanceTimersByTimeAsync(0);
    expect(ids()).toEqual(["part"]);
    await vi.advanceTimersByTimeAsync(5000);
    await done;
    expect(ids()).toEqual(["whole"]);
    expect(segments).toHaveBeenCalledTimes(2);
  });

  it("the same answer again leaves what is drawn as it is", async () => {
    const segments = vi.fn<Remote["segments"]>().mockImplementation(async () => answer("same"));
    const r = remote(segments);
    await useWhere.getState().load(r, days, TZ);
    const drawn = useWhere.getState().list;
    await useWhere.getState().load(r, days, TZ);
    expect(segments).toHaveBeenCalledTimes(2);
    expect(useWhere.getState().list).toBe(drawn);
    segments.mockResolvedValueOnce({ series: [] });
    await useWhere.getState().load(r, days, TZ);
    expect(useWhere.getState().list).toBeNull();
  });

  it("an answer that comes after a newer one, or after the session, is not shown", async () => {
    let first: (v: { series: unknown }) => void = () => {};
    const segments = vi
      .fn<Remote["segments"]>()
      .mockReturnValueOnce(
        new Promise((r) => {
          first = r;
        }),
      )
      .mockResolvedValueOnce(answer("new"));
    const r = remote(segments);
    const old = useWhere.getState().load(r, days, TZ);
    await useWhere.getState().load(r, days, TZ);
    first(answer("old"));
    await old;
    expect(ids()).toEqual(["new"]);
    segments.mockResolvedValueOnce(answer("late"));
    const after = useWhere.getState().load(r, days, TZ);
    useWhere.getState().clear();
    await after;
    expect(useWhere.getState().list).toBeNull();
  });

  it("a server from before it is asked once; without a connection, what was shown stays", async () => {
    const segments = vi.fn<Remote["segments"]>().mockResolvedValueOnce(answer("a"));
    const r = remote(segments);
    await useWhere.getState().load(r, days, TZ);
    segments.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await useWhere.getState().load(r, days, TZ);
    expect(ids()).toEqual(["a"]);
    const older = vi
      .fn<Remote["segments"]>()
      .mockRejectedValue(new RemoteError("server", "not found", 404));
    const o = remote(older);
    await useWhere.getState().load(o, days, TZ);
    await useWhere.getState().load(o, days, TZ);
    expect(older).toHaveBeenCalledTimes(1);
    expect(useWhere.getState().list).toBeNull();
  });
});
