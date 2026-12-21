/** Service unit tests that need no chain, database or Redis (they run in CI with plain `bun test`). */
import { describe, expect, test } from "bun:test";
import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { keccak256, toHex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { closures, OPEN_HOURS, vectors, VECTOR_AGES } from "../../packages/config/calendar.ts";
import { computeRegime, gapBps, referencePrice, sentinelFires, type RegimeInput } from "../../src/lib/regime.ts";
import { redact } from "../../src/lib/log.ts";
import { Vault, sealKek, unsealKek } from "../../src/lib/vault.ts";
import { encryptNote, decryptNote, looksLikeCiphertext } from "../../src/lib/notes.ts";
import { checkWebhook, signWebhook, WebhookRejected } from "../../src/card/supplier.ts";
import { decryptKeystore } from "../../src/lib/keys.ts";
import { network } from "../../src/lib/config.ts";
import { emailCommitment, orderHashOf } from "../../src/services/card-order-svc.ts";
import { BLOCKED_COUNTRIES } from "../../packages/config/geofence.ts";

const base = (over: Partial<RegimeInput> = {}): RegimeInput => ({
  now: 0,
  status: "ACTIVE",
  sequencer: { answer: 0n, startedAt: 1 },
  sequencerGrace: 3_600,
  pauseFlag: false,
  effectiveAt: 0,
  multiplierWindow: 1_800,
  feed: { answer: 100_00000000n, updatedAt: 0 },
  liveMaxAge: VECTOR_AGES.liveMaxAge,
  maxHeldAge: VECTOR_AGES.maxHeldAge,
  openHours: OPEN_HOURS,
  closures: closures(),
  ...over,
});

describe("B1 regime library", () => {
  test("shared vectors: the full regime function gives the same label as the contract's vectors", () => {
    const v = vectors();
    expect(v.length).toBeGreaterThanOrEqual(16);
    for (const x of v) {
      const r = computeRegime(base({ now: x.ts, feed: { answer: 1n, updatedAt: x.updatedAt }, sequencer: { answer: 0n, startedAt: x.ts - 10 * 3_600 } }));
      expect(`${x.label}: ${r.label}`).toBe(`${x.label}: ${x.regime}`);
      expect(r.open).toBe(x.open);
    }
  });

  test("guard 2 with no feed set is skipped, as SwapRouter (N-018): the other guards still decide", () => {
    const v = vectors();
    for (const x of v) {
      const withFeed = computeRegime(base({ now: x.ts, feed: { answer: 1n, updatedAt: x.updatedAt }, sequencer: { answer: 0n, startedAt: x.ts - 10 * 3_600 } }));
      const noFeed = computeRegime(base({ now: x.ts, feed: { answer: 1n, updatedAt: x.updatedAt }, sequencer: null }));
      expect(`${x.label}: ${noFeed.label}`).toBe(`${x.label}: ${withFeed.label}`); // the contract's vectors, no feed
    }
    const t = v.find((x) => x.regime === "LIVE")!;
    const noFeed = { now: t.ts, feed: { answer: 1n, updatedAt: t.updatedAt }, sequencer: null };
    expect(computeRegime(base(noFeed))).toMatchObject({ label: "LIVE", buy: true, sell: true });
    expect(computeRegime(base({ ...noFeed, pauseFlag: true })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...noFeed, effectiveAt: t.ts })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...noFeed, feed: null })).label).toBe("STALE");
    expect(computeRegime(base({ ...noFeed, feed: { answer: 1n, updatedAt: t.ts - VECTOR_AGES.maxHeldAge - 1 } })).label).toBe("STALE");
  });

  test("guard 2 with a feed set: down blocks; back up waits the grace period; a feed that reverts blocks", () => {
    const t = vectors().find((x) => x.regime === "LIVE")!;
    const live = { now: t.ts, feed: { answer: 1n, updatedAt: t.updatedAt } };
    expect(computeRegime(base({ ...live, sequencer: { answer: 1n, startedAt: t.ts - 36_000 } }))).toMatchObject({ label: "PAUSED", reason: "sequencer down", buy: false, sell: false });
    expect(computeRegime(base({ ...live, sequencer: { answer: 0n, startedAt: t.ts - 3_599 } })).reason).toBe("sequencer back up, inside its grace period");
    expect(computeRegime(base({ ...live, sequencer: { answer: 0n, startedAt: t.ts - 3_600 } })).label).toBe("LIVE");
    expect(computeRegime(base({ ...live, sequencer: { answer: 0n, startedAt: 0 } })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...live, sequencer: "unreadable" }))).toMatchObject({ label: "PAUSED", reason: "sequencer feed unreadable" });
  });

  test("guards 2 to 4 give PAUSED; a bad answer gives STALE; buy needs ACTIVE, sell any canonical status", () => {
    const t = vectors().find((x) => x.regime === "LIVE")!;
    const live = { now: t.ts, feed: { answer: 1n, updatedAt: t.updatedAt }, sequencer: { answer: 0n, startedAt: t.ts - 36_000 } };
    expect(computeRegime(base(live)).label).toBe("LIVE");
    expect(computeRegime(base({ ...live, sequencer: "unreadable" })).label).toBe("PAUSED"); // a set feed that reverts
    expect(computeRegime(base({ ...live, sequencer: { answer: 1n, startedAt: 1 } })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...live, sequencer: { answer: 0n, startedAt: t.ts - 100 } })).reason).toMatch(/grace/);
    expect(computeRegime(base({ ...live, pauseFlag: true })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...live, pauseFlag: null })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...live, effectiveAt: t.ts + 1_800 })).label).toBe("PAUSED"); // both sides
    expect(computeRegime(base({ ...live, effectiveAt: t.ts - 1_800 })).label).toBe("PAUSED");
    expect(computeRegime(base({ ...live, effectiveAt: t.ts + 1_801 })).label).toBe("LIVE");
    expect(computeRegime(base({ ...live, feed: null })).label).toBe("STALE");
    expect(computeRegime(base({ ...live, feed: { answer: 0n, updatedAt: t.updatedAt } })).label).toBe("STALE");
    const paused = computeRegime(base({ ...live, status: "BUY_PAUSED" }));
    expect([paused.buy, paused.sell]).toEqual([false, true]);
    const none = computeRegime(base({ ...live, status: "NONE" }));
    expect([none.buy, none.sell]).toEqual([false, false]);
    const p = computeRegime(base({ ...live, pauseFlag: true }));
    expect([p.buy, p.sell]).toEqual([false, false]);
  });

  test("reference price applies the multiplier once; the sentinel fires above 2% outside HELD", () => {
    expect(referencePrice(200_00000000n, 8, false, 2n * 10n ** 18n)).toBe(400n * 10n ** 18n);
    expect(referencePrice(200_00000000n, 8, true, 2n * 10n ** 18n)).toBe(200n * 10n ** 18n);
    const pool = 100n * 10n ** 18n;
    expect(gapBps(102n * 10n ** 18n, pool)).toBe(200);
    expect(sentinelFires("LIVE", 102n * 10n ** 18n, pool)).toBe(false); // exactly 2% is not above
    expect(sentinelFires("LIVE", 10201n * 10n ** 16n, pool)).toBe(true);
    expect(sentinelFires("PAUSED", 200n * 10n ** 18n, pool)).toBe(true);
    expect(sentinelFires("STALE", 200n * 10n ** 18n, pool)).toBe(true);
    expect(sentinelFires("HELD", 200n * 10n ** 18n, pool)).toBe(false);
  });
});

