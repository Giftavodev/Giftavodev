import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import {
  additionalSellingRestrictions,
  namedRestrictions,
  p256Vector,
  pdfText,
  prohibitedJurisdictions,
  pushedSelectors,
  readyAfterWeekends,
  wordToAddress,
  type ChainFacts,
  type Row,
} from "./lib.ts";
import { problems, requiredRowIds, summarize } from "./required.ts";

test("PUSH4 selectors are read from bytecode, PUSH data is skipped", () => {
  // PUSH4 a9059cbb, PUSH1 63 (an opcode value as data), PUSH4 70a08231
  const sels = pushedSelectors(`0x63a9059cbb60636370a08231`);
  expect([...sels]).toEqual(["a9059cbb", "70a08231"]);
  expect(pushedSelectors("0x").size).toBe(0);
});

test("storage word to address", () => {
  expect(wordToAddress(`0x000000000000000000000000e10b6f6b275de231345c20d14ab812db62151b00`)).toBe("0xe10b6f6b275de231345c20d14ab812db62151b00");
  expect(wordToAddress(`0x${"0".repeat(64)}`)).toBeNull();
});

test("PDF text from Flate streams, and the selling-restrictions field", () => {
  const content = "BT (ISIN JE00BX9H9N83. ECB eligibility ...) Tj T*\n(Additional Selling Restrictions None. Post-issuance information The Issuer) Tj ET";
  const pdf = Buffer.concat([Buffer.from("%PDF-1.7\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n", "latin1"), deflateSync(Buffer.from(content, "latin1")), Buffer.from("\nendstream\nendobj\n", "latin1")]);
  const text = pdfText(pdf);
  expect(text).toContain("ISIN JE00BX9H9N83");
  expect(additionalSellingRestrictions(text)).toBe("None.");
  expect(additionalSellingRestrictions("nothing here")).toBeNull();
});

test("restricted-jurisdiction sentences are parsed", () => {
  const page = "subject to restrictions in certain jurisdictions, including, without limitation, the U.S., Canada, the United Kingdom, and Switzerland, as set out in the Base Prospectus. Prohibited Investors currently include investors in the following jurisdictions (which may be subject to change): Cuba, Belarus, Iran, North Korea, Russia, Syria, Ukraine, South Sudan, Sudan, Myanmar, and Venezuela.";
  expect(namedRestrictions(page)).toEqual(["U.S.", "Canada", "United Kingdom", "Switzerland"]);
  expect(prohibitedJurisdictions(page)).toEqual(["Cuba", "Belarus", "Iran", "North Korea", "Russia", "Syria", "Ukraine", "South Sudan", "Sudan", "Myanmar", "Venezuela"]);
});

test("ready dates count whole weekends that have not started", () => {
  expect(readyAfterWeekends(new Date("2026-12-12T12:00:00Z"), 1)).toBe("2026-12-21"); // a Saturday: this weekend does not count
  expect(readyAfterWeekends(new Date("2026-12-10T12:00:00Z"), 1)).toBe("2026-12-14"); // a Thursday
  expect(readyAfterWeekends(new Date("2026-12-12T12:00:00Z"), 4)).toBe("2027-01-11");
});

test("P-256 vector is 160 bytes and the tampered copy differs only in the hash", async () => {
  const v = await p256Vector();
  expect(v.valid.length).toBe(2 + 320);
  expect(v.invalid.slice(66)).toBe(v.valid.slice(66));
  expect(v.invalid.slice(0, 66)).not.toBe(v.valid.slice(0, 66));
});

const row = (id: string, over: Partial<Row> = {}): Row => ({ id, test: "T1", chainId: 4663, item: id, value: "x", block: 1, status: "VERIFIED", evidence: "e", ...over });
const full = (): ChainFacts => ({ generatedAt: "2026-12-12T00:00:00Z", runner: "t", blocks: { 4663: 1, 46630: 1 }, rows: requiredRowIds().map((id) => row(id)) });

test("a complete file passes; a missing required row fails", () => {
  expect(problems(full())).toEqual([]);
  const f = full();
  f.rows = f.rows.filter((r) => r.id !== "T7.4663.usdgDecimals");
  expect(problems(f)).toEqual(["T7.4663.usdgDecimals: required row missing"]);
});

test("rows need a value, a block and a known status; PENDING needs a date; REPLACED needs the spec value", () => {
  const f = full();
  f.rows[0] = { ...f.rows[0]!, value: "" };
  f.rows[1] = { ...f.rows[1]!, block: 0 };
  f.rows[2] = { ...f.rows[2]!, status: "MAYBE" as never };
  f.rows[3] = { ...f.rows[3]!, status: "PENDING" };
  f.rows[4] = { ...f.rows[4]!, status: "REPLACED" };
  f.rows.push({ ...f.rows[5]! });
  const p = problems(f).join("\n");
  expect(p).toContain("no value");
  expect(p).toContain("no block number");
  expect(p).toContain('unknown status "MAYBE"');
  expect(p).toContain("PENDING without a ready date");
  expect(p).toContain("REPLACED without the spec value");
  expect(p).toContain("listed twice");
});

test("required rows cover T1, T2, T3, T7, T8, T12 on both chains", () => {
  const ids = requiredRowIds();
  for (const t of ["T1", "T2", "T3", "T7", "T8", "T12"]) expect(ids.some((i) => i.startsWith(`${t}.4663.`))).toBe(true);
  for (const t of ["T1", "T2", "T3", "T7", "T8"]) expect(ids.some((i) => i.startsWith(`${t}.46630.`))).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
});

test("summary counts by status", () => {
  const s = summarize([row("a"), row("b", { status: "MOCK", chainId: 46630 }), row("c", { status: "PENDING", readyBy: "2026-12-21" })]);
  expect(s).toEqual({ verified: 1, replaced: 0, unverified: 0, pending: 1, mock: 1, deploy: 0 });
});

test("the committed chain-facts.json passes the M0 check", () => {
  const p = resolve(import.meta.dir, "../../chain-facts.json");
  if (!existsSync(p)) return; // written by the runner; check.ts fails CI if it is missing
  expect(problems(JSON.parse(readFileSync(p, "utf8")))).toEqual([]);
});
