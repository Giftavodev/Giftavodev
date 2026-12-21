import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CHAIN_IDS, DELAYS_MAINNET, DELAYS_TEST, DELAYS_TEST_MANUAL, delaysFor, FEE_CEILINGS, FEE_SPLIT_BPS, FEES, flatFeeCents, GIFT, LAUNCH_TICKERS } from "../packages/config/limits.ts";

const sol = (p: string) => readFileSync(resolve(import.meta.dir, "../contracts", p), "utf8");
const UNITS: Record<string, number> = { "": 1, minutes: 60, hours: 3600, days: 86400 };

/** d.<name> = <n> [unit]; inside a named function of DeploySettings.sol */
function solDelays(fn: string): Record<string, number> {
  const body = new RegExp(`function ${fn}\\(\\)[\\s\\S]*?\\{([\\s\\S]*?)\\n    \\}`).exec(sol("script/DeploySettings.sol"))![1]!;
  const out: Record<string, number> = {};
  for (const m of body.matchAll(/d\.(\w+) = ([\d_]+)\s*(minutes|hours|days)?;/g)) out[m[1]!] = Number(m[2]!.replaceAll("_", "")) * UNITS[m[3] ?? ""]!;
  return out;
}

test("mainnet delays match the Solidity deploy settings, field by field", () => {
  expect(solDelays("mainnet")).toEqual({ ...DELAYS_MAINNET });
});

test("test-chain delays match the Solidity deploy settings (automated and manual presets)", () => {
  expect(solDelays("testChain")).toEqual({ ...DELAYS_TEST });
  expect(solDelays("manualTest")).toEqual({ ...DELAYS_TEST_MANUAL });
});

test("N-009 line 1: linked delays keep the mainnet proportions on every preset", () => {
  for (const d of [DELAYS_MAINNET, DELAYS_TEST, DELAYS_TEST_MANUAL]) {
    expect(d.noIssueWindow * 4).toBe(d.orderRefundTimeout);
    expect(d.executeBuyLimit * 7).toBe(d.giftExpiryMin * 5);
    expect(d.giftExpiryMin * 90).toBe(d.giftExpiryMax * 7);
    expect(d.extendLimit).toBe(d.giftExpiryMax * 2);
  }
  // HELD window above the mock feeds' liveMaxAge (heartbeat 3600 s x 1.25), at mainnet's maxHeldAge / heartbeat ratio
  for (const d of [DELAYS_TEST, DELAYS_TEST_MANUAL]) expect(d.maxHeldAge).toBe((3600 * 100) / 24);
});

test("N-009 line 2: the manual preset gives a person at least a few minutes", () => {
  for (const [k, v] of Object.entries(DELAYS_TEST_MANUAL)) if (k !== "timelock") expect(v).toBeGreaterThanOrEqual(2 * 60);
});

test("mainnet always gets the spec delays", () => {
  expect(delaysFor(CHAIN_IDS.mainnet)).toBe(DELAYS_MAINNET);
  expect(delaysFor(CHAIN_IDS.testnet)).toBe(DELAYS_TEST);
  expect(DELAYS_MAINNET.timelock).toBe(48 * 3600);
  expect(DELAYS_MAINNET.maxHeldAge).toBe(100 * 3600);
});

test("fee ceilings and split match SpecConstants.sol", () => {
  const s = sol("src/libraries/SpecConstants.sol");
  const c = (n: string) => Number(new RegExp(`${n} = ([\\d_]+);`).exec(s)![1]!.replaceAll("_", ""));
  expect(c("FLAT_FEE_CEILING_USDG")).toBe(FEE_CEILINGS.flatFeeCents * 10_000); // cents -> 6-decimal USDG
  expect(c("SPREAD_CEILING_BPS")).toBe(FEE_CEILINGS.spreadBps);
  expect(c("CARD_FEE_CEILING_BPS")).toBe(FEE_CEILINGS.cardFeeBps);
  expect([c("SPLIT_OPERATIONS_BPS"), c("SPLIT_TREASURY_BPS"), c("SPLIT_PERKS_BPS"), c("SPLIT_BURNER_BPS")]).toEqual([FEE_SPLIT_BPS.operations, FEE_SPLIT_BPS.treasury, FEE_SPLIT_BPS.perksPool, FEE_SPLIT_BPS.burner]);
});

test("working fees sit under the ceilings", () => {
  expect(FEES.spreadBps).toBeLessThanOrEqual(FEE_CEILINGS.spreadBps);
  expect(FEES.cardFeeBpsRange.max).toBeLessThanOrEqual(FEE_CEILINGS.cardFeeBps);
  for (const t of FEES.flatFeeTiers) expect(t.feeCents).toBeLessThanOrEqual(FEE_CEILINGS.flatFeeCents);
});

test("flat fee tiers follow Overview 8 and its worked example", () => {
  expect(flatFeeCents(1_000)).toBe(50);
  expect(flatFeeCents(2_499)).toBe(50);
  expect(flatFeeCents(2_500)).toBe(100);
  // $50 gift: $50.00 + $1.00 fee + $0.25 spread = $51.25
  expect(5_000 + flatFeeCents(5_000) + (5_000 * FEES.spreadBps) / 10_000).toBe(5_125);
});

test("gift bounds and launch list", () => {
  expect(GIFT.minCents).toBe(1_000);
  expect(GIFT.maxPerGiftCents).toBe(100_000);
  expect(GIFT.minExpiryDays).toBe(7);
  expect(GIFT.maxExpiryDays).toBe(90);
  expect([...LAUNCH_TICKERS]).toEqual(["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"]);
});
