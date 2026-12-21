/**
 * The issuer's public price, the sentinel's second comparison (Backend 10, "Multiplier double-apply": the "sentinel
 * compares feed price with the pool and the issuer's public price; a gap above 2% outside HELD pages and tightens").
 *
 * The issuer's /prices answer carries the raw underlying bid and ask and the multiplier-adjusted token bid and ask
 * (S-009); the feed carries the token price (multiplier embedded), so the token mid is compared. Read only on mainnet,
 * where the chain's tokens are the issuer's own; a quote that cannot be read, cannot be parsed or is older than
 * MAX_QUOTE_AGE_S counts as no quote and never fires the sentinel. Holds no key.
 */
import { ISSUER_PRICE_URL } from "../../packages/config/chains.ts";

export const ISSUER_CACHE_S = 60;
export const MAX_QUOTE_AGE_S = 600;
export const ISSUER_TIMEOUT_MS = 3_000;

type Quote = { bid?: string; ask?: string; tokenBid?: string; tokenAsk?: string; generatedAt?: string };

/** USD per token, 18 decimals (the scale of PriceService refPrice), from the token mid; null if unusable. */
export function parseIssuerQuote(body: string, now: number): bigint | null {
  let q: Quote | undefined;
  try {
    q = (JSON.parse(body) as { quotes?: Quote[] }).quotes?.[0];
  } catch {
    return null;
  }
  if (!q?.tokenBid || !q.tokenAsk || !q.generatedAt) return null;
  const at = Date.parse(q.generatedAt) / 1000;
  if (!Number.isFinite(at) || now - at > MAX_QUOTE_AGE_S || at - now > 60) return null;
  const bid = toWei18(q.tokenBid);
  const ask = toWei18(q.tokenAsk);
  if (bid === null || ask === null || bid <= 0n || ask < bid) return null;
  return (bid + ask) / 2n;
}

/** "123.456" -> 123.456e18, exact for up to 18 decimals; null for anything else. */
export function toWei18(v: string): bigint | null {
  const m = /^(\d{1,12})(?:\.(\d{1,18}))?$/.exec(v.trim());
  if (!m) return null;
  return BigInt(m[1]!) * 10n ** 18n + BigInt((m[2] ?? "").padEnd(18, "0") || "0");
}

export class IssuerPrices {
  #cache = new Map<string, { at: number; price: bigint | null }>();
  constructor(
    readonly fetchText: (url: string) => Promise<string | null> = defaultFetch,
    readonly url: (symbol: string) => string = ISSUER_PRICE_URL,
  ) {}

  async price(symbol: string, now: number): Promise<bigint | null> {
    const hit = this.#cache.get(symbol);
    if (hit && now - hit.at < ISSUER_CACHE_S) return hit.price;
    const body = await this.fetchText(this.url(symbol)).catch(() => null);
    const price = body ? parseIssuerQuote(body, now) : null;
    this.#cache.set(symbol, { at: now, price });
    return price;
  }
}

async function defaultFetch(url: string): Promise<string | null> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ISSUER_TIMEOUT_MS), headers: { accept: "application/json" } });
  return r.ok ? r.text() : null;
}