describe("secrets stay out of logs and out of plain storage", () => {
  test("redact removes link fragments, 32-byte hex, emails and card numbers", () => {
    const secret = generatePrivateKey();
    const line = `opened https://giftavo.app/g/7#${secret.slice(2)} by ana@example.org card 4111 1111 1111 1111 key ${secret}`;
    const out = redact(line);
    expect(out).not.toContain(secret.slice(2));
    expect(out).not.toContain("ana@example.org");
    expect(out).not.toMatch(/4111[ -]?1111[ -]?1111[ -]?1111/);
    expect(out).toContain("/g/7");
  });

  test("vault: envelope encryption bound to its row; a wrong row or a changed byte fails", () => {
    const v = new Vault(randomBytes(32));
    const blob = v.seal("friend@example.org", "scheduled_sends.recipient_email_ct:1");
    expect(blob.toString("latin1")).not.toContain("friend");
    expect(v.openText(blob, "scheduled_sends.recipient_email_ct:1")).toBe("friend@example.org");
    expect(() => v.open(blob, "scheduled_sends.recipient_email_ct:2")).toThrow();
    const bad = Buffer.from(blob);
    bad[bad.length - 1]! ^= 1;
    expect(() => v.open(bad, "scheduled_sends.recipient_email_ct:1")).toThrow();
    expect(() => new Vault(randomBytes(32)).open(blob, "scheduled_sends.recipient_email_ct:1")).toThrow();
  });

  test("the vault key at rest is sealed with the passphrase", () => {
    const kek = randomBytes(32);
    const sealed = sealKek(kek, "a long passphrase for tests");
    expect(sealed.includes(kek)).toBe(false);
    expect(unsealKek(sealed, "a long passphrase for tests").equals(kek)).toBe(true);
    expect(() => unsealKek(sealed, "wrong")).toThrow();
  }, 30_000);

  test("notes: ciphertext keyed from the link secret; plain text is not accepted as ciphertext", () => {
    const link = generatePrivateKey();
    const ct = encryptNote(link, "Happy birthday");
    expect(looksLikeCiphertext(ct)).toBe(true);
    expect(looksLikeCiphertext(toHex("Happy birthday"))).toBe(false);
    expect(decryptNote(link, ct)).toBe("Happy birthday");
    expect(() => decryptNote(generatePrivateKey(), ct)).toThrow();
  });
});

