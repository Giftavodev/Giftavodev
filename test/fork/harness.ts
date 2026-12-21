/**
 * Harness for the service tests on the local fork of 46630 (scripts/local/up.sh): anvil's test keys, a test schema in
 * the giftavo database, a Redis key prefix in DB 7, the mock supplier, the mock email provider, an alert sink that
 * keeps everything. Each test file runs inside an EVM snapshot and reverts it at the end.
 * Run with GIFTAVO_FORK_TESTS=1 bun test test/fork (the CI job "Services on a local fork" does).
 */
import { randomBytes } from "node:crypto";
import { createWalletClient, decodeErrorResult, encodeFunctionData, http, parseEventLogs, getAddress, type Address, type Hex, type WalletClient, type Abi } from "viem";
import * as allAbis from "../../packages/abi/generated.ts";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { escrowAbi, mockFeedAbi, mockStockTokenAbi, mockUsdgAbi, aggregatorAbi } from "../../packages/abi/generated.ts";
import { isOpen } from "../../packages/config/calendar.ts";
import { makeCtx, type Ctx } from "../../src/lib/ctx.ts";
import { resetSettings } from "../../src/lib/config.ts";
import { Vault } from "../../src/lib/vault.ts";
import { MockEmail } from "../../src/lib/email.ts";
import { memorySink } from "../../src/lib/alerts.ts";
import { addLogSink, quietStdout } from "../../src/lib/log.ts";
import { HttpSupplier } from "../../src/card/supplier.ts";
import { startMockSupplier, type MockSupplier } from "../../src/card/mock-supplier.ts";
import { LOCAL_USERS, localAccount, localUser, ROLES, type Role } from "../../src/lib/keys.ts";
import { senderProofMessage } from "../../src/services/sender-proof.ts";
import { chainNow, withGasMargin } from "../../src/lib/chain.ts";
import { buildServices, buildIndexer, type Keys } from "../../src/wiring.ts";
import { appRouter } from "../../src/api/router.ts";
import { createApp } from "../../src/api/server.ts";
import { dropSchema } from "../../src/db/db.ts";
import { claimShapeOf, claimTyped, domain, type ClaimArgs, ZERO32 } from "../../src/lib/eip712.ts";

export const FORK = process.env.GIFTAVO_FORK_TESTS === "1";
process.env.GIFTAVO_NETWORK = "local";

export type H = Awaited<ReturnType<typeof setup>>;

/** Time limit for a file's afterAll teardown (chain revert, Redis keys, dropping the test's database schema). It
 *  usually takes well under a second; bun's default hook limit of 5 s was exceeded twice on a heavily loaded host. */
export const TEARDOWN_MS = 60_000;

