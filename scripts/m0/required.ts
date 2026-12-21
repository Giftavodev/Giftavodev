/**
 * The rows chain-facts.json must hold (M0 acceptance: every row has a value, a block number and a status; the build
 * fails if any required row is missing). Built from the spec's tests T1, T2, T3, T7, T8 and T12 (Backend 12), for
 * mainnet 4663 and, where a chain object is involved, testnet 46630 (SPEC_NOTES N-001). T5 rows are recorded too
 * (four weekends of data), as PENDING until ready.
 */
import { LAUNCH_TICKERS } from "../../packages/config/limits.ts";
import { STATUSES, type ChainFacts, type Row } from "./lib.ts";

export const M = 4663;
export const T = 46630;

/** Contracts named in Backend section 1 and looked for on both chains. */
export const CHAIN_OBJECTS = ["usdg", "weth", "permit2", "l2Multicall", "uniV3Factory", "uniV4PoolManager", "uniV4StateView", "uniV4Quoter"] as const;
export const ENTRY_POINT_VERSIONS = ["0.6", "0.7", "0.8"] as const;

export function requiredRowIds(): string[] {
  const ids: string[] = [];
  for (const c of [M, T]) {
    ids.push(`T1.${c}.chainId`, `T1.${c}.nodeVersion`, `T1.${c}.stockTokenBeacon`, `T1.${c}.registry`);
    for (const o of CHAIN_OBJECTS) ids.push(`T1.${c}.${o}`);
    for (const t of LAUNCH_TICKERS) {
      ids.push(`T1.${c}.token.${t}`);
      ids.push(`T2.${c}.feed.${t}`, `T2.${c}.oraclePaused.${t}`);
      ids.push(`T3.${c}.multiplier.${t}`, `T3.${c}.multiplierEmbedded.${t}`);
    }
    ids.push(`T2.${c}.sequencerUptimeFeed`);
    ids.push(`T7.${c}.usdgDecimals`, `T7.${c}.usdgPermitFunctions`, `T7.${c}.permit2Domain`);
    for (const v of ENTRY_POINT_VERSIONS) ids.push(`T8.${c}.entryPoint.${v}`);
    ids.push(`T8.${c}.bundler`, `T8.${c}.p256Precompile`, `T8.${c}.accountFactory`);
  }
  ids.push(`T1.${M}.eip7623`, `T1.${M}.tokenAdminSurface`, `T1.${M}.registryTickerLookup`);
  for (const t of LAUNCH_TICKERS) {
    ids.push(`T2.${M}.heartbeat.${t}`, `T2.${M}.weekendMovement.${t}`, `T3.${M}.pastUpdateContinuity.${t}`);
    ids.push(`T5.${M}.weekendPoolDrift.${t}`, `T12.${M}.finalTerms.${t}`);
  }
  ids.push(`T12.${M}.restrictedList`, `T12.${M}.uaeListed`);
  ids.push(`T6.${M}.roleHolders`, `T6.${M}.blockedAccounts`, `T6.${M}.upgrades`);
  return ids;
}

/** Problems with a chain-facts file; empty means it passes. */
export function problems(facts: ChainFacts): string[] {
  const out: string[] = [];
  const byId = new Map<string, Row>();
  for (const r of facts.rows) {
    if (byId.has(r.id)) out.push(`${r.id}: listed twice`);
    byId.set(r.id, r);
  }
  for (const id of requiredRowIds()) {
    const r = byId.get(id);
    if (!r) {
      out.push(`${id}: required row missing`);
      continue;
    }
    if (typeof r.value !== "string" || !r.value.trim()) out.push(`${id}: no value`);
    if (!Number.isInteger(r.block) || r.block <= 0) out.push(`${id}: no block number`);
    if (!STATUSES.includes(r.status)) out.push(`${id}: unknown status "${r.status}"`);
    if (r.status === "PENDING" && !/^\d{4}-\d{2}-\d{2}$/.test(r.readyBy ?? "")) out.push(`${id}: PENDING without a ready date`);
    if (r.status === "REPLACED" && !r.specValue) out.push(`${id}: REPLACED without the spec value it replaces`);
  }
  return out;
}

export type Summary = Record<"verified" | "replaced" | "unverified" | "pending" | "mock" | "deploy", number>;

export function summarize(rows: Row[], chainId?: number): Summary {
  const s: Summary = { verified: 0, replaced: 0, unverified: 0, pending: 0, mock: 0, deploy: 0 };
  for (const r of rows) if (chainId === undefined || r.chainId === chainId) s[r.status.toLowerCase() as keyof Summary]++;
  return s;
}
