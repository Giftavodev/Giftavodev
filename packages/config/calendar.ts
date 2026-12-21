/**
 * Exchange calendar for the launch feeds (SPEC_NOTES N-010; Backend 5, last paragraph; T2 pass line). One source for
 * the contract and for price-svc (B1 parity): `bun scripts/calendar/vectors.ts` writes
 * contracts/calendar/us-equities-24x5.json (open-hours bitmap, holiday closures, test vectors), which the deploy
 * scripts set on the registry through the timelock and which forge and bun tests both check.
 *
 * Session: Chainlink "US_Equities_24/5", the market hours of all six launch feeds: 18:00 ET Sunday to 17:00 ET Friday
 * (docs.chain.link/data-feeds/selecting-data-feeds, rendered 2026-12-12). The contract keeps one weekly bitmap of UTC
 * hours, so the bitmap is open only when the session is open in both EST and EDT: Sunday 23:00 UTC to Friday 21:00 UTC.
 * No daylight-saving update is needed; the cost is one hour at each end for part of the year, never an open hour the
 * feed does not trade.
 *
 * Holidays: the NYSE calendar (nyse.com/markets/hours-calendars, rendered 2026-12-12). Chainlink: "Feeds are not
 * updated on US equity market holidays"; NYSE: no overnight session the evening before a holiday, trading resumes the
 * evening of the holiday. A holiday closes from 18:00 ET the evening before to 18:00 ET on the day (end exclusive).
 * Early 13:00 closes are not modelled (Chainlink's 24/5 listing names none). Later years: a timelock update.
 */

export type Regime = "LIVE" | "HELD" | "STALE";
export type Closure = { start: number; end: number; name: string };

const HOUR = 3_600;
const DAY = 24 * HOUR;

/** Hour of week 0 = Monday 00:00 UTC; unix time 0 was a Thursday, so shift by 72 hours (as the registry does). */
export function hourOfWeek(ts: number): number {
  return (Math.floor(ts / HOUR) + 72) % 168;
}

/** Open UTC hours: Monday 00:00 to Friday 21:00 (hours 0..116) and Sunday 23:00 (hour 167). */
export function openHoursBitmap(): bigint {
  let b = 0n;
  for (let h = 0; h <= 116; h++) b |= 1n << BigInt(h);
  b |= 1n << 167n;
  return b;
}
export const OPEN_HOURS = openHoursBitmap();

/** NYSE holidays still ahead at the time of writing (2026-12-12): the rest of 2026 and all of 2027. */
export const HOLIDAYS: ReadonlyArray<{ date: string; name: string }> = [
  { date: "2026-12-25", name: "Christmas Day" },
  { date: "2027-01-01", name: "New Year's Day" },
  { date: "2027-01-18", name: "Martin Luther King, Jr. Day" },
  { date: "2027-02-15", name: "Washington's Birthday" },
  { date: "2027-03-26", name: "Good Friday" },
  { date: "2027-05-31", name: "Memorial Day" },
  { date: "2027-06-18", name: "Juneteenth (observed)" },
  { date: "2027-07-05", name: "Independence Day (observed)" },
  { date: "2027-09-06", name: "Labor Day" },
  { date: "2027-11-25", name: "Thanksgiving Day" },
  { date: "2027-12-24", name: "Christmas Day (observed)" },
];

/** US Eastern offset from UTC in hours at a given UTC time: -4 in daylight time, -5 otherwise. */
export function easternOffset(ts: number): number {
  const y = new Date(ts * 1000).getUTCFullYear();
  const nthSunday = (month: number, n: number) => {
    const first = new Date(Date.UTC(y, month, 1)).getUTCDay();
    return 1 + ((7 - first) % 7) + 7 * (n - 1);
  };
  const dstStart = Date.UTC(y, 2, nthSunday(2, 2), 7) / 1000; // second Sunday of March, 02:00 EST = 07:00 UTC
  const dstEnd = Date.UTC(y, 10, nthSunday(10, 1), 6) / 1000; // first Sunday of November, 02:00 EDT = 06:00 UTC
  return ts >= dstStart && ts < dstEnd ? -4 : -5;
}

/** Unix seconds of a wall-clock time in New York. */
export function newYork(date: string, hour: number): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, hour) / 1000 + 5 * HOUR;
  return Date.UTC(y, m - 1, d, hour) / 1000 - easternOffset(guess) * HOUR;
}

export function closures(): Closure[] {
  return HOLIDAYS.map(({ date, name }) => {
    const end = newYork(date, 18);
    const eve = new Date((newYork(date, 12) - DAY) * 1000).toISOString().slice(0, 10);
    return { start: newYork(eve, 18), end, name };
  });
}

/** The registry's isOpen: an open hour of the week, and no closure covering the time. */
export function isOpen(ts: number, openHours: bigint = OPEN_HOURS, list: Closure[] = closures()): boolean {
  if (((openHours >> BigInt(hourOfWeek(ts))) & 1n) === 0n) return false;
  return !list.some((c) => ts >= c.start && ts < c.end);
}