describe("D1 supplier webhooks", () => {
  const secret = randomBytes(32).toString("hex");
  const body = JSON.stringify({ id: "evt_9", kind: "card.issued", orderRef: "o1", supplierRef: "s1", ts: 1 });
  const now = 1_800_000_000;
  test("a signed webhook in the time window passes", () => {
    expect(checkWebhook(secret, body, signWebhook(secret, now, body), now).id).toBe("evt_9");
  });
  test("forged, tampered, stale, missing or malformed webhooks are refused", () => {
    expect(() => checkWebhook(secret, body, signWebhook("f".repeat(64), now, body), now)).toThrow(WebhookRejected);
    expect(() => checkWebhook(secret, body.replace("issued", "failed"), signWebhook(secret, now, body), now)).toThrow(WebhookRejected);
    expect(() => checkWebhook(secret, body, signWebhook(secret, now - 301, body), now)).toThrow(WebhookRejected);
    expect(() => checkWebhook(secret, body, null, now)).toThrow(WebhookRejected);
    expect(() => checkWebhook(secret, body, "garbage", now)).toThrow(WebhookRejected);
  });
});

describe("keys and settings", () => {
  test("a standard v3 keystore decrypts to its key; a wrong password is refused", () => {
    const key = generatePrivateKey();
    const salt = randomBytes(32);
    const iv = randomBytes(16);
    const dk = scryptSync("pw for tests", salt, 32, { N: 1024, r: 8, p: 1 });
    const c = createCipheriv("aes-128-ctr", dk.subarray(0, 16), iv);
    const ct = Buffer.concat([c.update(Buffer.from(key.slice(2), "hex")), c.final()]);
    const mac = keccak256(Buffer.concat([dk.subarray(16, 32), ct])).slice(2);
    const json = JSON.stringify({ version: 3, crypto: { cipher: "aes-128-ctr", cipherparams: { iv: iv.toString("hex") }, ciphertext: ct.toString("hex"), kdf: "scrypt", kdfparams: { n: 1024, r: 8, p: 1, dklen: 32, salt: salt.toString("hex") }, mac } });
    expect(privateKeyToAccount(decryptKeystore(json, "pw for tests")).address).toBe(privateKeyToAccount(key).address);
    expect(() => decryptKeystore(json, "wrong")).toThrow(/wrong password/);
  });

  test("mainnet services refuse to start without CONFIRM_MAINNET=4663", () => {
    const [n, c] = [process.env.GIFTAVO_NETWORK, process.env.CONFIRM_MAINNET];
    process.env.GIFTAVO_NETWORK = "mainnet";
    delete process.env.CONFIRM_MAINNET;
    expect(() => network()).toThrow(/CONFIRM_MAINNET/);
    process.env.GIFTAVO_NETWORK = "nowhere";
    expect(() => network()).toThrow();
    process.env.GIFTAVO_NETWORK = n;
    if (c !== undefined) process.env.CONFIRM_MAINNET = c;
  });

  test("geofence: the issuer's prohibited and restricted lists and US territories are blocked", () => {
    for (const c of ["US", "CA", "GB", "CH", "RU", "IR", "KP", "CU", "SY", "PR", "GU", "AE"]) expect(BLOCKED_COUNTRIES.has(c)).toBe(true);
    for (const c of ["DE", "FR", "SG", "JP"]) expect(BLOCKED_COUNTRIES.has(c)).toBe(false);
  });

  test("an order hash commits to the order without showing the email", () => {
    const salt = toHex(randomBytes(32));
    const h1 = orderHashOf("p", emailCommitment("Ana@Example.org", salt), salt);
    expect(h1).toBe(orderHashOf("p", emailCommitment("ana@example.org", salt), salt));
    expect(h1).not.toBe(orderHashOf("p", emailCommitment("ben@example.org", salt), salt));
  });
});

