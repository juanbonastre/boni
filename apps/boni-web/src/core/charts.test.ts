import { expect, it } from "vitest";
import { ApiError, type BoniApi, OfflineError } from "./api.ts";
import { ChartRepository, cacheName } from "./charts.ts";
import type { ChartData } from "./contract.ts";

/** What a card or a widget is left with when the chart's own answer is not the usual one (task 317). */
const DATA = { chart_id: "c1", title: "Gasto por mes", computed_at: "2026-10-12T18:30:00+02:00" };

function repository(answer: () => Promise<ChartData>) {
  const files = new Map<string, string>([[cacheName("c1"), JSON.stringify(DATA)]]);
  const store = {
    read: async (n: string) => files.get(n) ?? null,
    write: async (n: string, text: string) => void files.set(n, text),
    remove: async (n: string) => void files.delete(n),
  };
  const api = { chartData: answer } as unknown as BoniApi;
  return { files, charts: new ChartRepository(() => api, store) };
}
const refused = (status: number) => async (): Promise<ChartData> => {
  throw new ApiError(status, "", "no");
};

it("without the server, the last numbers are kept and said to be old", async () => {
  const { charts } = repository(async () => {
    throw new OfflineError("offline");
  });
  expect(await charts.load("c1")).toMatchObject({ data: DATA, offline: true, error: "offline" });
});

it("a server that fails leaves the last numbers with its reason, never as if they were new", async () => {
  const { charts, files } = repository(refused(500));
  expect(await charts.load("c1")).toMatchObject({ data: DATA, offline: false, error: "no" });
  expect(files.size).toBe(1);
});

it("D-159 · a server that fails with only a code never shows it as the reason", async () => {
  const { charts } = repository(async () => {
    throw new ApiError(500, "http_500", "http_500");
  });
  expect(await charts.load("c1")).toMatchObject({ data: DATA, error: "failed" });
});

it("a chart that was deleted shows no numbers, and leaves none on the device", async () => {
  const { charts, files } = repository(refused(404));
  expect(await charts.load("c1")).toMatchObject({ data: null, error: "gone" });
  expect(files.size).toBe(0);
});

it("an answer that did not come is known to be missing until one does; a deleted chart is not", async () => {
  let status = 500;
  const { charts } = repository(async () => {
    if (status) throw new ApiError(status, "", "no");
    return DATA as unknown as ChartData;
  });
  await charts.load("c1", null, 1);
  expect(charts.behind).toBe(true);
  status = 0;
  await charts.load("c1", null, 2);
  expect(charts.behind).toBe(false);
  status = 404;
  await charts.load("c1", null, 3);
  expect(charts.behind).toBe(false);
});

it("a session that is over shows no numbers of its account (A-61)", async () => {
  const { charts } = repository(refused(401));
  expect(await charts.load("c1")).toMatchObject({ data: null, error: "signed-out" });
});

it("an answer that comes after signing out is neither shown nor kept (A-61)", async () => {
  let come = (_: ChartData) => {};
  const { charts, files } = repository(() => new Promise((r) => (come = r)));
  const asked = charts.load("c1");
  await charts.forgetAll(["c1"]);
  come(DATA as unknown as ChartData);
  expect(await asked).toMatchObject({ data: null, error: "signed-out" });
  expect(files.size).toBe(0);
});
