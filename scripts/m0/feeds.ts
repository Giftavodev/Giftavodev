/**
 * M0 helpers for T2 (feed history), T3 (continuity across a multiplier update) and T6 (who holds the issuer's roles).
 * Read-only. The analysis functions are pure so they can be tested without a chain.
 */
import { keccak256, parseAbi, toHex, type Address, type Hex, type PublicClient } from "viem";
import { MULTICALL3 } from "../../packages/config/chains.ts";

export const FEED_ABI = parseAbi([
  "function decimals() view returns (uint8)",
  "function description() view returns (string)",
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

export type Round = { id: bigint; answer: bigint; updatedAt: number };

const DAY = 86_400;
const HOUR = 3_600;

/** Reads rounds back from the latest until `sinceTs`, within the current phase, in Multicall3 batches. */
export async function roundsSince(c: PublicClient, feed: Address, sinceTs: number, block: bigint, maxRounds = 5_000): Promise<Round[]> {
  const latest = (await c.readContract({ address: feed, abi: FEED_ABI, functionName: "latestRoundData", blockNumber: block })) as readonly [bigint, bigint, bigint, bigint, bigint];
  const phase = latest[0] >> 64n;
  let agg = latest[0] & ((1n << 64n) - 1n);
  const out: Round[] = [{ id: latest[0], answer: latest[1], updatedAt: Number(latest[3]) }];
  while (agg > 1n && out.length < maxRounds && out[out.length - 1]!.updatedAt >= sinceTs) {
    const ids: bigint[] = [];
    for (let i = 0; i < 100 && agg > 1n; i++) ids.push((phase << 64n) | --agg);
    const res = await c.multicall({ multicallAddress: MULTICALL3, blockNumber: block, allowFailure: true, contracts: ids.map((id) => ({ address: feed, abi: FEED_ABI, functionName: "getRoundData", args: [id] }) as const) });
    for (const [i, r] of res.entries()) if (r.status === "success") out.push({ id: ids[i]!, answer: r.result[1], updatedAt: Number(r.result[3]) });
  }
  return out.filter((r) => r.updatedAt > 0).sort((a, z) => a.updatedAt - z.updatedAt);
}

/** The round in effect at `ts` and the first round after it, by binary search over the current phase. */
export async function roundsAround(c: PublicClient, feed: Address, ts: number, block: bigint): Promise<{ before: Round; after: Round } | null> {
  const latest = (await c.readContract({ address: feed, abi: FEED_ABI, functionName: "latestRoundData", blockNumber: block })) as readonly [bigint, bigint, bigint, bigint, bigint];
  const phase = latest[0] >> 64n;
  const get = async (agg: bigint): Promise<Round | null> => {
    try {
      const r = (await c.readContract({ address: feed, abi: FEED_ABI, functionName: "getRoundData", args: [(phase << 64n) | agg], blockNumber: block })) as readonly [bigint, bigint, bigint, bigint, bigint];
      return Number(r[3]) > 0 ? { id: r[0], answer: r[1], updatedAt: Number(r[3]) } : null;
    } catch {
      return null;
    }
  };
  let lo = 1n;
  let hi = latest[0] & ((1n << 64n) - 1n);
  const first = await get(lo);
  if (!first || first.updatedAt > ts) return null; // the update is older than this phase
  while (hi - lo > 1n) {
    const mid = (lo + hi) / 2n;
    const r = await get(mid);
    if (r && r.updatedAt <= ts) lo = mid;
    else hi = mid;
  }
  const before = await get(lo);
  const after = await get(hi);
  return before && after ? { before, after } : null;
}

/** Saturday 12:00 UTC sits inside every weekend closure of a 24/5 market, whatever the daylight-saving offset. */
const isWeekendNoon = (t: number) => {
  const d = new Date(t * 1000);
  return (d.getUTCDay() === 6 || d.getUTCDay() === 0) && d.getUTCHours() === 12;
};
function spansWeekend(a: number, b: number): boolean {
  for (let t = Math.ceil(a / HOUR) * HOUR; t <= b; t += HOUR) if (isWeekendNoon(t)) return true;
  return false;
}

export type FeedHistory = {
  rounds: number;
  days: number;
  inHoursMaxGapS: number;
  inHoursMedianGapS: number;
  weekend: { lastBefore: number; firstAfter: number; gapS: number; roundsInside: number; movePct: number } | null;
};

/** In-hours gaps (not spanning a weekend) and the last complete weekend gap, from rounds sorted by time. */
export function analyzeHistory(rounds: Round[]): FeedHistory {
  const gaps: number[] = [];
  let weekend: FeedHistory["weekend"] = null;
  for (let i = 1; i < rounds.length; i++) {
    const a = rounds[i - 1]!;
    const b = rounds[i]!;
    const g = b.updatedAt - a.updatedAt;
    if (spansWeekend(a.updatedAt, b.updatedAt)) {
      const move = a.answer === 0n ? 0 : Number(((b.answer - a.answer) * 1_000_000n) / a.answer) / 10_000;
      weekend = { lastBefore: a.updatedAt, firstAfter: b.updatedAt, gapS: g, roundsInside: 0, movePct: move };
    } else gaps.push(g);
  }
  const sorted = [...gaps].sort((x, y) => x - y);
  const span = rounds.length ? rounds[rounds.length - 1]!.updatedAt - rounds[0]!.updatedAt : 0;
  return {
    rounds: rounds.length,
    days: Math.round((span / DAY) * 10) / 10,
    inHoursMaxGapS: sorted.length ? sorted[sorted.length - 1]! : 0,
    inHoursMedianGapS: sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0,
    weekend,
  };
}

/**
 * Backend 12, T2 pass line: `updatedAt` stops off-hours, and the heartbeat is short enough to tell open from closed.
 * A read within one heartbeat of the Friday close cannot be told from an open-market read by age alone, so the
 * published heartbeat must be far shorter than the closure (Backend 5 worked thresholds: 1 h against 48 h).
 */
export function t2PassLine(h: FeedHistory, publishedHeartbeatS: number): { stops: boolean; heartbeatTellsOpenFromClosed: boolean; pass: boolean } {
  const stops = !!h.weekend && h.weekend.roundsInside === 0 && h.weekend.gapS > 24 * HOUR;
  const heartbeatTellsOpenFromClosed = publishedHeartbeatS <= 2 * HOUR;
  return { stops, heartbeatTellsOpenFromClosed, pass: stops && heartbeatTellsOpenFromClosed };
}

export const hours = (s: number) => `${(s / HOUR).toFixed(1)} h`;
export const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

// T6 -------------------------------------------------------------------------------------------------------------------

export const TOPIC = {
  roleGranted: keccak256(toHex("RoleGranted(bytes32,address,address)")),
  roleRevoked: keccak256(toHex("RoleRevoked(bytes32,address,address)")),
  blocked: keccak256(toHex("Blocked(address)")),
  unblocked: keccak256(toHex("Unblocked(address)")),
  upgraded: keccak256(toHex("Upgraded(address)")),
};

export type Log = { blockNumber: bigint; logIndex: number; topics: readonly Hex[]; data: Hex };

/** Replays role and block events in order: current holders per role, addresses blocked now, upgrades seen. */
export function replayRoles(logs: Log[]): { holders: Map<Hex, Set<Address>>; blocked: Set<Address>; upgrades: Address[] } {
  const holders = new Map<Hex, Set<Address>>();
  const blocked = new Set<Address>();
  const upgrades: Address[] = [];
  const addr = (t: Hex | undefined) => `0x${(t ?? "").slice(-40)}`.toLowerCase() as Address;
  for (const l of [...logs].sort((a, z) => Number(a.blockNumber - z.blockNumber) || a.logIndex - z.logIndex)) {
    const [t0, t1, t2] = l.topics;
    if (t0 === TOPIC.roleGranted || t0 === TOPIC.roleRevoked) {
      const s = holders.get(t1!) ?? new Set<Address>();
      holders.set(t1!, s);
      if (t0 === TOPIC.roleGranted) s.add(addr(t2));
      else s.delete(addr(t2));
    } else if (t0 === TOPIC.blocked || t0 === TOPIC.unblocked) {
      const a = t1 ? addr(t1) : addr(l.data);
      if (t0 === TOPIC.blocked) blocked.add(a);
      else blocked.delete(a);
    } else if (t0 === TOPIC.upgraded) upgrades.push(addr(t1));
  }
  return { holders, blocked, upgrades };
}

/** All logs of one address, in slices the public RPC accepts (10M blocks), with retries. */
export async function allLogs(c: PublicClient, address: Address, toBlock: bigint, step = 10_000_000n): Promise<Log[]> {
  const out: Log[] = [];
  for (let from = 0n; from <= toBlock; from += step) {
    const to = from + step - 1n > toBlock ? toBlock : from + step - 1n;
    for (let i = 0; ; i++) {
      try {
        const logs = await c.getLogs({ address, fromBlock: from, toBlock: to });
        for (const l of logs) out.push({ blockNumber: l.blockNumber!, logIndex: l.logIndex!, topics: l.topics as Hex[], data: l.data });
        break;
      } catch (e) {
        if (i >= 3) throw e;
        await Bun.sleep(2_000 * (i + 1));
      }
    }
  }
  return out;
}

export const roleName = (id: Hex, names: readonly string[]) =>
  id === `0x${"0".repeat(64)}` ? "DEFAULT_ADMIN_ROLE" : (names.find((n) => keccak256(toHex(n)) === id) ?? `unnamed role ${id.slice(0, 10)}…`);
