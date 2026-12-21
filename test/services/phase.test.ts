/** The phase switch (N-026, Overview 15): the API refuses what a phase has not opened, before touching chain or policy. */
import { describe, expect, test } from "bun:test";
import { phaseSetting } from "../../packages/config/phases.ts";
import { appRouter, type Services } from "../../src/api/router.ts";
import { webConfig } from "../../src/api/server.ts";
import { historyMessage } from "../../src/services/history.ts";

describe("GIFTAVO_PHASE setting", () => {
  test("unset: all on the test chains, phase 1 on mainnet", () => {
    const t = phaseSetting("testnet", undefined);
    expect(t.name).toBe("all");
    expect(t.formats).toEqual({ single: true, bundle: true, monthly: true, chipin: true });
    expect([t.spend, t.split, t.guard, t.giftMaxCents]).toEqual([true, true, true, 100_000]);
    const m = phaseSetting("mainnet", "");
    expect(m.name).toBe("1");
    expect(m.formats).toEqual({ single: true, bundle: false, monthly: false, chipin: false });
    expect([m.spend, m.split, m.guard, m.giftMaxCents, m.giftMinCents]).toEqual([false, false, false, 10_000, 1_000]);
  });
  test("phase 2 opens Spend, Split, the guard and $250; phase 3 the formats and $1,000 (Overview 15)", () => {
    const p2 = phaseSetting("mainnet", "2");
    expect([p2.spend, p2.split, p2.guard, p2.giftMaxCents, p2.formats.bundle]).toEqual([true, true, true, 25_000, false]);
    const p3 = phaseSetting("mainnet", "3");
    expect([p3.formats.bundle, p3.formats.monthly, p3.formats.chipin, p3.giftMaxCents]).toEqual([true, true, true, 100_000]);
  });
  test("anything else is refused", () => {
    expect(() => phaseSetting("testnet", "6")).toThrow("GIFTAVO_PHASE must be");
  });
});

// Services with phase 1 open; chain and policy throw if touched, so a refusal must come first.
const touched: string[] = [];
const trap = (name: string) => new Proxy({}, { get: (_t, k) => { if (k === "then") return undefined; touched.push(`${name}.${String(k)}`); throw new Error(`${name} touched`); } });
function svcWith(phaseName: string, cardSpend = true): Services {
  return { ctx: { s: { phase: phaseSetting("mainnet", phaseName), cardSpend }, chain: trap("chain"), d: trap("d") }, policy: trap("policy"), card: trap("card"), price: trap("price") } as unknown as Services;
}
const T = "0x00000000000000000000000000000000000000a1";
const T2 = "0x00000000000000000000000000000000000000a2";
const K = "0x00000000000000000000000000000000000000b1";
const leg = (token: string, usdg: string) => ({ token, usdg, minRawOut: "0", poolId: `0x${"11".repeat(32)}` });
const call = async (svc: Services, f: (c: ReturnType<typeof appRouter.createCaller>) => Promise<unknown>) => {
  touched.length = 0;
  const e = await f(appRouter.createCaller({ svc, country: "DE", device: null } as never)).then(() => null, (x) => x as Error & { code?: string });
  return e;
};

describe("phase 1 refusals come before any chain or policy call", () => {
  const base = { sender: K, claimKey: K, notBefore: "0", expiry: "1" };
  test("a bundle", async () => {
    const e = await call(svcWith("1"), (c) => c.gift.prepare({ ...base, usdgLegs: [leg(T, "20000000"), leg(T2, "20000000")] } as never));
    expect(e?.code).toBe("FORBIDDEN");
    expect(e?.message).toBe("A bundle gift is not open yet");
    expect(touched).toEqual([]);
  });
  test("above the $100 cap", async () => {
    const e = await call(svcWith("1"), (c) => c.gift.prepare({ ...base, usdgLegs: [leg(T, "100010000")] } as never));
    expect(e?.code).toBe("BAD_REQUEST");
    expect(e?.message).toBe("The gift limit is $100 for now");
    expect(touched).toEqual([]);
  });
  test("a guard", async () => {
    const e = await call(svcWith("1"), (c) => c.gift.prepare({ ...base, guard: K, usdgLegs: [leg(T, "20000000")] } as never));
    expect(e?.message).toBe("The email-code guard is not open yet");
    expect(touched).toEqual([]);
  });
  test("Chip-in, Monthly, Spend", async () => {
    const svc = svcWith("1");
    expect((await call(svc, (c) => c.pot.create({ organiser: K, targets: [{ token: T, weightBps: "10000", poolId: `0x${"11".repeat(32)}` }] } as never)))?.message).toBe("Chip-in is not open yet");
    expect((await call(svc, (c) => c.pot.contributePrepare({ contributor: K, potId: "1", usdg: "5000000" } as never)))?.message).toBe("Chip-in is not open yet");
    expect((await call(svc, (c) => c.plan.create({ sender: K, rotation: [T], usdgPerPeriod: "20000000" } as never)))?.message).toBe("Monthly is not open yet");
    expect((await call(svc, (c) => c.card.order({ recipient: K, productId: "p", cardUsdg: "all", email: "a@b.co", name: "A B" } as never)))?.message).toBe("Spend as card is not open yet");
    expect(touched).toEqual([]);
  });
  test("phase 3: a monthly amount above $1,000 is refused", async () => {
    const e = await call(svcWith("3"), (c) => c.plan.create({ sender: K, rotation: [T], usdgPerPeriod: "1000010000" } as never));
    expect(e?.message).toBe("The gift limit is $1000 for now");
    expect(touched).toEqual([]);
  });
});

