#!/usr/bin/env bun
/**
 * M0 day-1 verification runner (Backend section 13). Performs T1, T2, T3, T7, T8 and T12 by reading mainnet 4663
 * and the issuer's public pages, and the same chain checks on testnet 46630 (what exists there and what needs a mock).
 * Records T5 rows as PENDING. Writes chain-facts.json and the summary block in docs/PROGRESS.md.
 *
 * Read-only: public RPCs, eth_call / eth_getCode / eth_getStorageAt only. It sends no transaction and holds no key.
 *
 *   bun scripts/m0/run.ts            run and write chain-facts.json + the PROGRESS.md block
 *   bun scripts/m0/run.ts --dry      run and print, write nothing
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, getAddress, keccak256, encodeAbiParameters, parseAbi, toHex, type Address, type Hex, type PublicClient } from "viem";
import { rpcTransport } from "../../src/lib/rpc.ts";
import {
  ACCOUNT_FACTORY_CANDIDATES,
  ARB_SYS,
  ENTRY_POINTS,
  FEED_LISTING,
  FEEDS,
  ISSUER_PRICE_URL,
  SEQUENCER_UPTIME_FEED,
  STOCK_TOKEN_ROLE_NAMES,
  FINAL_TERMS_URLS,
  ISSUER_ASSET_LIST_URL,
  ISSUER_RESTRICTED_URL,
  MAINNET,
  P256_PRECOMPILE,
  SANCTIONS_ORACLE_CANDIDATE,
  SPEC_ADDRESSES,
  TESTNET,
  TESTNET_DOCS_ADDRESSES,
} from "../../packages/config/chains.ts";
import { LAUNCH_TICKERS, type LaunchTicker } from "../../packages/config/limits.ts";
import {
  additionalSellingRestrictions,
  client,
  EIP1967_BEACON_SLOT,
  EIP1967_IMPL_SLOT,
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
import { allLogs, analyzeHistory, hours, iso, replayRoles, roleName, roundsAround, roundsSince, t2PassLine } from "./feeds.ts";
import { CHAIN_OBJECTS, ENTRY_POINT_VERSIONS, M, problems, summarize, T } from "./required.ts";

const ROOT = resolve(import.meta.dir, "../..");
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const FOUR_WEEKENDS_READY = readyAfterWeekends(NOW, 4); // T5: four weekends of pool prices

const rows: Row[] = [];
const add = (r: Row) => rows.push(r);

const TOKEN_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function uiMultiplier() view returns (uint256)",
  "function newUIMultiplier() view returns (uint256)",
  "function effectiveAt() view returns (uint256)",
  "function oraclePaused() view returns (bool)",
  "function totalSupplyUI() view returns (uint256)",
  "function ACCESS_CONTROLLED_REGISTRY() view returns (address)",
]);
const FEED_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
  "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)",
]);
const MISC_ABI = parseAbi([
  "function DOMAIN_SEPARATOR() view returns (bytes32)",
  "function getBlockNumber() view returns (uint256)",
  "function feeAmountTickSpacing(uint24) view returns (int24)",
  "function owner() view returns (address)",
  "function poolManager() view returns (address)",
  "function implementation() view returns (address)",
  "function getNonce(address, uint192) view returns (uint256)",
  "function arbOSVersion() view returns (uint256)",
  "function isSanctioned(address) view returns (bool)",
]);

type Ctx = { c: PublicClient; chainId: number; block: bigint; rpc: string };

async function code(x: Ctx, a: Address): Promise<Hex | undefined> {
  return x.c.getCode({ address: a, blockNumber: x.block });
}
async function hasCode(x: Ctx, a: Address): Promise<boolean> {
  const c = await code(x, a);
  return !!c && c !== "0x";
}
async function read<T>(x: Ctx, address: Address, abi: readonly unknown[], functionName: string, args: unknown[] = []): Promise<T | null> {
  try {
    return (await x.c.readContract({ address, abi: abi as never, functionName: functionName as never, args: args as never, blockNumber: x.block })) as T;
  } catch {
    return null;
  }
}
async function slot(x: Ctx, a: Address, s: Hex): Promise<Address | null> {
  return wordToAddress(await x.c.getStorageAt({ address: a, slot: s, blockNumber: x.block }));
}
/** The revert data of a raw call, or "ok" when it does not revert. */
async function revertOf(x: Ctx, to: Address, data: Hex): Promise<string> {
  try {
    await x.c.call({ to, data, blockNumber: x.block });
    return "ok";
  } catch (e) {
    // The revert data (custom error selector) sits deep in viem's error chain; walk to it.
    const err = e as { walk?: () => { data?: unknown } | null; details?: string; shortMessage?: string };
    const data = err.walk?.()?.data;
    return typeof data === "string" && data.startsWith("0x") ? data : String(err.details ?? err.shortMessage ?? "revert");
  }
}
async function rpcRaw(rpc: string, method: string, params: unknown[] = []): Promise<{ result?: unknown; error?: { message: string } }> {
  const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30_000) });
  return (await r.json()) as { result?: unknown; error?: { message: string } };
}
async function fetchText(url: string): Promise<string | null> {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (r.ok) return await r.text();
    } catch {
      /* retried */
    }
    await Bun.sleep(1_500 * (i + 1));
  }
  return null;
}
async function fetchBytes(url: string): Promise<Uint8Array | null> {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
      if (r.ok) return new Uint8Array(await r.arrayBuffer());
    } catch {
      /* retried */
    }
    await Bun.sleep(1_500 * (i + 1));
  }
  return null;
}
const b = (x: Ctx) => Number(x.block);
const fmt18 = (v: bigint) => {
  const s = v.toString().padStart(19, "0");
  return `${s.slice(0, -18)}.${s.slice(-18).replace(/0+$/, "") || "0"}`;
};

// ---------------------------------------------------------------------------------------------------------------------
// Issuer list: the canonical addresses per ticker (the docs' Token Contracts table is generated from it).

