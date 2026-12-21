import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { calendarFile, closures, easternOffset, isOpen, OPEN_HOURS, regime, vectors, VECTOR_AGES } from "../packages/config/calendar.ts";

const file = JSON.parse(readFileSync(resolve(import.meta.dir, "../contracts/calendar/us-equities-24x5.json"), "utf8"));
const u = (iso: string) => Date.parse(iso) / 1000;
const H = 3600;

test("the contract's calendar file is generated from this module (no drift)", () => {
  expect(file).toEqual(JSON.parse(JSON.stringify(calendarFile())));
});

test("session bitmap: Monday 00:00 to Friday 21:00 UTC, and Sunday 23:00 UTC (Chainlink 24/5 in EST and EDT)", () => {
  let open = 0;
  for (let h = 0; h < 168; h++) if ((OPEN_HOURS >> BigInt(h)) & 1n) open++;
  expect(open).toBe(118);
  expect(isOpen(u("2027-01-15T20:59:59Z"))).toBe(true); // Fri 15:59:59 ET
  expect(isOpen(u("2027-01-15T21:00:00Z"))).toBe(false); // Fri 16:00 ET in winter: earlier than 17:00, never later
  expect(isOpen(u("2027-07-16T21:00:00Z"))).toBe(false); // Fri 17:00 ET in summer: the listed close
  expect(isOpen(u("2027-01-10T22:59:59Z"))).toBe(false);
  expect(isOpen(u("2027-01-10T23:00:00Z"))).toBe(true); // Sun 18:00 ET in winter: the listed open
  expect(isOpen(u("2027-01-16T12:00:00Z"))).toBe(false); // Saturday
});

test("holidays close from 18:00 ET the evening before to 18:00 ET on the day, daylight time included", () => {
  const byName = Object.fromEntries(closures().map((c) => [c.name, c]));
  expect(byName["Martin Luther King, Jr. Day"]).toMatchObject({ start: u("2027-01-17T23:00:00Z"), end: u("2027-01-18T23:00:00Z") });
  expect(byName["Memorial Day"]).toMatchObject({ start: u("2027-05-30T22:00:00Z"), end: u("2027-05-31T22:00:00Z") });
  expect(byName["Christmas Day"]).toMatchObject({ start: u("2026-12-24T23:00:00Z"), end: u("2026-12-25T23:00:00Z") });
  expect(closures().length).toBe(11);
  expect(easternOffset(u("2027-03-14T06:59:59Z"))).toBe(-5);
  expect(easternOffset(u("2027-03-14T07:00:00Z"))).toBe(-4);
  expect(easternOffset(u("2027-11-07T05:59:59Z"))).toBe(-4);
  expect(easternOffset(u("2027-11-07T06:00:00Z"))).toBe(-5);
});

test("regime: LIVE only inside an open session and within liveMaxAge; else HELD or STALE by age (spec ages)", () => {
  const { liveMaxAge: live, maxHeldAge: held } = VECTOR_AGES;
  const wed = u("2027-01-13T15:00:00Z");
  const sat = u("2027-01-16T12:00:00Z");
  expect(regime(wed, wed, live, held)).toBe("LIVE");
  expect(regime(sat, sat, live, held)).toBe("HELD"); // a Saturday read with a fresh updatedAt is not LIVE
  expect(regime(wed, wed - 4501, live, held)).toBe("HELD");
  expect(regime(wed, wed - 100 * H, live, held)).toBe("HELD");
  expect(regime(wed, wed - 113.5 * H, live, held)).toBe("STALE"); // four-day closure
  expect(regime(u("2027-01-18T15:00:00Z"), u("2027-01-15T20:00:00Z"), live, held)).toBe("HELD"); // Monday holiday
});

test("shared vectors (B1 parity): the same file the forge test runs through the registry and router", () => {
  const v = vectors();
  expect(v.length).toBe(file.vectorTs.length);
  for (let i = 0; i < v.length; i++) {
    expect(String(v[i]!.ts)).toBe(file.vectorTs[i]);
    expect(isOpen(v[i]!.ts)).toBe(file.vectorOpen[i]);
    expect(["LIVE", "HELD", "STALE"].indexOf(regime(v[i]!.ts, v[i]!.updatedAt, VECTOR_AGES.liveMaxAge, VECTOR_AGES.maxHeldAge))).toBe(file.vectorRegime[i]);
  }
  // every boundary the owner named is among them
  for (const k of ["session end", "Sat 12:00 UTC, fresh updatedAt: not LIVE", "MLK", "four-day closure", "liveMaxAge + 1", "Christmas"]) {
    expect(v.some((x) => x.label.includes(k))).toBe(true);
  }
});
