#!/usr/bin/env bun
/**
 * Writes contracts/calendar/us-equities-24x5.json from packages/config/calendar.ts: the open-hours bitmap, the holiday
 * closures and the shared test vectors (SPEC_NOTES N-010). Run after changing the calendar; `--check` fails if the
 * file is out of date (CI).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { calendarFile } from "../../packages/config/calendar.ts";

const path = resolve(import.meta.dir, "../../contracts/calendar/us-equities-24x5.json");
const text = JSON.stringify(calendarFile(), null, 2) + "\n";
if (process.argv.includes("--check")) {
  let current = "";
  try { current = readFileSync(path, "utf8"); } catch {}
  if (current !== text) { console.error("calendar: contracts/calendar/us-equities-24x5.json is out of date; run bun scripts/calendar/vectors.ts"); process.exit(1); }
  console.log("calendar: file up to date");
} else {
  writeFileSync(path, text);
  console.log(`calendar: wrote ${path}`);
}
