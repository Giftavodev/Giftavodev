/** Launch Keep-only (N-019): Spend is switched off by configuration and hidden in every answer; nothing else changes. */
import { describe, expect, test } from "bun:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { cardSpendSetting } from "../../src/lib/config.ts";
import { CardOrderService, CardRefused } from "../../src/services/card-order-svc.ts";
import { ClaimRelayer, RelayError } from "../../src/services/claim-relayer.ts";
import type { Ctx } from "../../src/lib/ctx.ts";
import type { ClaimArgs } from "../../src/lib/eip712.ts";

describe("CARD_SPEND setting", () => {
  test("unset: off on mainnet, on for the test chains", () => {
    expect(cardSpendSetting("mainnet", undefined)).toBe(false);
    expect(cardSpendSetting("testnet", undefined)).toBe(true);
    expect(cardSpendSetting("local", "")).toBe(true);
  });
  test("on and off are honoured on every chain; anything else is refused", () => {
    expect(cardSpendSetting("mainnet", "on")).toBe(true);
    expect(cardSpendSetting("testnet", "off")).toBe(false);
    expect(() => cardSpendSetting("mainnet", "yes")).toThrow("CARD_SPEND must be on or off");
  });
});

// A context with Spend off. The supplier and the chain throw if touched: while off, nothing may reach them.
const touched: string[] = [];
const trap = (name: string) => new Proxy({}, { get: (_t, k) => { touched.push(`${name}.${String(k)}`); throw new Error(`${name} touched while Spend is off`); } });
const offCtx = { s: { cardSpend: false }, supplier: trap("supplier"), chain: trap("chain") } as unknown as Ctx;

describe("Spend off: hidden and refused", () => {
  const card = new CardOrderService(offCtx, privateKeyToAccount(generatePrivateKey()), null);
  test("the catalog is empty and the supplier is never asked", async () => {
    expect(await card.catalog("DE")).toEqual([]);
    expect(touched).toEqual([]);
  });
  test("quote and order are refused in plain words, before any supplier or chain call", async () => {
    for (const call of [
      () => card.quote("DE", "p1", 10_000_000n),
      () => card.order({ recipient: "0x0000000000000000000000000000000000000001", country: "DE", productId: "p1", cardUsdg: 10_000_000n, email: "a@b.co", name: "Al B", device: null }),
    ]) {
      const e = await call().then(() => null, (x) => x);
      expect(e).toBeInstanceOf(CardRefused);
      expect((e as CardRefused).code).toBe("off");
      expect((e as Error).message).toBe("This option is not available. The gift can be kept as stock.");
    }
    expect(touched).toEqual([]);
  });
  test("the relayer refuses a claim with a card amount; the message names no card", async () => {
    const relayer = new ClaimRelayer(offCtx, {} as never, privateKeyToAccount(generatePrivateKey()));
    const args = { giftId: 1n, recipient: "0x0000000000000000000000000000000000000001", cardUsdg: 5_000_000n, orderHash: `0x${"00".repeat(32)}`, sellOrder: [], sellPools: [], sellLimit: 0n, fallbackKeep: true, deadline: 0n } as ClaimArgs;
    const e = await relayer.submit(args, "0x").then(() => null, (x) => x);
    expect(e).toBeInstanceOf(RelayError);
    expect((e as Error).message).toBe("this option is not available: the gift can be kept as stock");
    expect((e as Error).message).not.toMatch(/card/i);
    expect(touched).toEqual([]);
  });
});
