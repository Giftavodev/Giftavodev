/**
 * RPC access for every service and script: a request budget per process and patient retries on HTTP 429.
 *
 * The public 46630 RPC rate-limits (2026-12-17: 93 "429 Too Many Requests" in one services run; an unreadable pause
 * flag is treated as raised, so the guardian paused tokens). Every viem client here sends through `limitedFetch`:
 *  - a token bucket per RPC host, shared by every client in the process, that adapts to the RPC: it starts at
 *    GIFTAVO_RPC_RPS requests per second (each item of a JSON-RPC batch counts as one; default 15 for a public RPC,
 *    25 for a private one), halves after a 429 (not below 2 a second) and climbs back by 1 a second for every 10 s
 *    without one, never above the start rate;
 *  - on 429 the whole process waits (Retry-After if given, else 1, 2, 4, 8, 16 s) and retries the same request, up to
 *    six times, so a burst never surfaces as a failed read.
 * A private RPC (GIFTAVO_RPC_46630 in .env, read by Bun) goes first, with the public RPC as the fallback. Its URL holds
 * a key: it is never logged; `redactRpc` removes it from any text that is written out.
 */
import { fallback, http, type Transport } from "viem";

type Bucket = { tokens: number; at: number; rps: number; max: number; holdUntil: number; last429: number; grownAt: number };
const MIN_RPS = 2;
const buckets = new Map<string, Bucket>();

const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Requests per second allowed to one RPC host from this process. */
export function rpsFor(url: string, isPrivate: boolean): number {
  const v = Number(process.env.GIFTAVO_RPC_RPS);
  if (Number.isFinite(v) && v > 0) return v;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)/.test(url)) return 1_000; // the local chain has no limit
  return isPrivate ? 25 : 15;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits until `n` requests fit in the host's budget. */
async function take(host: string, rps: number, n: number) {
  let b = buckets.get(host);
  if (!b) buckets.set(host, (b = { tokens: rps, at: Date.now(), rps, max: rps, holdUntil: 0, last429: 0, grownAt: Date.now() }));
  for (;;) {
    const now = Date.now();
    // climb back after a quiet spell: +1 a second for every 10 s without a 429
    if (b.rps < b.max && now - Math.max(b.last429, b.grownAt) >= 10_000) {
      b.rps = Math.min(b.max, b.rps + 1);
      b.grownAt = now;
    }
    if (now < b.holdUntil) {
      await sleep(b.holdUntil - now);
      continue;
    }
    b.tokens = Math.min(b.rps, b.tokens + ((now - b.at) / 1000) * b.rps);
    b.at = now;
    // a batch larger than the whole bucket goes once the bucket is full, so it never waits forever
    if (b.tokens >= Math.min(n, b.rps)) {
      b.tokens -= n;
      return;
    }
    await sleep(Math.ceil(((Math.min(n, b.rps) - b.tokens) / b.rps) * 1000));
  }
}

const itemsIn = (body: unknown) => {
  if (typeof body !== "string") return 1;
  if (!body.startsWith("[")) return 1;
  try {
    return Math.max(1, (JSON.parse(body) as unknown[]).length);
  } catch {
    return 1;
  }
};

/** The JSON-RPC methods in one request body (a batch has several). */
export const methodsIn = (body: unknown): string[] => {
  if (typeof body !== "string") return ["?"];
  try {
    const j = JSON.parse(body) as { method?: string } | { method?: string }[];
    return (Array.isArray(j) ? j : [j]).map((x) => String(x?.method ?? "?"));
  } catch {
    return ["?"];
  }
};

/**
 * Requests this process sent to a remote RPC, per method, every attempt counted (a provider bills retries too). One
 * line every GIFTAVO_RPC_USAGE_S seconds (default 600) and one when the process ends, so the quota use of each
 * service can be read from its log. Counting only: nothing here changes what is sent.
 */
