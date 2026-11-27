import { expect, it } from "vitest";
import { PRIME_YIELD_FEED, loadPrimeYield } from "../src/engine/live/primeYield";

const hour = 3_600_000;
const end = new Date("2026-11-27T22:00:00.000Z");
const rows = (n: number, apr: (i: number) => number) =>
  Array.from({ length: n }, (_, i) => ({ createdOn: new Date(end.getTime() - (n - i) * hour).toISOString(), apr: String(apr(i)), apy: "0" }));

it("averages the feed's continuous rate over the window and reports its newest reading", async () => {
  let asked = "";
  const history = rows(48, (i) => (i < 24 ? 0.06 : 0.08)).reverse();
  history.push({ createdOn: "not a date", apr: "0.5", apy: "0" }, { createdOn: end.toISOString(), apr: "7", apy: "0" });
  const fetchImpl = (async (url: string) => {
    asked = url;
    return Response.json(history);
  }) as typeof fetch;
  const r = await loadPrimeYield(end, 30, fetchImpl);
  expect(r.mean).toBeCloseTo(0.07, 12);
  expect(r.latest).toBe(0.08);
  expect(r.latestAt).toBe(end.getTime() - hour);
  expect(r.hours).toBe(48);
  const q = new URL(asked).searchParams;
  expect(asked.startsWith(PRIME_YIELD_FEED)).toBe(true);
  expect(Date.parse(q.get("end")!) - Date.parse(q.get("start")!)).toBe(30 * 24 * hour);
});

it("refuses less than a day of readings or a failed request", async () => {
  await expect(loadPrimeYield(end, 30, (async () => Response.json(rows(23, () => 0.07))) as typeof fetch)).rejects.toThrow("under a day");
  await expect(loadPrimeYield(end, 30, (async () => new Response("", { status: 502 })) as typeof fetch)).rejects.toThrow("HTTP 502");
  await expect(loadPrimeYield(end, 30, (async () => Response.json({ error: "x" })) as typeof fetch)).rejects.toThrow("not a history");
});