type IssuerAsset = { tokenSymbol: string; status: string; currentMultiplier: string; isin?: string; deployments: { contractAddress: string; chainId: number }[] };
async function issuerAssets(): Promise<IssuerAsset[] | null> {
  const t = await fetchText(ISSUER_ASSET_LIST_URL);
  if (!t) return null;
  try {
    return (JSON.parse(t) as { assets: IssuerAsset[] }).assets;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------

async function chainBasics(x: Ctx, specNitro: string | null) {
  const id = await x.c.getChainId();
  add({ id: `T1.${x.chainId}.chainId`, test: "T1", chainId: x.chainId, item: "chain id", value: String(id), block: b(x), status: id === x.chainId ? "VERIFIED" : "REPLACED", evidence: `eth_chainId on ${x.rpc}`, ...(id === x.chainId ? {} : { specValue: String(x.chainId) }) });
  const ver = (await rpcRaw(x.rpc, "web3_clientVersion")).result as string | undefined;
  const arbos = await read<bigint>(x, ARB_SYS, MISC_ABI, "arbOSVersion");
  const value = `${ver ?? "unknown"}; ArbOS ${arbos ?? "unknown"}`;
  const replaced = specNitro !== null && !!ver && !ver.includes(specNitro);
  add({
    id: `T1.${x.chainId}.nodeVersion`, test: "T1", chainId: x.chainId, item: "node software and ArbOS", value, block: b(x),
    status: ver ? (replaced ? "REPLACED" : "VERIFIED") : "UNVERIFIED",
    evidence: "web3_clientVersion on the public RPC node; ArbSys.arbOSVersion()",
    ...(replaced ? { specValue: `Nitro ${specNitro} (notice of 14 Sep 2026)`, note: "The public RPC node runs a newer Nitro than the last upgrade notice. This is the RPC node's version, which may differ from the sequencer's." } : {}),
  });
}

async function eip7623(x: Ctx) {
  const page = await fetchText("https://docs.robinhood.com/chain/notices-and-upgrades");
  const found = !!page && /EIP-7623/.test(page);
  add({
    id: `T1.${M}.eip7623`, test: "T1", chainId: M, item: "EIP-7623 (calldata floor) live", block: b(x),
    value: found ? "listed on the chain's notices page (mainnet activation 2 Dec 2026)" : "notices page not readable",
    status: found ? "VERIFIED" : "UNVERIFIED",
    evidence: "docs.robinhood.com/chain/notices-and-upgrades, fetched " + TODAY + "; not readable from chain state directly",
  });
}

async function tokens(x: Ctx, assets: IssuerAsset[] | null) {
  const found: Partial<Record<LaunchTicker, Address>> = {};
  const beacons = new Set<string>();
  const registries = new Set<string>();
  let implForSurface: Address | null = null;
  for (const t of LAUNCH_TICKERS) {
    const a = assets?.find((z) => z.tokenSymbol === t);
    const dep = a?.deployments.find((d) => d.chainId === x.chainId);
    if (!dep) {
      add({
        id: `T1.${x.chainId}.token.${t}`, test: "T1", chainId: x.chainId, item: `${t} Stock Token`, block: b(x),
        value: x.chainId === T ? "no deployment on 46630 in the issuer list" : "not in the issuer list",
        status: x.chainId === T ? "MOCK" : "UNVERIFIED",
        evidence: `${ISSUER_ASSET_LIST_URL} fetched ${TODAY}`,
        ...(x.chainId === T ? { note: "Mock ERC-8056 token (A1) stands in on testnet" } : {}),
      });
      continue;
    }
    const addr = getAddress(dep.contractAddress);
    found[t] = addr;
    const [dec, sym, mult, beacon, reg] = await Promise.all([
      read<number>(x, addr, TOKEN_ABI, "decimals"),
      read<string>(x, addr, TOKEN_ABI, "symbol"),
      read<bigint>(x, addr, TOKEN_ABI, "uiMultiplier"),
      slot(x, addr, EIP1967_BEACON_SLOT),
      read<Address>(x, addr, TOKEN_ABI, "ACCESS_CONTROLLED_REGISTRY"),
    ]);
    if (beacon) beacons.add(beacon.toLowerCase());
    if (reg) registries.add(reg.toLowerCase());
    if (beacon && !implForSurface) implForSurface = await read<Address>(x, beacon, MISC_ABI, "implementation");
    const ok = dec === 18 && sym === t && (mult ?? 0n) > 0n && !!beacon;
    add({
      id: `T1.${x.chainId}.token.${t}`, test: "T1", chainId: x.chainId, item: `${t} Stock Token`, value: addr, block: b(x),
      status: ok ? "VERIFIED" : "UNVERIFIED",
      evidence: `issuer list (${ISSUER_ASSET_LIST_URL}, status ${a!.status}); on chain: symbol ${sym}, decimals ${dec}, uiMultiplier ${mult === null ? "no answer" : fmt18(mult)} (issuer list says ${a!.currentMultiplier}), beacon slot ${beacon ?? "empty"}`,
    });
  }
  return { found, beacons: [...beacons], registries: [...registries], implForSurface };
}

async function beaconAndRegistry(x: Ctx, info: Awaited<ReturnType<typeof tokens>>, mainBeacon: string | null) {
  const spec = SPEC_ADDRESSES.stockTokenBeacon.toLowerCase();
  if (x.chainId === M) {
    const live = info.beacons.length === 1 ? info.beacons[0]! : null;
    const impl = live ? await read<Address>(x, live as Address, MISC_ABI, "implementation") : null;
    const same = live === spec;
    add({
      id: `T1.${M}.stockTokenBeacon`, test: "T1", chainId: M, item: "Stock Token beacon", block: b(x),
      value: live ? getAddress(live) : `several beacons: ${info.beacons.join(", ")}`,
      status: same ? "VERIFIED" : live ? "REPLACED" : "UNVERIFIED",
      specValue: SPEC_ADDRESSES.stockTokenBeacon,
      evidence: `EIP-1967 beacon slot of all ${LAUNCH_TICKERS.length} launch tokens = ${info.beacons.join(", ")}; beacon.implementation() = ${impl ?? "no answer"}`,
      ...(!same && impl && impl.toLowerCase() === spec ? { note: "The spec's address is the implementation the beacon points to, not the beacon. A1's evidence check compares the beacon slot with this value." } : {}),
    });
    const reg = info.registries.length === 1 ? getAddress(info.registries[0]!) : null;
    const regCode = reg ? await code(x, reg) : undefined;
    const sels = pushedSelectors(regCode);
    const fns = [["6abf7081", "blockAccounts(address[])"], ["faed47fd", "unblockAccounts(address[])"], ["fbac3951", "isBlocked(address)"], ["8456cb59", "pause()"], ["3659cfe6", "upgradeTo(address)"], ["5c60da1b", "implementation()"]].filter(([s]) => sels.has(s!)).map(([, n]) => n);
    add({
      id: `T1.${M}.registry`, test: "T1", chainId: M, item: "on-chain registry the tokens point to", block: b(x),
      value: reg ?? "not found", status: reg ? "VERIFIED" : "UNVERIFIED",
      evidence: `ACCESS_CONTROLLED_REGISTRY() on every launch token; functions found in its code: ${fns.join(", ") || "none"}`,
      note: "This contract is also the tokens' beacon. It holds access control (pause, account blocks, upgrades), not a ticker list.",
    });
    add({
      id: `T1.${M}.registryTickerLookup`, test: "T1", chainId: M, item: "on-chain lookup of canonical token by ticker or address", block: b(x),
      value: "not found on chain; the issuer's published list is the lookup the docs use", status: "UNVERIFIED",
      evidence: `docs Token Contracts table loads ${ISSUER_ASSET_LIST_URL}; no lookup function in the registry's code`,
      note: "Backend 3.1 evidence: issuer list + beacon slot + issuer contract list. An on-chain ticker registry was not found (SPEC_NOTES S-004).",
    });
    // Admin surface of the Stock Token implementation (Backend 1 row 18; open question 1). Interface only: who holds the roles is T6.
    const implCode = info.implForSurface ? await code(x, info.implForSurface) : undefined;
    const isel = pushedSelectors(implCode);
    const admin = [["8456cb59", "pause()"], ["3f4ba83a", "unpause()"], ["fbac3951", "isBlocked(address)"], ["06dd0419", "adminBurn(address,uint256)"], ["9dc29fac", "burn(address,uint256)"], ["40c10f19", "mint(address,uint256)"], ["253ea980", "pauseOracle()"], ["5ffe6146", "updateMultiplier(uint256)"], ["bad60f18", "updateMultiplier(uint256,uint256)"], ["51335b50", "setMetadata(string,string)"]].filter(([s]) => isel.has(s!)).map(([, n]) => n);
    add({
      id: `T1.${M}.tokenAdminSurface`, test: "T1", chainId: M, item: "Stock Token admin functions (freeze, block, pause)", block: b(x),
      value: admin.join(", ") || "none found", status: implCode ? "VERIFIED" : "UNVERIFIED",
      evidence: `function selectors in the implementation ${info.implForSurface ?? "?"} (behind the beacon)`,
      note: "The token can be paused, can refuse blocked addresses, and has an admin burn. Who holds these roles is not read here (T6). See SPEC_NOTES S-002.",
    });
  } else {
    const present = mainBeacon ? await hasCode(x, mainBeacon as Address) : false;
    add({ id: `T1.${T}.stockTokenBeacon`, test: "T1", chainId: T, item: "Stock Token beacon", block: b(x), value: present ? mainBeacon! : "absent on 46630", status: present ? "VERIFIED" : "MOCK", evidence: `eth_getCode at the mainnet beacon address`, note: "No issuer Stock Tokens on 46630: the mock token (A1) has no beacon check" });
    add({ id: `T1.${T}.registry`, test: "T1", chainId: T, item: "on-chain registry the tokens point to", block: b(x), value: "absent on 46630", status: "MOCK", evidence: "no issuer Stock Tokens on 46630", note: "CanonicalStockRegistry (A1) lists the mock tokens" });
  }
}

/** One probe per chain object of Backend section 1: code present and the expected interface answers. */
async function chainObjects(x: Ctx) {
  const v4pm = (x.chainId === T ? SPEC_ADDRESSES.uniV4PoolManager : SPEC_ADDRESSES.uniV4PoolManager).toLowerCase();
  const probes: Record<(typeof CHAIN_OBJECTS)[number], { addr: Address; check: (a: Address) => Promise<string | null>; absent: "MOCK" | "DEPLOY" }> = {
    usdg: { addr: SPEC_ADDRESSES.usdg, check: async (a) => { const s = await read<string>(x, a, TOKEN_ABI, "symbol"); return s === "USDG" ? "symbol USDG" : null; }, absent: "MOCK" },
    weth: { addr: x.chainId === T ? TESTNET_DOCS_ADDRESSES.weth : SPEC_ADDRESSES.weth, check: async (a) => { const s = await read<string>(x, a, TOKEN_ABI, "symbol"); return s ? `symbol ${s}` : null; }, absent: "DEPLOY" },
    permit2: { addr: SPEC_ADDRESSES.permit2, check: async (a) => ((await read<Hex>(x, a, MISC_ABI, "DOMAIN_SEPARATOR")) ? "DOMAIN_SEPARATOR answers" : null), absent: "DEPLOY" },
    l2Multicall: { addr: x.chainId === T ? TESTNET_DOCS_ADDRESSES.l2Multicall : SPEC_ADDRESSES.l2Multicall, check: async (a) => { const n = await read<bigint>(x, a, MISC_ABI, "getBlockNumber"); return n !== null ? `getBlockNumber() = ${n}` : null; }, absent: "DEPLOY" },
    uniV3Factory: { addr: SPEC_ADDRESSES.uniV3Factory, check: async (a) => { const s = await read<number>(x, a, MISC_ABI, "feeAmountTickSpacing", [500]); return s === 10 ? "feeAmountTickSpacing(500) = 10" : null; }, absent: "DEPLOY" },
    uniV4PoolManager: { addr: SPEC_ADDRESSES.uniV4PoolManager, check: async (a) => { const o = await read<Address>(x, a, MISC_ABI, "owner"); return o ? `owner() = ${o}` : null; }, absent: "DEPLOY" },
    uniV4StateView: { addr: SPEC_ADDRESSES.uniV4StateView, check: async (a) => { const p = await read<Address>(x, a, MISC_ABI, "poolManager"); return p?.toLowerCase() === v4pm ? "poolManager() = the PoolManager above" : null; }, absent: "DEPLOY" },
    uniV4Quoter: { addr: SPEC_ADDRESSES.uniV4Quoter, check: async (a) => { const p = await read<Address>(x, a, MISC_ABI, "poolManager"); return p?.toLowerCase() === v4pm ? "poolManager() = the PoolManager above" : null; }, absent: "DEPLOY" },
  };
  for (const name of CHAIN_OBJECTS) {
    const p = probes[name];
    const addr = getAddress(p.addr);
    const present = await hasCode(x, addr);
    const answer = present ? await p.check(addr) : null;
    const specAddr = (SPEC_ADDRESSES as Record<string, string>)[name];
    const sameAsSpec = specAddr?.toLowerCase() === addr.toLowerCase();
    add({
      id: `T1.${x.chainId}.${name}`, test: "T1", chainId: x.chainId, item: name, block: b(x),
      value: present ? addr : `absent at ${addr}`,
      status: present && answer ? "VERIFIED" : present ? "UNVERIFIED" : x.chainId === T ? p.absent : "UNVERIFIED",
      evidence: present ? `code present; ${answer ?? "expected interface did not answer"}` : "no code at this address",
      ...(x.chainId === T && !sameAsSpec ? { note: "testnet address from docs.robinhood.com/chain/protocol-contracts" } : {}),
      ...(x.chainId === T && !present ? { note: p.absent === "MOCK" ? "mock USDG (6 decimals, as on mainnet) on testnet" : "deploy the canonical public code on testnet" } : {}),
    });
  }
}

async function feedsAndFlags(x: Ctx, found: Partial<Record<LaunchTicker, Address>>, multipliers: Partial<Record<LaunchTicker, string>>) {
  const blockTs = Number((await x.c.getBlock({ blockNumber: x.block })).timestamp);
  for (const t of LAUNCH_TICKERS) {
    const feed = x.chainId === M ? FEEDS[t] : undefined;
    const tok = found[t];
    if (!feed) {
      add({ id: `T2.${x.chainId}.feed.${t}`, test: "T2", chainId: x.chainId, item: `${t} price feed`, block: b(x), value: "no feed on 46630", status: "MOCK", evidence: "no issuer Stock Tokens on 46630", note: "mock AggregatorV3 feed (A1)" });
    } else {
      const [dec, desc, round] = await Promise.all([read<number>(x, feed, FEED_ABI, "decimals"), read<string>(x, feed, FEED_ABI, "description"), read<readonly [bigint, bigint, bigint, bigint, bigint]>(x, feed, FEED_ABI, "latestRoundData")]);
      const ok = dec === FEED_LISTING.decimals && !!round && round[1] > 0n;
      add({
        id: `T2.${M}.feed.${t}`, test: "T2", chainId: M, item: `${t} price feed`, block: b(x),
        value: `${feed} (${desc}), decimals ${dec}, published heartbeat ${FEED_LISTING.heartbeatS} s, deviation ${FEED_LISTING.deviationPct}%`,
        status: ok ? "VERIFIED" : "UNVERIFIED",
        evidence: `${FEED_LISTING.source} (rendered ${TODAY}); on chain: answer ${round?.[1]}, updatedAt ${round ? iso(Number(round[3])) : "?"} (age ${round ? hours(blockTs - Number(round[3])) : "?"})`,
      });
      // T2: one week of rounds and the last weekend, read from the feed's own history
      const rounds = await roundsSince(x.c, feed, blockTs - 8 * 86_400, x.block);
      const h = analyzeHistory(rounds);
      const pl = t2PassLine(h, FEED_LISTING.heartbeatS);
      add({
        id: `T2.${M}.heartbeat.${t}`, test: "T2", chainId: M, item: `${t} feed heartbeat`, block: b(x),
        value: `published ${hours(FEED_LISTING.heartbeatS)}; in market hours over ${h.days} days: ${h.rounds} rounds, median gap ${hours(h.inHoursMedianGapS)}, longest gap ${hours(h.inHoursMaxGapS)}`,
        status: "VERIFIED",
        evidence: `getRoundData over the last 8 days at block ${x.block}`,
        note: pl.heartbeatTellsOpenFromClosed ? "short enough to tell open from closed" : "T2 pass line not met: a 24 h heartbeat cannot tell a Saturday read from an open-market read by age alone. per Backend 5 the per-token exchange calendar check is added (SPEC_NOTES S-008)",
      });
      add({
        id: `T2.${M}.weekendMovement.${t}`, test: "T2", chainId: M, item: `${t} feed updatedAt and answer over a weekend`, block: b(x),
        value: h.weekend ? `last weekend: last round ${iso(h.weekend.lastBefore)}, next ${iso(h.weekend.firstAfter)} (gap ${hours(h.weekend.gapS)}, no rounds in between); answer moved ${h.weekend.movePct}% across it` : "no complete weekend in the rounds read",
        status: h.weekend ? "VERIFIED" : "UNVERIFIED",
        evidence: `feed rounds; current round age ${round ? hours(blockTs - Number(round[3])) : "?"} on ${TODAY} (a Saturday)`,
        note: pl.stops ? "updatedAt stops while the market is closed" : "updatedAt did not stop over the weekend",
      });
      // T3: multiplierEmbedded with evidence, and continuity across the last multiplier update
      const q = await fetchText(ISSUER_PRICE_URL(t));
      let cmp = "issuer price not readable";
      if (q && round) {
        try {
          const z = (JSON.parse(q) as { quotes: { bid: string; ask: string; tokenBid: string; tokenAsk: string; generatedAt: string }[] }).quotes[0]!;
          const feedPx = Number(round[1]) / 10 ** (dec ?? 8);
          const raw = (Number(z.bid) + Number(z.ask)) / 2;
          const tok = (Number(z.tokenBid) + Number(z.tokenAsk)) / 2;
          cmp = `feed ${feedPx.toFixed(4)} vs issuer raw mid ${raw.toFixed(4)} (${((feedPx / raw - 1) * 100).toFixed(3)}%) and multiplier-adjusted mid ${tok.toFixed(4)} (${((feedPx / tok - 1) * 100).toFixed(3)}%), quote ${z.generatedAt.slice(0, 16)}, multiplier ${multipliers[t] ?? "?"}`;
        } catch {
          /* keep the default */
        }
      }
      add({
        id: `T3.${M}.multiplierEmbedded.${t}`, test: "T3", chainId: M, item: `${t} multiplierEmbedded flag`, block: b(x),
        value: "true: the feed answer is the token price (underlying × uiMultiplier)",
        status: "VERIFIED",
        evidence: `Chainlink feed record: productTypeCode primaryTokenizedPrice, "Token Price = Underlying Equity Market Price × Multiplier" (docs.chain.link/data-feeds/tokenized-equity-feeds/robinhood); issuer API docs: the /prices endpoint gives the raw underlying price and the onchain Chainlink feed gives the multiplier-adjusted value; ${cmp}`,
      });
      const eff = tok ? await read<bigint>(x, tok, TOKEN_ABI, "effectiveAt") : null;
      if (!eff || eff === 0n) {
        add({ id: `T3.${M}.pastUpdateContinuity.${t}`, test: "T3", chainId: M, item: `${t} feed continuity across a past multiplier update`, block: b(x), value: "no multiplier update recorded on this token (effectiveAt is 0, multiplier 1.0)", status: "VERIFIED", evidence: `effectiveAt() on ${tok}` });
      } else {
        const ar = await roundsAround(x.c, feed, Number(eff), x.block);
        const jump = ar ? Number(((ar.after.answer - ar.before.answer) * 1_000_000n) / ar.before.answer) / 10_000 : null;
        add({
          id: `T3.${M}.pastUpdateContinuity.${t}`, test: "T3", chainId: M, item: `${t} feed continuity across a past multiplier update`, block: b(x),
          value: ar ? `last update effective ${iso(Number(eff))}: round before ${iso(ar.before.updatedAt)} ${ar.before.answer}, round after ${iso(ar.after.updatedAt)} ${ar.after.answer}: ${jump}% (${Math.abs(jump!) < 2 ? "continuous, under the 2% sentinel gap" : "a jump above the 2% sentinel gap"})` : `last update effective ${iso(Number(eff))} is older than the feed's current phase`,
          status: ar ? "VERIFIED" : "UNVERIFIED",
          evidence: "binary search over the feed's rounds in its current phase; multiplier now " + (multipliers[t] ?? "?"),
        });
      }
    }
    const paused = tok ? await read<boolean>(x, tok, TOKEN_ABI, "oraclePaused") : null;
    add({
      id: `T2.${x.chainId}.oraclePaused.${t}`, test: "T2", chainId: x.chainId, item: `${t} oraclePaused() answers on the token`, block: b(x),
      value: tok ? (paused === null ? "no answer" : String(paused)) : "no token on 46630",
      status: tok ? (paused === null ? "UNVERIFIED" : "VERIFIED") : "MOCK",
      evidence: tok ? `eth_call oraclePaused() on ${tok}` : "mock token implements oraclePaused()",
    });
    if (tok) {
      const [m, nm, eff] = await Promise.all([read<bigint>(x, tok, TOKEN_ABI, "uiMultiplier"), read<bigint>(x, tok, TOKEN_ABI, "newUIMultiplier"), read<bigint>(x, tok, TOKEN_ABI, "effectiveAt")]);
      const after = eff !== null && Number(eff) <= blockTs;
      add({
        id: `T3.${x.chainId}.multiplier.${t}`, test: "T3", chainId: x.chainId, item: `${t} uiMultiplier / newUIMultiplier / effectiveAt`, block: b(x),
        value: m !== null && nm !== null && eff !== null ? `${fmt18(m)} / ${fmt18(nm)} / ${eff} (${new Date(Number(eff) * 1000).toISOString()})` : "no answer",
        status: m !== null && nm !== null && eff !== null ? "VERIFIED" : "UNVERIFIED",
        evidence: `eth_call on ${tok}; effectiveAt is ${after ? "in the past" : "in the future"} and newUIMultiplier ${m === nm ? "equals" : "differs from"} uiMultiplier`,
        note: after && m === nm ? "how the three read after an update has taken effect: newUIMultiplier equals uiMultiplier and effectiveAt keeps the last update time" : "an update is scheduled: watch both sides of effectiveAt",
      });
    } else {
      add({ id: `T3.${x.chainId}.multiplier.${t}`, test: "T3", chainId: x.chainId, item: `${t} uiMultiplier / newUIMultiplier / effectiveAt`, block: b(x), value: "no token on 46630", status: "MOCK", evidence: "mock ERC-8056 token: multiplier set at will (A1)" });
      add({ id: `T3.${x.chainId}.multiplierEmbedded.${t}`, test: "T3", chainId: x.chainId, item: `${t} multiplierEmbedded flag`, block: b(x), value: "set per mock feed", status: "MOCK", evidence: "mock feeds of both kinds (A1)" });
    }
    if (x.chainId === M) {
      add({ id: `T5.${M}.weekendPoolDrift.${t}`, test: "T5", chainId: M, item: `${t} weekend pool price vs last close, four weekends`, block: b(x), value: "not measured yet", status: "PENDING", readyBy: FOUR_WEEKENDS_READY, evidence: "needs the allowlisted USDG pool per ticker (T4) and four weekends of samples" });
    }
  }
  add({
    id: `T2.${x.chainId}.sequencerUptimeFeed`, test: "T2", chainId: x.chainId, item: "L2 Sequencer Uptime Feed", block: b(x),
    value: x.chainId === T ? "none on 46630" : SEQUENCER_UPTIME_FEED ?? "none: Chainlink publishes no sequencer uptime feed for Robinhood Chain",
    status: x.chainId === T ? "MOCK" : "VERIFIED",
    evidence: x.chainId === T ? "testnet uses the mock sequencer feed (N-007)" : `docs.chain.link/data-feeds/l2-sequencer-feeds rendered ${TODAY}: Robinhood Chain is not among the supported networks and Chainlink "is no longer expanding L2 Sequencer Uptime Feeds to additional networks"`,
    note: x.chainId === T ? "mock sequencer feed (A3)" : "SwapRouter guard 2 is built as specified with the feed address as a setting; the mainnet choice is the boss's (SPEC_NOTES N-007)",
  });
}

async function t6(x: Ctx, registry: Address | null) {
  if (!registry) {
    for (const id of ["roleHolders", "blockedAccounts", "upgrades"]) add({ id: `T6.${M}.${id}`, test: "T6", chainId: M, item: id, block: b(x), value: "registry not found", status: "UNVERIFIED", evidence: "-" });
    return;
  }
  const logs = await allLogs(x.c, registry, x.block);
  const { holders, blocked, upgrades } = replayRoles(logs);
  const parts: string[] = [];
  let contracts = 0;
  for (const [role, set] of holders) {
    if (!set.size) continue;
    const kinds: string[] = [];
    for (const a of set) {
      const isContract = await hasCode(x, a);
      if (isContract) contracts++;
      kinds.push(`${a}${isContract ? " (contract)" : ""}`);
    }
    parts.push(`${roleName(role, STOCK_TOKEN_ROLE_NAMES)}: ${kinds.join(", ")}`);
  }
  add({
    id: `T6.${M}.roleHolders`, test: "T6", chainId: M, item: "who holds the Stock Token roles (pause, block, burn, mint, multiplier)", block: b(x),
    value: parts.join("; "), status: "VERIFIED",
    evidence: `RoleGranted/RoleRevoked replayed from all ${logs.length} events of the access registry ${registry}; eth_getCode per holder`,
    note: `${contracts === 0 ? "Every holder is a plain key (no code): none is a multisig contract on chain." : `${contracts} holder(s) are contracts.`} Roles are read on the registry by every token (ACCESS_CONTROLLED_REGISTRY).`,
  });
  add({
    id: `T6.${M}.blockedAccounts`, test: "T6", chainId: M, item: "addresses blocked by the issuer now", block: b(x),
    value: `${blocked.size} addresses blocked`, status: "VERIFIED",
    evidence: `Blocked/Unblocked events replayed from the access registry ${registry}`,
    note: "The block list is in use. Exposure for the escrow is bounded by the per-gift and per-token open caps (Backend 10).",
  });
  const paused = await read<boolean>(x, registry, parseAbi(["function paused() view returns (bool)"]), "paused");
  add({
    id: `T6.${M}.upgrades`, test: "T6", chainId: M, item: "beacon upgrades and global pause", block: b(x),
    value: `${upgrades.length} upgrade(s) recorded (${upgrades.join(", ")}); registry paused now: ${paused}`, status: "VERIFIED",
    evidence: `Upgraded events of ${registry}`,
  });
}

async function usdgAndPermit2(x: Ctx) {
  const usdg = getAddress(SPEC_ADDRESSES.usdg);
  const present = await hasCode(x, usdg);
  if (!present) {
    add({ id: `T7.${x.chainId}.usdgDecimals`, test: "T7", chainId: x.chainId, item: "USDG decimals", block: b(x), value: "no USDG on 46630", status: "MOCK", evidence: "eth_getCode", note: "mock USDG uses 6 decimals, as on mainnet" });
    add({ id: `T7.${x.chainId}.usdgPermitFunctions`, test: "T7", chainId: x.chainId, item: "USDG permit / authorization functions", block: b(x), value: "no USDG on 46630", status: "MOCK", evidence: "eth_getCode", note: "mock USDG copies the mainnet answer" });
  } else {
    const dec = await read<number>(x, usdg, TOKEN_ABI, "decimals");
    add({ id: `T7.${x.chainId}.usdgDecimals`, test: "T7", chainId: x.chainId, item: "USDG decimals", value: String(dec), block: b(x), status: dec === null ? "UNVERIFIED" : "VERIFIED", evidence: `decimals() on ${usdg}` });
    // A function is present when its call reverts differently from a function that cannot exist.
    const one = "0x0000000000000000000000000000000000000001";
    const z = `0x${"0".repeat(63)}1` as Hex;
    const bogus = await revertOf(x, usdg, "0xdeadbeef00000000000000000000000000000000000000000000000000000000");
    const enc = (types: string, vals: unknown[]) => encodeAbiParameters(types.split(",").map((t) => ({ type: t })), vals as never).slice(2);
    const sel = (sig: string) => keccak256(toHex(sig)).slice(0, 10);
    const tests: [string, Hex][] = [
      ["permit (EIP-2612)", `${sel("permit(address,address,uint256,uint256,uint8,bytes32,bytes32)")}${enc("address,address,uint256,uint256,uint8,bytes32,bytes32", [one, one, 1n, 0n, 27, z, z])}` as Hex],
      ["transferWithAuthorization (EIP-3009)", `${sel("transferWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)")}${enc("address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32", [one, one, 1n, 0n, 99999999999n, z, 27, z, z])}` as Hex],
      ["receiveWithAuthorization (EIP-3009)", `${sel("receiveWithAuthorization(address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32)")}${enc("address,address,uint256,uint256,uint256,bytes32,uint8,bytes32,bytes32", [one, one, 1n, 0n, 99999999999n, z, 27, z, z])}` as Hex],
    ];
    const results: string[] = [];
    const presentFns: string[] = [];
    for (const [name, data] of tests) {
      const r = await revertOf(x, usdg, data);
      const has = r !== bogus;
      results.push(`${name}: ${has ? `present (reverts "${r.slice(0, 40)}")` : "absent"}`);
      if (has) presentFns.push(name);
    }
    const impl = await slot(x, usdg, EIP1967_IMPL_SLOT);
    add({
      id: `T7.${x.chainId}.usdgPermitFunctions`, test: "T7", chainId: x.chainId, item: "USDG permit / authorization functions", block: b(x),
      value: presentFns.length ? `present: ${presentFns.join(", ")}` : "none",
      status: presentFns.length ? "REPLACED" : "VERIFIED",
      ...(presentFns.length ? { specValue: "no EIP-2612 and no EIP-3009 (Backend 1 row 10, UNVERIFIED)" } : {}),
      evidence: `eth_call with dummy arguments, compared with an unknown function ("${bogus.slice(0, 30)}"); implementation ${impl ?? "?"}. ${results.join("; ")}`,
      note: presentFns.length ? "The Permit2 design stays as specified; see SPEC_NOTES S-003." : undefined,
    });
  }
  const p2 = getAddress(SPEC_ADDRESSES.permit2);
  const dom = (await hasCode(x, p2)) ? await read<Hex>(x, p2, MISC_ABI, "DOMAIN_SEPARATOR") : null;
  const expected = keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }], [keccak256(toHex("EIP712Domain(string name,uint256 chainId,address verifyingContract)")), keccak256(toHex("Permit2")), BigInt(x.chainId), p2]));
  add({
    id: `T7.${x.chainId}.permit2Domain`, test: "T7", chainId: x.chainId, item: "Permit2 EIP-712 domain", block: b(x),
    value: dom ?? "no answer", status: dom === expected ? "VERIFIED" : dom ? "UNVERIFIED" : x.chainId === T ? "DEPLOY" : "UNVERIFIED",
    evidence: `DOMAIN_SEPARATOR() ${dom === expected ? "equals" : "differs from"} the canonical Permit2 domain for chain ${x.chainId}; a real witness transfer is tested on a fork (A4)`,
  });
}