describe("testnet gas budget (packages/config/testnet-gas.json)", () => {
  test("one total, and the paymaster deploy default matches the budget's deposit", async () => {
    const { testnetTotalWei, TESTNET_PAYMASTER_DEPOSIT_WEI, TESTNET_GAS_ROLES } = await import("../../packages/config/testnet-gas.ts");
    const { parseEther } = await import("viem");
    expect(testnetTotalWei()).toBe(parseEther("0.0215"));
    expect(TESTNET_GAS_ROLES).toContain("bundler");
    const sol = await Bun.file(new URL("../../contracts/script/DeployPaymaster.s.sol", import.meta.url)).text();
    expect(TESTNET_PAYMASTER_DEPOSIT_WEI).toBe(parseEther(sol.match(/PAYMASTER_DEPOSIT", uint256\(([0-9.]+) ether\)/)![1]!));
  });
});

describe("claim-relayer heartbeat (status page: not 'late' just because no claim came in)", () => {
  const make = async (chainOk: boolean) => {
    const { ClaimRelayer } = await import("../../src/services/claim-relayer.ts");
    const kv = new Map<string, string>();
    const ctx = {
      kp: "giftavo:",
      chain: { pub: { getBlockNumber: async () => (chainOk ? 123n : Promise.reject(new Error("rpc down"))) } },
      redis: { set: async (k: string, v: string) => void kv.set(k, v) },
    };
    return { relayer: new ClaimRelayer(ctx as never, {} as never, privateKeyToAccount(generatePrivateKey())), kv };
  };
  test("writes the heartbeat after a chain read", async () => {
    const { relayer, kv } = await make(true);
    const before = Date.now();
    await relayer.heartbeat();
    expect(Number(kv.get("giftavo:hb:claim-relayer"))).toBeGreaterThanOrEqual(before);
  });
  test("writes nothing when the chain cannot be read (so a real outage still shows late)", async () => {
    const { relayer, kv } = await make(false);
    await expect(relayer.heartbeat()).rejects.toThrow("rpc down");
    expect(kv.has("giftavo:hb:claim-relayer")).toBe(false);
  });
  test("the API process runs it every minute", async () => {
    const main = await Bun.file(new URL("../../src/main.ts", import.meta.url)).text();
    expect(main).toContain('loop("claim-relayer heartbeat", 60_000, () => svc.relayer.heartbeat());');
  });
});

describe("sponsored gas fields are bounded (audit 2026-12-21: paymaster budget drain)", () => {
  const gasPrice = 10_000_000n; // testnet today: 0.01 gwei
  const honest = { callGasLimit: 400_000n, verificationGasLimit: 2_000_000n, preVerificationGas: 400_000n, maxFeePerGas: gasPrice * 3n + 1_000_000n, maxPriorityFeePerGas: 1_000_000n };
  test("the dashboard's own operation passes", async () => {
    const { SponsorService } = await import("../../src/services/sponsor-svc.ts");
    expect(SponsorService.gasProblem(honest, gasPrice)).toBeNull();
  });
  test("inflated pre-verification gas, priority fee or max fee is refused", async () => {
    const { SponsorService } = await import("../../src/services/sponsor-svc.ts");
    expect(SponsorService.gasProblem({ ...honest, preVerificationGas: 4_000_000n }, gasPrice)).toMatch(/gas limits/);
    expect(SponsorService.gasProblem({ ...honest, callGasLimit: 5_000_000n }, gasPrice)).toMatch(/gas limits/);
    expect(SponsorService.gasProblem({ ...honest, maxFeePerGas: 100_000_000_000n, maxPriorityFeePerGas: 100_000_000_000n }, gasPrice)).toMatch(/priority fee/);
    expect(SponsorService.gasProblem({ ...honest, maxFeePerGas: 100_000_000_000n }, gasPrice)).toMatch(/far above/);
  });
  test("the count, the budget and the record are written under one lock", async () => {
    const src = await Bun.file(new URL("../../src/services/sponsor-svc.ts", import.meta.url)).text();
    expect(src).toContain("pg_advisory_xact_lock(hashtext('giftavo-sponsor-ledger'))");
  });
});

describe("the public status page is cached (audit 2026-12-21)", () => {
  test("two requests inside the window use one build; the routes use the cached one", async () => {
    const { statusDataCached } = await import("../../src/api/server.ts");
    let reads = 0;
    const svc = {
      ctx: { kp: "t:", s: { network: "local", chainId: 1, cardSpend: false }, chain: { pub: { getBlockNumber: async () => (reads++, 1n), getBlock: async () => ({ timestamp: 1n }) } }, redis: { get: async () => null } },
      price: { views: async () => [], tokens: [] },
      sponsor: null,
    };
    await Promise.all([statusDataCached(svc as never), statusDataCached(svc as never)]);
    await statusDataCached(svc as never);
    expect(reads).toBe(1);
    const src = await Bun.file(new URL("../../src/api/server.ts", import.meta.url)).text();
    expect(src).toContain("statusHtml(await statusDataCached(svc))");
    expect(src).toContain("ser(await statusDataCached(svc))");
  });
});
