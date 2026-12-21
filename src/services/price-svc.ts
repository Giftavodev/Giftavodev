/**
 * price-svc (Backend 5): reads feeds, multipliers, pause flags, the sequencer feed and pool quotes; labels every value
 * LIVE, HELD, PAUSED or STALE with the shared regime library; values gifts; runs the double-apply sentinel. It holds
 * no key: when the sentinel fires it pages and asks the indexer (which holds the guardian key) to tighten.
 * The issuer's public price API is a display cross-check only and never feeds a contract (not called here).
 */
import { getAddress, type Address, type Hex, parseAbiItem } from "viem";
import { registryAbi, routerAbi, erc8056Abi, aggregatorAbi, feesAbi } from "../../packages/abi/generated.ts";
import { computeRegime, referencePrice, gapBps, sentinelFires, STATUS, type Label, type RegimeResult } from "../lib/regime.ts";
import { chainNow } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { b } from "../db/db.ts";
import type { Ctx } from "../lib/ctx.ts";
import type { Closure } from "../../packages/config/calendar.ts";
import { IssuerPrices } from "../lib/issuer-price.ts";

const v3PoolAbi = [
  { type: "function", name: "slot0", stateMutability: "view", inputs: [], outputs: [{ name: "sqrtPriceX96", type: "uint160" }, { name: "tick", type: "int24" }, { name: "a", type: "uint16" }, { name: "b", type: "uint16" }, { name: "c", type: "uint16" }, { name: "d", type: "uint8" }, { name: "e", type: "bool" }] },
  { type: "function", name: "token0", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "address" }] },
  { type: "function", name: "fee", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint24" }] },
  { type: "function", name: "liquidity", stateMutability: "view", inputs: [], outputs: [{ name: "", type: "uint128" }] },
] as const;

/** seq: null when no feed is set (guard 2 skipped, N-018); "unreadable" when a set feed does not answer (the router would revert). */
type Shared = { now: number; seq: readonly [bigint, bigint, bigint, bigint, bigint] | "unreadable" | null };

export type TokenView = RegimeResult & {
  token: Address;
  ticker: string;
  status: string;
  feed: Address;
  feedAnswer: bigint | null;
  feedUpdatedAt: number | null;
  embedded: boolean;
  uiMultiplier: bigint;
  newUiMultiplier: bigint;
  effectiveAt: number;
  /** USD, 18 decimals, per 1e18 raw (guard 6) */
  refPrice: bigint | null;
  poolPrice: bigint | null;
  pool: Address | null;
  poolFeePips: number | null;
  gapBps: number | null;
  /** the issuer's public token price, 18 decimals (mainnet only; null: not read or not usable) */
  issuerPrice: bigint | null;
  issuerGapBps: number | null;
  /** fires on a gap above 2% outside HELD between the feed and the pool, or the feed and the issuer's price */
  sentinel: boolean;
  /** the issuer's pause flag as read from the registry's pause flag source; null: unreadable */
  pauseFlag: boolean | null;
  maxUsdgPerSwap: bigint;
  heartbeat: number;
  liveMaxAge: number;
  now: number;
};

export class PriceService {
  readonly log = logger("price-svc");
  #pools = new Map<Address, Address>(); // token -> first v3 pool
  #poolFixed = new Map<Address, { t0: Address; fee: number }>(); // pool -> token0 and fee (fixed at creation)
  #router: { grace: number; window: number; held: number } | null = null;

  /** the sentinel's issuer comparison: on mainnet only, where the chain's tokens are the issuer's own */
  readonly issuer: IssuerPrices | null;

  constructor(readonly ctx: Ctx, issuer?: IssuerPrices | null) {
    this.issuer = issuer !== undefined ? issuer : ctx.s.network === "mainnet" ? new IssuerPrices() : null;
  }

  get tokens(): Address[] {
    return this.ctx.d.tokens.map((t) => getAddress(t));
  }

  tickerOf(token: Address): string {
    const i = this.tokens.indexOf(getAddress(token));
    return i >= 0 ? this.ctx.d.tickers[i]! : "?";
  }

  async #routerNumbers() {
    if (this.#router) return this.#router;
    const r = { address: this.ctx.d.router, abi: routerAbi } as const;
    const [grace, window, held] = await Promise.all([
      this.ctx.chain.pub.readContract({ ...r, functionName: "sequencerGrace" }),
      this.ctx.chain.pub.readContract({ ...r, functionName: "multiplierWindow" }),
      this.ctx.chain.pub.readContract({ ...r, functionName: "maxHeldAge" }),
    ]);
    this.#router = { grace: Number(grace), window: Number(window), held: Number(held) };
    return this.#router;
  }

