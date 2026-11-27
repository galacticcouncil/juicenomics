// PRIME's native yield from the Kamino feed the Hydration UI reads (hourly, through neckwork's proxy)
export const PRIME_YIELD_FEED =
  "https://hydration-api.neckwork.net/proxy/kamino/yields/3b8X44fLF9ooXaUm3hhSgjpmVs6rZZ3pPoGnGahc3Uu7/history";
export const PRIME_YIELD_DAYS = 30;

export interface PrimeYieldReading {
  /** mean continuous rate (the feed's apr) over the window */
  mean: number;
  latest: number;
  latestAt: number;
  hours: number;
}

/** the window's readings ending at `end`; the feed has hourly points with gaps of a few hours */
export async function loadPrimeYield(end: Date, days = PRIME_YIELD_DAYS, fetchImpl: typeof fetch = fetch): Promise<PrimeYieldReading> {
  const start = new Date(end.getTime() - days * 86_400_000);
  const res = await fetchImpl(`${PRIME_YIELD_FEED}?start=${start.toISOString()}&end=${end.toISOString()}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`PRIME yield feed: HTTP ${res.status}`);
  const rows = (await res.json()) as unknown;
  if (!Array.isArray(rows)) throw new Error("PRIME yield feed: not a history");
  const points = rows
    .map((r: { createdOn?: unknown; apr?: unknown }) => ({ at: Date.parse(String(r?.createdOn)), apr: Number(r?.apr) }))
    .filter((x) => Number.isFinite(x.at) && Number.isFinite(x.apr) && x.apr > -0.5 && x.apr < 1)
    .sort((a, b) => a.at - b.at);
  if (points.length < 24) throw new Error("PRIME yield feed: under a day of readings");
  const last = points[points.length - 1]!;
  return { mean: points.reduce((a, x) => a + x.apr, 0) / points.length, latest: last.apr, latestAt: last.at, hours: points.length };
}