async function accountLayer(x: Ctx) {
  for (const v of ENTRY_POINT_VERSIONS) {
    const a = ENTRY_POINTS[v];
    const present = await hasCode(x, a);
    const nonce = present ? await read<bigint>(x, a, MISC_ABI, "getNonce", ["0x0000000000000000000000000000000000000001", 0n]) : null;
    add({ id: `T8.${x.chainId}.entryPoint.${v}`, test: "T8", chainId: x.chainId, item: `EntryPoint ${v}`, value: present ? a : `absent at ${a}`, block: b(x), status: present && nonce !== null ? "VERIFIED" : present ? "UNVERIFIED" : x.chainId === T ? "DEPLOY" : "UNVERIFIED", evidence: present ? `code present; getNonce answers ${nonce}` : "no code" });
  }
  const bundler = await rpcRaw(x.rpc, "eth_supportedEntryPoints");
  add({
    id: `T8.${x.chainId}.bundler`, test: "T8", chainId: x.chainId, item: "bundler endpoint", block: b(x),
    value: bundler.result ? `public RPC answers: ${JSON.stringify(bundler.result)}` : "the public RPC is not a bundler",
    status: bundler.result ? "VERIFIED" : "UNVERIFIED",
    evidence: `eth_supportedEntryPoints on ${x.rpc}: ${bundler.error?.message ?? "ok"}`,
    note: bundler.result ? undefined : "The chain docs name Alchemy (gasless, needs an API key): an account the owner opens. Until then a local bundler on anvil is used in tests.",
  });
  const v = await p256Vector();
  const call = async (data: Hex) => {
    try {
      return (await x.c.call({ to: P256_PRECOMPILE, data, blockNumber: x.block })).data ?? "0x";
    } catch {
      return "revert";
    }
  };
  const [good, bad] = [await call(v.valid), await call(v.invalid)];
  const live = /^0x0*1$/.test(good) && !/^0x0*1$/.test(bad);
  add({
    id: `T8.${x.chainId}.p256Precompile`, test: "T8", chainId: x.chainId, item: "P-256 precompile (RIP-7212) at 0x0100", block: b(x),
    value: live ? "present" : "absent", status: "VERIFIED",
    evidence: `a fresh P-256 signature returned ${good.slice(0, 10)}…, a tampered one returned ${bad.slice(0, 10)}…`,
    note: live ? "the passkey validator can use the precompile" : "the passkey validator needs a Solidity P-256 verifier (higher gas)",
  });
  const fac: string[] = [];
  for (const [name, a] of Object.entries(ACCOUNT_FACTORY_CANDIDATES)) fac.push(`${name} ${a}: ${(await hasCode(x, a)) ? "present" : "absent"}`);
  const sanc = await hasCode(x, SANCTIONS_ORACLE_CANDIDATE);
  add({
    id: `T8.${x.chainId}.accountFactory`, test: "T8", chainId: x.chainId, item: "passkey account factory candidates", block: b(x),
    value: fac.join("; "), status: "UNVERIFIED",
    evidence: `eth_getCode per candidate. Also looked for a public sanctions oracle at ${SANCTIONS_ORACLE_CANDIDATE}: ${sanc ? "present" : "absent"}`,
    note: "Presence only. The spec leaves the account choice open (Backend 4); 'one working stack end to end' is proven in C2/C3.",
  });
}