export async function setup(name: string, o: { supplierTimeoutMs?: number } = {}) {
  resetSettings();
  quietStdout(process.env.GIFTAVO_TEST_LOGS !== "1");
  const logs: string[] = [];
  const unhook = addLogSink((l) => logs.push(l));
  const schema = `test_${name}_${randomBytes(3).toString("hex")}`;
  const supplier: MockSupplier = startMockSupplier({ timeoutHoldMs: (o.supplierTimeoutMs ?? 1500) + 500 });
  const email = new MockEmail();
  const sink = memorySink();
  const ctx: Ctx = await makeCtx({
    settings: { dbSchema: schema },
    vault: new Vault(randomBytes(32)),
    sinks: [sink],
    email,
    supplier: new HttpSupplier("mock", supplier.url, "mock", supplier.secret, o.supplierTimeoutMs ?? 1500),
    keyPrefix: `giftavo:${schema}:`,
    queueSuffix: `-${schema}`,
    migrate: true,
  });
  const keys: Keys = Object.fromEntries(ROLES.map((r) => [r, localAccount(r)])) as Keys;
  const svc = buildServices(ctx, keys);
  const indexer = buildIndexer(ctx, keys);
  const keeperToken = randomBytes(16).toString("hex");
  const http9 = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: createApp(svc, { keeperToken }).fetch });
  const apiUrl = `http://127.0.0.1:${http9.port}`;
  supplier.setWebhookUrl(`${apiUrl}/webhooks/supplier`);
  const rpc = async <T = unknown>(method: string, params: unknown[] = []): Promise<T> => (await (ctx.chain.pub.request as (a: { method: string; params: unknown[] }) => Promise<unknown>)({ method, params })) as T;
  const snapshot = await rpc<Hex>("evm_snapshot");
  const wallet = (a: PrivateKeyAccount): WalletClient => createWalletClient({ account: a, chain: ctx.chain.chain, transport: http(ctx.s.rpc, { timeout: 60_000 }) });
  const d = ctx.d;
  const deployer = localAccount("deployer");

  const send = async (a: PrivateKeyAccount, to: Address, abi: Abi | readonly unknown[], functionName: string, args: readonly unknown[] = [], value?: bigint) => {
    const w = wallet(a);
    const { request } = await ctx.chain.pub.simulateContract({ account: a, address: to, abi: abi as Abi, functionName, args, value });
    // a wallet adds a margin over the gas estimate, as the services' Sender does (withGasMargin); an exact estimate made
    // at one block time can run out of gas one second later (a v3 pool's first swap at a new block time costs more)
    const gas = withGasMargin(await ctx.chain.pub.estimateGas({ account: a, to, data: encodeFunctionData({ abi: abi as Abi, functionName, args }), value }));
    const hash = await w.writeContract({ ...(request as Parameters<WalletClient["writeContract"]>[0]), gas });
    const r = await ctx.chain.pub.waitForTransactionReceipt({ hash, pollingInterval: 200 });
    if (r.status !== "success") throw new Error(`${functionName} reverted${await whyReverted(hash, r.blockNumber, r.gasUsed)}`);
    return r;
  };

  /** A mined revert with no reason shown: the trace of the failing transaction (the innermost failing call's error,
   *  decoded against every contract ABI), its gas used against its gas limit, and the simulated and mined block times. */
  const whyReverted = async (hash: Hex, block: bigint, gasUsed: bigint): Promise<string> => {
    try {
      type Call = { to?: string; error?: string; revertReason?: string; output?: Hex; gas?: Hex; gasUsed?: Hex; calls?: Call[] };
      const tx = await ctx.chain.pub.getTransaction({ hash });
      const trace = await rpc<Call>("debug_traceTransaction", [hash, { tracer: "callTracer" }]);
      const failing = (c: Call): Call => c.calls?.map(failing).find((x) => x.error) ?? c;
      const inner = failing(trace);
      let decoded = inner.revertReason ?? "";
      if (!decoded && inner.output && inner.output.length >= 10) {
        for (const abi of Object.values(allAbis)) {
          try { const e = decodeErrorResult({ abi: abi as Abi, data: inner.output }); decoded = `${e.errorName}(${(e.args ?? []).join(", ")})`; break; } catch { /* next ABI */ }
        }
        decoded ||= `data ${inner.output.slice(0, 10)}`;
      }
      const mined = await ctx.chain.pub.getBlock({ blockNumber: block });
      const before = await ctx.chain.pub.getBlock({ blockNumber: block - 1n });
      const flat = (c: Call, depth = 0): string[] => [`${"  ".repeat(depth)}${c.to} gasUsed ${Number(c.gasUsed ?? 0)}${c.error ? " " + c.error : ""}`, ...(c.calls ?? []).flatMap((x) => flat(x, depth + 1))];
      return `: ${inner.error ?? trace.error ?? "?"} ${decoded} at ${inner.to ?? "?"}; gas used ${gasUsed} of limit ${tx.gas}; block ${block} time ${mined.timestamp} (previous block ${before.timestamp})\n${flat(trace).join("\n")}`;
    } catch (e) {
      return ` (no trace: ${(e as Error).message.slice(0, 120)})`;
    }
  };

  const mine = () => rpc("evm_mine");
  const warp = async (seconds: number) => {
    await rpc("evm_increaseTime", [seconds]);
    await mine();
  };
  const now = async () => Number(await chainNow(ctx.chain));

  /** Fresh mock feed rounds at their current answers, and the sequencer up long enough (as FlowCheck phase 1). */
  const freshPrices = async () => {
    const t = await now();
    if (d.sequencerFeed !== "0x0000000000000000000000000000000000000000") await send(deployer, d.sequencerFeed, mockFeedAbi, "set", [0n, BigInt(t - 3600), BigInt(t)]);
    for (const f of d.feeds) {
      const r = await ctx.chain.pub.readContract({ address: f, abi: aggregatorAbi, functionName: "latestRoundData" });
      await send(deployer, f, mockFeedAbi, "set", [r[1], BigInt(t), BigInt(t)]);
    }
  };

  /** Moves the chain clock into the next open market hour (Backend 5 calendar), then refreshes prices. */
  const ensureOpen = async () => {
    let t = await now();
    if (!isOpen(t) || !isOpen(t + 3 * 3600)) {
      let target = t - (t % 3600) + 3600;
      while (!(isOpen(target) && isOpen(target + 6 * 3600))) target += 3600;
      await rpc("evm_setNextBlockTimestamp", [target + 60]);
      await mine();
      t = await now();
    }
    await freshPrices();
  };

  const token = (ticker: string): Address => getAddress(d.tokens[d.tickers.indexOf(ticker)]!);
  const giveUsdg = async (to: Address, amount: bigint) => send(deployer, d.usdg, mockUsdgAbi, "mint", [to, amount]);
  const giveStock = async (ticker: string, to: Address, raw: bigint) => send(deployer, token(ticker), mockStockTokenAbi, "mint", [to, raw]);
  const approvePermit2 = async (a: PrivateKeyAccount, tk: Address) => send(a, tk, mockUsdgAbi, "approve", [d.permit2, (1n << 255n)]);

  /** tRPC caller with a request's country and device, as the API would see them. */
  const api = (country: string | null = "DE", device: string | null = "device-1") => appRouter.createCaller({ svc, country, device });

  const giftIdOf = (r: { logs: unknown[] }) => parseEventLogs({ abi: escrowAbi, logs: r.logs as never, eventName: "GiftCreated" })[0]!.args.giftId;

  /** F1 through the API: gift.prepare, one Permit2 signature, createGiftWithUsdg from the sender's wallet. */
  const usdgGift = async (sender: PrivateKeyAccount, ticker: string, usdg: bigint, o: { expiryS?: number; notBeforeS?: number; guard?: Address; scheduled?: "send" | "remind"; country?: string; buyAtOpen?: boolean } = {}) => {
    const link = generatePrivateKey();
    const claimKey = privateKeyToAccount(link).address;
    const t = await now();
    const minE = Number(await ctx.chain.pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "expiryMin" }));
    const notBefore = BigInt(t + (o.notBeforeS ?? 0));
    const expiry = BigInt(t + (o.expiryS ?? (o.notBeforeS ?? 0) + minE * 2));
    const tk = token(ticker);
    const pool = await svc.price.poolOf(tk);
    const prep = (await api(o.country ?? "DE").gift.prepare({
      sender: sender.address,
      senderProof: await senderProof(sender.address),
      claimKey,
      notBefore: notBefore.toString(),
      expiry: expiry.toString(),
      guard: o.guard,
      scheduled: o.scheduled,
      buyAtOpen: o.buyAtOpen,
      usdgLegs: [{ token: tk, usdg: usdg.toString(), minRawOut: "0", poolId: svc.price.poolIdOf(pool!) }],
    })) as { entryPermit: Record<string, string>; permit2: { domain: never; types: never; primaryType: never; message: { nonce: string; deadline: string; permitted: { amount: string } } } };
    const typed = prep.permit2;
    const msg = typed.message as unknown as Record<string, unknown>;
    const big = (x: unknown): unknown => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, big(v)])) : x);
    const sig = await (sender.signTypedData as (a: unknown) => Promise<Hex>)({ domain: big(typed.domain) as never, types: typed.types, primaryType: typed.primaryType, message: big(msg) as never });
    const ep = big(prep.entryPermit) as Record<string, unknown>;
    const permit = { permitted: { token: d.usdg, amount: BigInt(typed.message.permitted.amount) }, nonce: BigInt(typed.message.nonce), deadline: BigInt(typed.message.deadline) };
    const p = { claimKey, notBefore, expiry, guard: o.guard ?? "0x0000000000000000000000000000000000000000" };
    const legs = [{ token: tk, usdg, minRawOut: 0n, poolId: svc.price.poolIdOf(pool!) }];
    const r = await send(sender, d.escrow, escrowAbi, "createGiftWithUsdg", [p, legs, o.buyAtOpen ?? false, ep, permit, sig]);
    return { giftId: giftIdOf(r), link, claimKey, expiry: Number(expiry), notBefore: Number(notBefore), tx: r.transactionHash };
  };

  /** F2 through the API: a stock the sender already holds. */
  const stockGift = async (sender: PrivateKeyAccount, ticker: string, raw: bigint, o: { expiryS?: number } = {}) => {
    const link = generatePrivateKey();
    const claimKey = privateKeyToAccount(link).address;
    const t = await now();
    const minE = Number(await ctx.chain.pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "expiryMin" }));
    const expiry = BigInt(t + (o.expiryS ?? minE * 2));
    const tk = token(ticker);
    const prep = (await api().gift.prepare({ sender: sender.address, senderProof: await senderProof(sender.address), claimKey, notBefore: String(t), expiry: expiry.toString(), stockLegs: [{ token: tk, raw: raw.toString() }] })) as { entryPermit: Record<string, string>; permit2: { domain: never; types: never; primaryType: never; message: { nonce: string; deadline: string; permitted: { token: Address; amount: string }[] } } };
    const big = (x: unknown): unknown => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : Array.isArray(x) ? x.map(big) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, big(v)])) : x);
    const typed = prep.permit2;
    const sig = await (sender.signTypedData as (a: unknown) => Promise<Hex>)({ domain: big(typed.domain) as never, types: typed.types, primaryType: typed.primaryType, message: big(typed.message) as never });
    const permit = { permitted: typed.message.permitted.map((x) => ({ token: x.token, amount: BigInt(x.amount) })), nonce: BigInt(typed.message.nonce), deadline: BigInt(typed.message.deadline) };
    const r = await send(sender, d.escrow, escrowAbi, "createGift", [{ claimKey, notBefore: BigInt(t), expiry, guard: "0x0000000000000000000000000000000000000000" }, [{ token: tk, raw }], big(prep.entryPermit), permit, sig]);
    return { giftId: giftIdOf(r), link, claimKey, expiry: Number(expiry), tx: r.transactionHash };
  };

  const bigs = (x: unknown): unknown => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : Array.isArray(x) ? x.map(bigs) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, bigs(v)])) : x);
  const signTyped = async (a: PrivateKeyAccount, typed: { domain: unknown; types: unknown; primaryType: unknown; message: unknown }) =>
    (a.signTypedData as (x: unknown) => Promise<Hex>)({ domain: bigs(typed.domain), types: typed.types, primaryType: typed.primaryType, message: bigs(typed.message) });

  /** The voucher the claim page signs with the link key (F3 step 4). */
  const voucher = async (link: Hex, a: Partial<ClaimArgs> & { giftId: bigint; recipient: Address }) => {
    const args: ClaimArgs = { cardUsdg: 0n, orderHash: ZERO32, sellOrder: [], sellPools: [], sellLimit: 0n, fallbackKeep: true, deadline: BigInt((await now()) + 1800), ...a };
    const shape = claimShapeOf(await ctx.chain.pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "CLAIM_TYPEHASH" }));
    const sig = await privateKeyToAccount(link).signTypedData({ domain: domain("GiftEscrow", ctx.s.chainId, d.escrow), ...claimTyped(shape, args) });
    return { args, sig };
  };

  const wire = (a: ClaimArgs) => ({ ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map((x) => (typeof x === "bigint" ? x.toString() : x)) : v])) }) as never;

  const teardown = async () => {
    await rpc("evm_revert", [snapshot]);
    const keysLeft = await ctx.redis.keys(`giftavo:${schema}:*`);
    if (keysLeft.length) await ctx.redis.del(...keysLeft);
    await dropSchema(ctx.db, schema);
    supplier.stop();
    http9.stop(true);
    unhook();
    await ctx.close();
  };

  const user = (i: number) => localUser(i);
  /** The sender's 24-hour proof (audit F2), signed by a local test user or role with that address; none for others. */
  const senderProof = async (who: Address) => {
    const accts = [...Array.from({ length: LOCAL_USERS }, (_, i) => localUser(i)), ...ROLES.map((r) => localAccount(r as Role))];
    const a = accts.find((x) => getAddress(x.address) === getAddress(who));
    if (!a) return undefined;
    const validUntil = BigInt((await now()) + 23 * 3600);
    return { validUntil: validUntil.toString(), signature: await a.signMessage({ message: { raw: senderProofMessage(who, ctx.s.chainId, validUntil) } }) };
  };
  const role = (r: Role) => localAccount(r);
  return { bigs, signTyped, ctx, svc, indexer, keys, apiUrl, keeperToken, supplier, email, sink, logs, schema, d, rpc, send, mine, warp, now, freshPrices, ensureOpen, token, giveUsdg, giveStock, approvePermit2, api, usdgGift, stockGift, voucher, wire, user, role, deployer, teardown, senderProof };
}