  /** The first allowlisted v3 pool per token, from the registry's PoolAdded events. */
  async poolOf(token: Address): Promise<Address | null> {
    if (this.#pools.size === 0) {
      // the tokens of one pass ask at the same moment: one scan serves them all instead of each making the same one
      this.#poolScan ??= this.#scanPools().finally(() => (this.#poolScan = null));
      await this.#poolScan;
    }
    return this.#pools.get(getAddress(token)) ?? null;
  }

  #poolScan: Promise<void> | null = null;
  async #scanPools(): Promise<void> {
    {
      const logs = await this.ctx.chain.pub.getLogs({
        address: this.ctx.d.registry,
        event: parseAbiItem("event PoolAdded(address indexed token, bytes32 indexed poolId, uint8 venue)"),
        fromBlock: BigInt(this.ctx.d.indexFromBlock),
      });
      for (const l of logs) {
        const t = getAddress(l.args.token!);
        if (l.args.venue === 1 && !this.#pools.has(t)) this.#pools.set(t, getAddress(`0x${l.args.poolId!.slice(26)}`));
      }
    }
  }

  poolIdOf(pool: Address): Hex {
    return `0x${pool.slice(2).toLowerCase().padStart(64, "0")}`;
  }

  /** USD (18 decimals) per 1e18 raw from the pool's current price. Stock 18 decimals, USDG 6. */
  async poolPrice(pool: Address, token: Address): Promise<{ price: bigint; fee: number; liquidity: bigint; sqrtP: bigint; stockIs0: boolean }> {
    const p = { address: pool, abi: v3PoolAbi } as const;
    // token0 and fee are fixed when a pool is created: read once per pool, not on every pass
    let fixed = this.#poolFixed.get(pool);
    if (!fixed) {
      const [t0, fee] = await Promise.all([this.ctx.chain.pub.readContract({ ...p, functionName: "token0" }), this.ctx.chain.pub.readContract({ ...p, functionName: "fee" })]);
      this.#poolFixed.set(pool, (fixed = { t0, fee }));
    }
    const { t0, fee } = fixed;
    const [slot0, liquidity] = await Promise.all([
      this.ctx.chain.pub.readContract({ ...p, functionName: "slot0" }),
      this.ctx.chain.pub.readContract({ ...p, functionName: "liquidity" }),
    ]);
    const sqrtP = slot0[0];
    const Q192 = 1n << 192n;
    const stockIs0 = getAddress(t0) === getAddress(token);
    // ratio = token1 raw per token0 raw = sqrtP^2 / 2^192; USD18 per 1e18 stock raw = usdg raw per stock raw * 1e30
    const price = stockIs0 ? (sqrtP * sqrtP * 10n ** 30n) / Q192 : (Q192 * 10n ** 30n) / (sqrtP * sqrtP);
    return { price, fee: Number(fee), liquidity, sqrtP, stockIs0 };
  }