/** The router's regime (guard 5): LIVE only inside an open session and within liveMaxAge; else HELD or STALE by age. */
export function regime(ts: number, updatedAt: number, liveMaxAge: number, maxHeldAge: number, open = isOpen(ts)): Regime {
  const age = ts - updatedAt;
  if (age <= liveMaxAge && open) return "LIVE";
  if (age <= maxHeldAge) return "HELD";
  return "STALE";
}

export type Vector = { label: string; ts: number; updatedAt: number; open: boolean; regime: Regime };

/** liveMaxAge and maxHeldAge used by the regime vectors: the spec's worked numbers (1 h 15 min, 100 h). */
export const VECTOR_AGES = { liveMaxAge: 4_500, maxHeldAge: 100 * HOUR } as const;

/** Every boundary the spec and the owner name: session open and close, weekend, a Monday holiday, a four-day closure. */
export function vectors(): Vector[] {
  const v: Array<Omit<Vector, "open" | "regime">> = [];
  const at = (label: string, ts: number, age = 0) => v.push({ label, ts, updatedAt: ts - age });
  // Week of Mon 11 Jan 2027 (EST): session close Friday 21:00 UTC, open Sunday 23:00 UTC
  const fri = Date.UTC(2027, 0, 15) / 1000;
  const sun = Date.UTC(2027, 0, 17) / 1000;
  at("Fri 20:59:59 UTC, fresh: last second open", fri + 21 * HOUR - 1);
  at("Fri 21:00 UTC, fresh: closed (session end)", fri + 21 * HOUR);
  at("Sat 12:00 UTC, fresh updatedAt: not LIVE", fri + DAY + 12 * HOUR);
  at("Sat 12:00 UTC, age 15 h: HELD", fri + DAY + 12 * HOUR, 15 * HOUR);
  at("Sun 22:59:59 UTC, fresh: closed", sun + 23 * HOUR - 1);
  // Mon 18 Jan 2027 is MLK day: Sunday 23:00 UTC would open, the holiday keeps it closed until Mon 18:00 ET
  at("Sun 17 Jan 23:00 UTC (MLK eve), fresh: closed by the holiday", sun + 23 * HOUR);
  at("Mon 18 Jan 22:59:59 UTC (MLK, 17:59:59 ET), age 72 h: HELD", newYork("2027-01-18", 18) - 1, 72 * HOUR);
  at("Mon 18 Jan 23:00 UTC (18:00 ET, holiday ends), fresh: LIVE", newYork("2027-01-18", 18));
  // An ordinary open: Wed 13 Jan 2027 15:00 UTC
  at("Wed 15:00 UTC, fresh: LIVE", Date.UTC(2027, 0, 13, 15) / 1000);
  at("Wed 15:00 UTC, age liveMaxAge: LIVE", Date.UTC(2027, 0, 13, 15) / 1000, VECTOR_AGES.liveMaxAge);
  at("Wed 15:00 UTC, age liveMaxAge + 1: HELD", Date.UTC(2027, 0, 13, 15) / 1000, VECTOR_AGES.liveMaxAge + 1);
  // Four-day closure (spec: 113.5 h from a Friday 16:00 close to a Wednesday 09:30 open) goes STALE past 100 h
  at("open hour, age 100 h: HELD", Date.UTC(2027, 0, 13, 15) / 1000, 100 * HOUR);
  at("open hour, age 113.5 h (four-day closure): STALE", Date.UTC(2027, 0, 13, 15) / 1000, 113.5 * HOUR);
  // Summer (EDT) close: Fri 21:00 UTC is 17:00 ET, the session end
  at("Fri 2 Jul 2027 20:59:59 UTC (EDT), fresh: open", Date.UTC(2027, 6, 2, 21) / 1000 - 1);
  at("Mon 5 Jul 2027 (Independence Day observed) 15:00 UTC, fresh: closed", Date.UTC(2027, 6, 5, 15) / 1000);
  at("Fri 25 Dec 2026 (Christmas) 15:00 UTC, fresh: closed", Date.UTC(2026, 11, 25, 15) / 1000);
  return v.map((x) => ({ ...x, open: isOpen(x.ts), regime: regime(x.ts, x.updatedAt, VECTOR_AGES.liveMaxAge, VECTOR_AGES.maxHeldAge) }));
}

/** The file the contract side reads. Numbers as decimal strings so Solidity's JSON reader sees exact uint256 values. */
export function calendarFile() {
  return {
    source: "packages/config/calendar.ts (bun scripts/calendar/vectors.ts); do not edit by hand",
    session: "Chainlink US_Equities_24/5: 18:00 ET Sunday to 17:00 ET Friday; bitmap open in both EST and EDT",
    openHours: OPEN_HOURS.toString(),
    closureStarts: closures().map((c) => String(c.start)),
    closureEnds: closures().map((c) => String(c.end)),
    closureNames: closures().map((c) => c.name),
    liveMaxAge: String(VECTOR_AGES.liveMaxAge),
    maxHeldAge: String(VECTOR_AGES.maxHeldAge),
    vectorTs: vectors().map((x) => String(x.ts)),
    vectorUpdatedAt: vectors().map((x) => String(x.updatedAt)),
    vectorOpen: vectors().map((x) => x.open),
    vectorRegime: vectors().map((x) => ({ LIVE: 0, HELD: 1, STALE: 2 })[x.regime]),
    vectorLabels: vectors().map((x) => x.label),
  };
}