describe("/config for the web app", () => {
  const s = {
    network: "testnet", chainId: 46630, publicOrigin: "http://localhost:5186", passkeyRpId: "localhost", cardSpend: false, rpc: "https://private.example/key",
    phase: phaseSetting("testnet", undefined),
    deployment: { escrow: T, usdg: T, permit2: T, registry: T, group: T, recurring: T, redeemer: T, fees: T, router: T, tokens: [T], tickers: ["SPY"], indexFromBlock: 1 },
    aa: { entryPoint: T, accountFactory: T, paymaster: T, bundlerUrl: "http://127.0.0.1:9791" },
  } as never;
  test("Spend and Split follow CARD_SPEND too; the public RPC, never the private one; the bundler only as a same-site path", () => {
    const c = webConfig(s);
    expect([c.spend, c.phase.spend, c.phase.split, c.phase.formats.bundle]).toEqual([false, false, false, true]);
    expect(c.rpc).toBe("https://rpc.testnet.chain.robinhood.com");
    expect(JSON.stringify(c)).not.toContain("private.example");
    expect(c.aa?.bundler).toBe("/bundler");
    expect(JSON.stringify(c)).not.toContain("9791");
  });
});

test("the history message names the address (checksummed) and the time", () => {
  expect(historyMessage("0x00000000000000000000000000000000000000a1", 5n)).toBe("Giftavo: show my gifts\naddress: 0x00000000000000000000000000000000000000A1\ntime: 5");
});

describe("history requests prove the address", () => {
  const { generatePrivateKey, privateKeyToAccount } = require("viem/accounts") as typeof import("viem/accounts");
  const { verifyMessage } = require("viem") as typeof import("viem");
  const { verifyHistoryRequest, HistoryRefused } = require("../../src/services/history.ts") as typeof import("../../src/services/history.ts");
  const me = privateKeyToAccount(generatePrivateKey());
  const other = privateKeyToAccount(generatePrivateKey());
  const NOW = 1_800_000_000n;
  const ctx = { chain: { pub: { getBlock: async () => ({ timestamp: NOW }), verifyMessage: (a: Parameters<typeof verifyMessage>[0]) => verifyMessage(a) } } } as never;
  test("a fresh signature by the address is accepted", async () => {
    const sig = await me.signMessage({ message: historyMessage(me.address, NOW - 30n) });
    await verifyHistoryRequest(ctx, me.address, NOW - 30n, sig);
  });
  test("older than an hour, another address's signature, or a signature for another address: refused", async () => {
    const old = await me.signMessage({ message: historyMessage(me.address, NOW - 3601n) });
    const theirs = await other.signMessage({ message: historyMessage(me.address, NOW) });
    const forOther = await me.signMessage({ message: historyMessage(other.address, NOW) });
    for (const [a, ts, sig] of [[me.address, NOW - 3601n, old], [me.address, NOW, theirs], [other.address, NOW, forOther]] as const) {
      const e = await verifyHistoryRequest(ctx, a, ts, sig).then(() => null, (x) => x);
      expect(e).toBeInstanceOf(HistoryRefused);
    }
  });
});

describe("velocity day setting (N-035)", () => {
  test("mainnet is the spec's 24 hours and refuses anything else; test chains default to 600 s", async () => {
    const { velocityDaySetting, VELOCITY } = await import("../../packages/config/limits.ts");
    expect(velocityDaySetting("mainnet", undefined)).toBe(86_400);
    expect(velocityDaySetting("mainnet", "86400")).toBe(86_400);
    expect(() => velocityDaySetting("mainnet", "600")).toThrow("86400 on mainnet");
    expect(velocityDaySetting("testnet", undefined)).toBe(VELOCITY.testDayS);
    expect(velocityDaySetting("local", "")).toBe(600);
    expect(velocityDaySetting("testnet", "3600")).toBe(3600);
    for (const bad of ["59", "86401", "1.5", "day"]) expect(() => velocityDaySetting("testnet", bad)).toThrow("GIFTAVO_VELOCITY_DAY_S");
    expect(VELOCITY.dayS).toBe(86_400);
    expect(VELOCITY.giftsPerWalletPerDay).toBe(10);
  });
});