  /** The reads common to every token in one pass: chain time and the L2 sequencer feed (one registry setting). */
  async #shared(nowOverride?: number): Promise<Shared> {
    const pub = this.ctx.chain.pub;
    const [now, seqAddr] = await Promise.all([
      nowOverride !== undefined ? nowOverride : chainNow(this.ctx.chain).then(Number),
      pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "sequencerFeed" }),
    ]);
    const seq =
      seqAddr === "0x0000000000000000000000000000000000000000"
        ? null
        : await pub.readContract({ address: seqAddr, abi: aggregatorAbi, functionName: "latestRoundData" }).catch(() => "unreadable" as const);
    return { now, seq };
  }

  async view(token: Address, nowOverride?: number, shared?: Shared): Promise<TokenView> {
    const pub = this.ctx.chain.pub;
    const reg = { address: this.ctx.d.registry, abi: registryAbi } as const;
    const tok = { address: token, abi: erc8056Abi } as const;
    const [sh, rn, [statusN, cfg, closuresRaw]] = await Promise.all([
      shared ?? this.#shared(nowOverride),
      this.#routerNumbers(),
      Promise.all([
        pub.readContract({ ...reg, functionName: "status", args: [token] }),
        pub.readContract({ ...reg, functionName: "config", args: [token] }),
        pub.readContract({ ...reg, functionName: "closures", args: [token] }),
      ]),
    ]);
    const now = sh.now;
    const seq = sh.seq;
    const status = STATUS[Number(statusN)] ?? "NONE";
    const read = async <T>(f: () => Promise<T>): Promise<T | null> => {
      try {
        return await f();
      } catch {
        return null;
      }
    };
    const [pauseFlag, effectiveAt, mult, newMult, round] = await Promise.all([
      read(() => pub.readContract({ address: cfg.pauseFlagSource, abi: erc8056Abi, functionName: "oraclePaused" })),
      pub.readContract({ ...tok, functionName: "effectiveAt" }),
      pub.readContract({ ...tok, functionName: "uiMultiplier" }),
      pub.readContract({ ...tok, functionName: "newUIMultiplier" }),
      read(() => pub.readContract({ address: cfg.feed, abi: aggregatorAbi, functionName: "latestRoundData" })),
    ]);
    const closures: Closure[] = closuresRaw.map((c) => ({ start: Number(c.start), end: Number(c.end), name: "" }));
    const r = computeRegime({
      now,
      status,
      sequencer: seq === "unreadable" ? "unreadable" : seq ? { answer: seq[1], startedAt: Number(seq[2]) } : null,
      sequencerGrace: rn.grace,
      pauseFlag,
      effectiveAt: Number(effectiveAt),
      multiplierWindow: rn.window,
      feed: round ? { answer: round[1], updatedAt: Number(round[3]) } : null,
      liveMaxAge: Number(cfg.liveMaxAge),
      maxHeldAge: rn.held,
      openHours: cfg.openHours,
      closures,
    });
    const refPrice = round && round[1] > 0n ? referencePrice(round[1], cfg.feedDecimals, cfg.multiplierEmbedded, mult) : null;
    const pool = await this.poolOf(token);
    let poolPrice: bigint | null = null;
    let poolFee: number | null = null;
    if (pool) {
      const pp = await read(() => this.poolPrice(pool, token));
      poolPrice = pp?.price ?? null;
      poolFee = pp?.fee ?? null;
    }
    const gap = refPrice !== null && poolPrice !== null ? gapBps(refPrice, poolPrice) : null;
    const issuerPrice = this.issuer && refPrice !== null ? await this.issuer.price(this.tickerOf(token), now).catch(() => null) : null;
    const issuerGap = refPrice !== null && issuerPrice !== null ? gapBps(refPrice, issuerPrice) : null;
    return {
      ...r,
      token,
      ticker: this.tickerOf(token),
      status,
      feed: cfg.feed,
      feedAnswer: round ? round[1] : null,
      feedUpdatedAt: round ? Number(round[3]) : null,
      embedded: cfg.multiplierEmbedded,
      uiMultiplier: mult,
      newUiMultiplier: newMult,
      effectiveAt: Number(effectiveAt),
      refPrice,
      poolPrice,
      pool,
      poolFeePips: poolFee,
      gapBps: gap,
      issuerPrice,
      issuerGapBps: issuerGap,
      sentinel:
        (refPrice !== null && poolPrice !== null && sentinelFires(r.label, refPrice, poolPrice)) ||
        (refPrice !== null && issuerPrice !== null && sentinelFires(r.label, refPrice, issuerPrice)),
      pauseFlag,
      maxUsdgPerSwap: cfg.maxUsdgPerSwap,
      heartbeat: Number(cfg.heartbeat),
      liveMaxAge: Number(cfg.liveMaxAge),
      now,
    };
  }

  /** USD (6 decimals, like USDG) of a raw amount at the reference price. */
  static usdOf(raw: bigint, refPrice: bigint): bigint {
    return (raw * refPrice) / 10n ** 30n;
  }

  /** Every token's view in one go, without storing anything: the common reads once, the tokens together (the status
   *  page; on the Robinhood chains the reads go as a few Multicall3 calls). A token that cannot be read gives null. */
  async views(): Promise<(TokenView | null)[]> {
    const shared = await this.#shared();
    const r = await Promise.allSettled(this.tokens.map((t) => this.view(t, undefined, shared)));
    return r.map((x) => (x.status === "fulfilled" ? x.value : null));
  }

  /** One pass: every token labelled, a price tick stored, the tokens table refreshed, the sentinel checked. */
  async tick(): Promise<TokenView[]> {
    const views: TokenView[] = [];
    // every token's reads at once (one round trip each step on a slow RPC); the writes stay in token order
    const shared = await this.#shared();
    const read = await Promise.allSettled(this.tokens.map((t) => this.view(t, undefined, shared)));
    for (const [i, t] of this.tokens.entries()) {
      try {
        const r = read[i]!;
        if (r.status === "rejected") throw r.reason;
        const v = r.value;
        views.push(v);
        await this.ctx.db`insert into price_ticks(token, ts, feed_px, pool_px, ui_mult, regime)
          values (${b(t)}, to_timestamp(${v.now}), ${v.refPrice?.toString() ?? null}, ${v.poolPrice?.toString() ?? null}, ${v.uiMultiplier.toString()}, ${v.label})`;
        await this.ctx.db`insert into tokens(token, ticker, feed, mult_embedded, heartbeat_s, status)
          values (${b(t)}, ${v.ticker}, ${b(v.feed)}, ${v.embedded}, ${v.heartbeat}, ${v.status})
          on conflict (token) do update set ticker = excluded.ticker, feed = excluded.feed, mult_embedded = excluded.mult_embedded,
            heartbeat_s = excluded.heartbeat_s, status = excluded.status`;
        await this.ctx.redis.set(`${this.ctx.kp}price:${t}`, JSON.stringify({ label: v.label, at: v.now }), "EX", 600);
        if (v.sentinel) await this.#sentinel(v);
      } catch (e) {
        this.log.error("price read failed", { token: t, err: e });
      }
    }
    await this.ctx.redis.set(`${this.ctx.kp}hb:price-svc`, String(Date.now()), "EX", 3600);
    return views;
  }

  async #sentinel(v: TokenView) {
    const text = `double-apply sentinel: ${v.ticker} feed reference and pool differ by ${(v.gapBps! / 100).toFixed(2)}% while ${v.label}`;
    await this.ctx.alerts.raise({ key: `sentinel:${v.token}`, severity: "page", text, data: { token: v.token, gapBps: v.gapBps, label: v.label } });
    if (v.status === "ACTIVE") await requestTighten(this.ctx, v.token, "sentinel");
  }

  /** quote.gift (Backend 7): stock, flat fee, spread, pool fee, price impact, regime, for USDG legs. */
  async quoteGift(sender: Address, legs: { token: Address; usdg: bigint }[]) {
    const total = legs.reduce((a, l) => a + l.usdg, 0n);
    const fees = { address: this.ctx.d.fees, abi: feesAbi } as const;
    const [flat, spread] = await Promise.all([
      this.ctx.chain.pub.readContract({ ...fees, functionName: "flatFee", args: [sender, total] }),
      this.ctx.chain.pub.readContract({ ...fees, functionName: "spreadFee", args: [sender, total] }),
    ]);
    const out = [];
    for (const l of legs) {
      const v = await this.view(l.token);
      let rawOut: bigint | null = null;
      let impactBps: number | null = null;
      if (v.pool && v.poolPrice) {
        const pp = await this.poolPrice(v.pool, l.token);
        const afterFee = (l.usdg * BigInt(1_000_000 - pp.fee)) / 1_000_000n;
        // within the active range: sqrtP moves by amountIn / L (Uniswap v3 SwapMath for one range)
        const Q96 = 1n << 96n;
        let sqrtNext: bigint;
        if (pp.stockIs0) sqrtNext = pp.sqrtP + (afterFee * Q96) / (pp.liquidity || 1n); // USDG is token1 in
        else sqrtNext = (pp.liquidity * Q96 * pp.sqrtP) / (pp.liquidity * Q96 + afterFee * pp.sqrtP); // USDG is token0 in
        const Q192 = 1n << 192n;
        const priceAfter = pp.stockIs0 ? (sqrtNext * sqrtNext * 10n ** 30n) / Q192 : (Q192 * 10n ** 30n) / (sqrtNext * sqrtNext);
        const avg = (pp.price + priceAfter) / 2n;
        rawOut = avg > 0n ? (afterFee * 10n ** 30n) / avg : null;
        impactBps = gapBps(priceAfter, pp.price);
      }
      out.push({
        token: l.token,
        ticker: v.ticker,
        usdg: l.usdg,
        regime: v.label,
        buy: v.buy,
        poolFeePips: v.poolFeePips,
        estimatedRaw: rawOut,
        priceImpactBps: impactBps,
        refPrice: v.refPrice,
      });
    }
    return { legs: out, flatFeeUsdg: flat, spreadUsdg: spread, totalUsdg: total + flat + spread };
  }
}

/** Queues a tighten request for the indexer (guardian key, tighten only). Deduplicated per token. */
export async function requestTighten(ctx: Ctx, token: Address, why: string) {
  const k = `${ctx.kp}tighten:requested:${getAddress(token)}`;
  if (await ctx.redis.set(k, why, "EX", 3600, "NX")) await ctx.redis.rpush(`${ctx.kp}tighten:queue`, JSON.stringify({ token: getAddress(token), why }));
}

export type { Label };