const usage = new Map<string, number>();
let usageSince = Date.now();
let usageTimer: ReturnType<typeof setInterval> | null = null;
const who = () => (process.argv.slice(2).filter((a) => !a.startsWith("-")).join(" ") || (process.argv[1] ?? "").split("/").pop() || "process");
export function rpcUsageLine(nowMs = Date.now()): string | null {
  const total = [...usage.values()].reduce((a, b) => a + b, 0);
  if (!total) return null;
  const s = Math.max(1, (nowMs - usageSince) / 1000);
  const priv = [...usage.entries()].filter(([m]) => !m.startsWith("public ")).reduce((a, [, n]) => a + n, 0);
  const top = [...usage.entries()].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(", ");
  return `rpc usage: ${who()}: ${total} requests in ${Math.round(s)} s (${Math.round((total * 3600) / s)} an hour, ${Math.round((priv * 3600) / s)} of them to the private RPC): ${top}`;
}
/** Counts one request body; `isPrivate` false marks its methods "public …" (only the private RPC uses a quota). */
export function countRpc(body: unknown, isPrivate = true) {
  for (const m of methodsIn(body)) {
    const k = isPrivate ? m : `public ${m}`;
    usage.set(k, (usage.get(k) ?? 0) + 1);
  }
  if (usageTimer) return;
  const every = Number(process.env.GIFTAVO_RPC_USAGE_S) > 0 ? Number(process.env.GIFTAVO_RPC_USAGE_S) : 600;
  usageTimer = setInterval(() => {
    const l = rpcUsageLine();
    if (l) console.error(l);
    usage.clear();
    usageSince = Date.now();
  }, every * 1000);
  usageTimer.unref?.();
  process.once("exit", () => {
    const l = rpcUsageLine();
    if (l) console.error(l);
  });
}

export const RETRIES_429 = 6;

/** How often this process met a 429 (the stack prints it once a minute when it is not zero). */
export const rpcStats = { limited: 0, gaveUp: 0 };
let lastNote = 0;
const note429 = (host: string, waitMs: number) => {
  rpcStats.limited++;
  if (Date.now() - lastNote < 60_000) return;
  lastNote = Date.now();
  // the host only, never the URL (a private URL holds a key)
  console.error(`rpc: 429 from ${host.split("|")[0]}: waiting ${waitMs} ms, then retrying (${rpcStats.limited} so far in this process)`);
};

/** A fetch for viem's http transport: the budget, then the request, waiting and retrying on 429. */
/** Largest JSON-RPC batch for a budget: half a second's worth, so one batch never breaks the rate by itself. */
export const batchFor = (rps: number) => Math.max(1, Math.min(50, Math.floor(rps / 2)));

/**
 * `timeoutMs` limits each send to the RPC, not the time a request waits for the budget: a queued request is never
 * failed as "took too long" before it was even sent (viem's own timeout would count the wait).
 */
export function limitedFetch(url: string, isPrivate: boolean, timeoutMs = 30_000): typeof fetch {
  const rps = rpsFor(url, isPrivate);
  const host = `${hostOf(url)}|${rps}`;
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const n = itemsIn(init?.body);
    for (let attempt = 0; ; attempt++) {
      await take(host, rps, n);
      if (!/^(127\.0\.0\.1|localhost)(:|$)/.test(hostOf(url))) countRpc(init?.body, isPrivate);
      const r = await fetch(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      // a 429 as HTTP status, or as a JSON-RPC error code in a 200 answer (some providers do this)
      let limited = r.status === 429;
      if (!limited && r.ok && r.headers.get("content-type")?.includes("json")) {
        const text = await r.clone().text();
        limited = /"code"\s*:\s*429\b/.test(text) && !/"result"/.test(text);
      }
      if (!limited) return r;
      if (attempt >= RETRIES_429) {
        rpcStats.gaveUp++;
        return r;
      }
      const after = Number(r.headers.get("retry-after"));
      const wait = Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 30_000) : 1000 * 2 ** attempt;
      const b = buckets.get(host)!;
      b.holdUntil = Math.max(b.holdUntil, Date.now() + wait); // the whole process slows down, not one caller
      b.tokens = 0;
      if (Date.now() - b.last429 > 1_000) b.rps = Math.max(MIN_RPS, b.rps / 2); // one halving per burst of 429s
      b.last429 = Date.now();
      note429(host, wait);
    }
  };
  return f as typeof fetch;
}