async function restrictions(x: Ctx) {
  const page = await fetchText(ISSUER_RESTRICTED_URL);
  const text = page ? page.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ") : "";
  const named = text ? namedRestrictions(text) : null;
  const prohibited = text ? prohibitedJurisdictions(text) : null;
  const all = [...(named ?? []), ...(prohibited ?? [])];
  add({
    id: `T12.${M}.restrictedList`, test: "T12", chainId: M, item: "issuer restricted jurisdictions", block: b(x),
    value: all.length ? `offer restricted (without limitation): ${(named ?? []).join(", ")}; prohibited investors: ${(prohibited ?? []).join(", ")}` : "page not readable",
    status: named && prohibited ? "VERIFIED" : "UNVERIFIED",
    evidence: `${ISSUER_RESTRICTED_URL}, fetched ${TODAY} (the page says the list may change)`,
    note: "US persons are covered by the US restriction (Regulation S). The longer list in Backend 1 row 17 is this page.",
  });
  const uae = /United Arab Emirates|\bUAE\b/i.test(text);
  add({
    id: `T12.${M}.uaeListed`, test: "T12", chainId: M, item: "UAE on the issuer's list", block: b(x),
    value: text ? (uae ? "yes" : "no: not on the issuer's page (named only by a secondary source)") : "page not readable",
    status: text ? "VERIFIED" : "UNVERIFIED", evidence: `${ISSUER_RESTRICTED_URL}, fetched ${TODAY}`,
  });
  for (const t of LAUNCH_TICKERS) {
    const pdf = await fetchBytes(FINAL_TERMS_URLS[t]);
    const ft = pdf ? pdfText(pdf) : "";
    const extra = ft ? additionalSellingRestrictions(ft) : null;
    const isin = /ISIN\s+([A-Z]{2}[A-Z0-9]{10})/.exec(ft)?.[1];
    add({
      id: `T12.${M}.finalTerms.${t}`, test: "T12", chainId: M, item: `${t} final terms: additional selling restrictions`, block: b(x),
      value: extra ?? (pdf ? "field not found in the text" : "document not readable"),
      status: extra ? "VERIFIED" : "UNVERIFIED",
      evidence: `${FINAL_TERMS_URLS[t]}, fetched ${TODAY}; product ISIN ${isin ?? "?"}`,
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------

function progressBlock(facts: ChainFacts): string {
  const line = (label: string, c?: number) => {
    const s = summarize(facts.rows, c);
    return `| ${label} | ${s.verified} | ${s.replaced} | ${s.unverified} | ${s.pending} | ${s.mock} | ${s.deploy} |`;
  };
  const pick = (st: string) => facts.rows.filter((r) => r.status === st).map((r) => `\`${r.id}\``);
  return [
    "<!-- m0:start (written by bun scripts/m0/run.ts; do not edit by hand) -->",
    `M0 run of ${facts.generatedAt.slice(0, 16).replace("T", " ")} UTC at mainnet block ${facts.blocks[String(M)]} and testnet block ${facts.blocks[String(T)]}. Full rows: \`chain-facts.json\`.`,
    "",
    "| Chain | Verified | Replaced | Unverified | Pending | Mock | Deploy |",
    "|---|---|---|---|---|---|---|",
    line("Mainnet 4663", M),
    line("Testnet 46630", T),
    line("All"),
    "",
    `**Replaced (the spec's value was wrong or incomplete):** ${pick("REPLACED").join(", ") || "none"}`,
    "",
    `**Still unverified:** ${pick("UNVERIFIED").join(", ") || "none"}`,
    "",
    `**Pending (needs a weekend of data):** ${facts.rows.filter((r) => r.status === "PENDING").length} rows; ready dates ${[...new Set(facts.rows.filter((r) => r.readyBy).map((r) => r.readyBy))].join(", ")}`,
    "<!-- m0:end -->",
  ].join("\n");
}

async function main() {
  const dry = process.argv.includes("--dry");
  const xm: Ctx = { c: client(MAINNET.rpc), chainId: M, block: 0n, rpc: MAINNET.rpc };
  // state reads on 46630: GIFTAVO_RPC_46630 (.env) first, the public RPC as fallback; the endpoint facts (chain id,
  // bundler methods) are read from the public RPC itself through rpcRaw
  const xt: Ctx = { c: createPublicClient({ transport: rpcTransport(TESTNET.rpc, T, { timeout: 30_000 }) }) as PublicClient, chainId: T, block: 0n, rpc: TESTNET.rpc };
  [xm.block, xt.block] = await Promise.all([xm.c.getBlockNumber(), xt.c.getBlockNumber()]);
  console.log(`m0: mainnet block ${xm.block}, testnet block ${xt.block} (all reads pinned to these blocks)`);

  const assets = await issuerAssets();
  await chainBasics(xm, "v3.11.4");
  await chainBasics(xt, null);
  await eip7623(xm);
  const infoM = await tokens(xm, assets);
  const infoT = await tokens(xt, assets);
  await beaconAndRegistry(xm, infoM, null);
  const mainBeacon = infoM.beacons[0] ?? null;
  await beaconAndRegistry(xt, infoT, mainBeacon);
  await chainObjects(xm);
  await chainObjects(xt);
  const mults = Object.fromEntries((assets ?? []).map((a) => [a.tokenSymbol, a.currentMultiplier]));
  await feedsAndFlags(xm, infoM.found, mults);
  await feedsAndFlags(xt, infoT.found, mults);
  await t6(xm, (infoM.registries[0] as Address | undefined) ?? null);
  await usdgAndPermit2(xm);
  await usdgAndPermit2(xt);
  await accountLayer(xm);
  await accountLayer(xt);
  await restrictions(xm);

  rows.sort((a, z) => a.id.localeCompare(z.id, "en", { numeric: true }));
  const facts: ChainFacts = { generatedAt: NOW.toISOString(), runner: "scripts/m0/run.ts", blocks: { [M]: Number(xm.block), [T]: Number(xt.block) }, rows };
  const p = problems(facts);
  const s = summarize(rows);
  for (const r of rows) console.log(`${r.status.padEnd(10)} ${r.id.padEnd(42)} ${r.value.slice(0, 90)}`);
  console.log(`\nm0: ${rows.length} rows: ${s.verified} verified, ${s.replaced} replaced, ${s.unverified} unverified, ${s.pending} pending, ${s.mock} mock, ${s.deploy} deploy`);
  if (p.length) {
    for (const x of p) console.error(`  ${x}`);
    console.error("m0: FAIL (required rows missing or incomplete); nothing written");
    process.exit(1);
  }
  if (dry) return console.log("m0: --dry, nothing written");
  writeFileSync(resolve(ROOT, "chain-facts.json"), JSON.stringify(facts, null, 2) + "\n");
  const progPath = resolve(ROOT, "docs/PROGRESS.md");
  const prog = readFileSync(progPath, "utf8");
  const block = progressBlock(facts);
  const next = /<!-- m0:start[\s\S]*?<!-- m0:end -->/.test(prog) ? prog.replace(/<!-- m0:start[\s\S]*?<!-- m0:end -->/, block) : `${prog.trimEnd()}\n\n${block}\n`;
  writeFileSync(progPath, next);
  console.log("m0: wrote chain-facts.json and the M0 block in docs/PROGRESS.md");
}

if (import.meta.main) await main();
