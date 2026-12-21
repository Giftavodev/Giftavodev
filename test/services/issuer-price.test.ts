/** The issuer's public price as the sentinel's second comparison (Backend 10, "Multiplier double-apply"). */
import { describe, expect, test } from "bun:test";
import { IssuerPrices, MAX_QUOTE_AGE_S, parseIssuerQuote, toWei18 } from "../../src/lib/issuer-price.ts";
import { sentinelFires } from "../../src/lib/regime.ts";

const now = Date.parse("2026-12-21T15:00:00Z") / 1000;
const quote = (o: Record<string, string> = {}) =>
  JSON.stringify({ quotes: [{ bid: "180.00", ask: "180.20", tokenBid: "180.72", tokenAsk: "180.92", generatedAt: "2026-12-21T14:59:30Z", ...o }] });

describe("issuer price", () => {
  test("the multiplier-adjusted token mid, 18 decimals", () => {
    expect(toWei18("180.82")).toBe(180_820_000_000_000_000_000n);
    expect(parseIssuerQuote(quote(), now)).toBe(180_820_000_000_000_000_000n);
  });
  test("an unusable quote is no quote: bad JSON, missing token fields, old, from the future, crossed, not a number", () => {
    expect(parseIssuerQuote("not json", now)).toBeNull();
    expect(parseIssuerQuote(JSON.stringify({ quotes: [] }), now)).toBeNull();
    expect(parseIssuerQuote(quote({ tokenBid: "" }), now)).toBeNull();
    const old = new Date((now - MAX_QUOTE_AGE_S - 1) * 1000).toISOString();
    expect(parseIssuerQuote(quote({ generatedAt: old }), now)).toBeNull();
    expect(parseIssuerQuote(quote({ generatedAt: "2026-12-21T15:05:00Z" }), now)).toBeNull();
    expect(parseIssuerQuote(quote({ tokenBid: "181", tokenAsk: "180" }), now)).toBeNull();
    expect(parseIssuerQuote(quote({ tokenAsk: "1e3" }), now)).toBeNull();
  });
  test("one read a minute per symbol; a failed read is no quote", async () => {
    const urls: string[] = [];
    const ip = new IssuerPrices(async (u) => (urls.push(u), quote()), (s) => `https://issuer.test/${s}`);
    expect(await ip.price("NVDA", now)).toBe(180_820_000_000_000_000_000n);
    await ip.price("NVDA", now + 30);
    expect(urls).toEqual(["https://issuer.test/NVDA"]);
    await ip.price("NVDA", now + 61);
    expect(urls.length).toBe(2);
    const down = new IssuerPrices(async () => { throw new Error("down"); });
    expect(await down.price("NVDA", now)).toBeNull();
  });
  test("the sentinel rule on the issuer price: above 2% outside HELD fires, inside HELD never", () => {
    const feed = 180_820_000_000_000_000_000n;
    const doubled = (feed * 1004n) / 1000n; // a multiplier applied twice: 0.4%, inside the band
    expect(sentinelFires("LIVE", feed, doubled)).toBe(false);
    const far = (feed * 1025n) / 1000n;
    expect(sentinelFires("LIVE", feed, far)).toBe(true);
    expect(sentinelFires("HELD", feed, far)).toBe(false);
  });
});