/** The private RPC for a chain from the environment (.env), if one is set. */
export function privateRpc(chainId: number): string | null {
  const v = process.env[`GIFTAVO_RPC_${chainId}`];
  return v && /^https?:\/\//.test(v) ? v : null;
}

/** Methods sent to the public RPC first when a private RPC is set (see rpcTransport). */
export const PUBLIC_FIRST = new Set(["eth_getLogs", "eth_blockNumber"]);
/** Chains where every read goes to the public RPC first, the private one as fallback; transactions still go to the
 *  private RPC first. Testnet 46630 only: owner decision 2026-12-20 (the provider's quota is kept for the fallback). */
export const PUBLIC_FIRST_CHAINS = new Set([46630]);
const SENDS = new Set(["eth_sendRawTransaction", "eth_sendTransaction"]);
/** Whether a request on this chain goes to the public RPC first (only when a private RPC is set). */
export const publicFirst = (chainId: number, method: string) => (PUBLIC_FIRST_CHAINS.has(chainId) ? !SENDS.has(method) : PUBLIC_FIRST.has(method));

/** A viem transport: the private RPC first if set, the given (public) RPC as fallback; both budgeted. */
export function rpcTransport(publicUrl: string, chainId: number, o: { timeout?: number; batch?: boolean } = {}): Transport {
  const one = (url: string, isPrivate: boolean) =>
    http(url, {
      timeout: 0, // the time limit is per send, inside limitedFetch
      retryCount: 2, // other failures; 429 is retried inside limitedFetch with longer waits
      retryDelay: 500,
      fetchFn: limitedFetch(url, isPrivate, o.timeout ?? 30_000),
      ...(o.batch ? { batch: { batchSize: batchFor(rpsFor(url, isPrivate)), wait: 5 } } : {}),
    });
  // an explicit GIFTAVO_RPC (a rehearsal relay, a fork) always wins: the private RPC is never put ahead of it
  const priv = process.env.GIFTAVO_RPC ? null : privateRpc(chainId);
  if (!priv || priv === publicUrl) return one(publicUrl, false);
  const privateFirst = fallback([one(priv, true), one(publicUrl, false)]);
  // eth_getLogs and eth_blockNumber go to the public RPC first, the private one as their fallback (server measurement
  // 2026-12-20): the provider's free tier refuses any log query over 10 blocks (19 of 20 indexer passes), and a log
  // query is among the costliest calls on a paid plan; the head comes from the same RPC as the logs, because seen from
  // the server the public RPC runs about 3 blocks behind the private one and refuses a range past its own head (most
  // indexer passes failed that way). Every other request, the chain clock included: private first. On testnet 46630
  // every read goes public first (PUBLIC_FIRST_CHAINS, owner decision 2026-12-20); transactions stay private first.
  const publicFirstT = fallback([one(publicUrl, false), one(priv, true)]);
  return ((opts) => {
    const a = privateFirst(opts);
    const p = publicFirstT(opts);
    return { ...a, request: ((args: { method: string }) => (publicFirst(chainId, args.method) ? p.request(args as never) : a.request(args as never))) as typeof a.request };
  }) as Transport;
}

/** Removes any private RPC URL (and its key) from text that is about to be written out. */
export function redactRpc(text: string): string {
  let out = text;
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^GIFTAVO_RPC_\d+$/.test(k) || !v || v.length < 12) continue;
    out = out.split(v).join("[private RPC]");
    try {
      const u = new URL(v);
      const tail = u.pathname.split("/").filter(Boolean).pop();
      if (tail && tail.length >= 16) out = out.split(tail).join("[key]");
    } catch {
      /* not a URL */
    }
  }
  return out;
}
