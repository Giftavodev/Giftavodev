#!/usr/bin/env bun
/**
 * The full product on testnet 46630 through the running services (scripts/testnet/stack.ts and keeper-b): every flow
 * goes through the HTTP API on 127.0.0.1:9787, the claim relayer and the bundler, never a forge script. Real waits: the
 * chain clock is never moved; every wait is read from the deployed delays (N-009: the auto preset makes a wait seconds,
 * the manual preset of N-014 a few minutes, so a whole run takes longer). Also runs on the local chain for the rehearsal (GIFTAVO_NETWORK=local, anvil's keys, nothing asked).
 *   GIFTAVO_NETWORK=testnet bun scripts/testnet/flows.ts
 * Passwords (testnet): giftavo-deployer (it owns the mock tokens and feeds: fresh prices, test money, the corporate
 * action in F11), then giftavo-tester (gas for seven test wallets: four senders, two card holders, one contributor).
 * Flows: F1 F2 F3 (claim keep through the relayer to a passkey account, then a sponsored user operation through the
 * bundler) F4 F5 (mock supplier) F6 (refunded by a keeper) F7 F8 (chip-in, finalised by a keeper) F9 (Monthly Stock,
 * two periods, run by the keepers) F10 (scheduled delivery by the notifier) F11 (corporate action on mock SPY; pause
 * flag on mock QQQ) F12 (queued conversion executed by a keeper). Then every keeper job and alert, read back.
 * Left on testnet afterwards, as the product does: mock SPY and QQQ stay BUY_PAUSED (a guardian only tightens; the
 * admin multisig resumes them through the timelock); exits are never gated.
 * Evidence: ~/.giftavo/evidence/46630-<date>-<commit>-services/ (results.json, flows.txt, the stack and keeper-b logs).
 * No link secret, key or email address is written there or printed.
 */
import { senderProofMessage } from "../../src/services/sender-proof.ts";
import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { execSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { privateRpc, rpcTransport } from "../../src/lib/rpc.ts";
import { createWalletClient, parseEventLogs, parseAbiItem, getAddress, encodeFunctionData, erc20Abi, type Address, type Hex, type Abi } from "viem";
import { generatePrivateKey, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { escrowAbi, feesAbi, groupAbi, recurringAbi, redeemerAbi, mockFeedAbi, mockStockTokenAbi, mockUsdgAbi, aggregatorAbi, registryAbi, routerAbi } from "../../packages/abi/generated.ts";
import { network, settings, GIFTAVO_HOME, ROOT } from "../../src/lib/config.ts";
import { makeCtx } from "../../src/lib/ctx.ts";
import { Vault } from "../../src/lib/vault.ts";
import { Alerts, memorySink } from "../../src/lib/alerts.ts";
import { openKey, addressBook, type Role } from "../../src/lib/keys.ts";
import { chainNow, Sender } from "../../src/lib/chain.ts";
import { claimMessage, claimTypes, bindTypes, domain, ZERO32, SPEND_ALL, type ClaimArgs } from "../../src/lib/eip712.ts";
import { accountAbi, entryPointAbi, erc20TransferAbi, factoryAbi, type UserOp } from "../../src/lib/aa.ts";
import { encryptNote, decryptNote } from "../../src/lib/notes.ts";
import { metaMessage, contactMessage } from "../../src/services/link-svc.ts";
import { Keeper, standardBalances } from "../../src/services/keepers.ts";
import { redact } from "../../src/lib/log.ts";
import { SoftPasskey } from "../../test/fork/passkey.ts";

const net = network();
if (net === "mainnet") throw new Error("test chains only");
const s = settings();
const d = s.deployment;
const aa = s.aa;
const API = `http://127.0.0.1:${s.apiPort}`;
const BUNDLER = `http://127.0.0.1:${process.env.BUNDLER_PORT || 9791}`;
const CONTROL = `http://127.0.0.1:${process.env.CONTROL_PORT || 9796}`;
const home = join(GIFTAVO_HOME, net === "local" ? "local" : String(s.chainId));
const only = (process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",") ?? []).map((x) => x.trim().toUpperCase());
// --only-failed: skip every flow already passed against this deployment in an earlier run (its services evidence folders)
const onlyFailed = process.argv.includes("--only-failed");
const flowId = (label: string) => (label.startsWith("keeper card-refund") ? "CARD-REFUND" : (label.match(/^(F\d+)\b/)?.[1] ?? null));
const provenBefore = new Map<string, string>(); // flow id -> the evidence folder that proves it
if (onlyFailed) {
  const root = join(GIFTAVO_HOME, "evidence");
  const re = new RegExp(`^${net === "local" ? "local" : s.chainId}-\\d{8}-[0-9a-f]+-services$`);
  for (const dir of (existsSync(root) ? readdirSync(root) : []).filter((x) => re.test(x)).sort()) {
    const f = join(root, dir, "results.json");
    if (!existsSync(f)) continue;
    const prev = JSON.parse(readFileSync(f, "utf8")) as { registry?: string; results: { flow: string; ok: boolean }[] };
    // only runs against this deployment count (N-014: a retired deployment proves nothing about this one)
    if (!prev.registry || getAddress(prev.registry) !== getAddress(d.registry)) continue;
    for (const r of prev.results) {
      const id = flowId(r.flow);
      if (r.ok && id && !provenBefore.has(id)) provenBefore.set(id, dir);
    }
  }
}
// Spend off (N-019, the server package as on mainnet): the card flows cannot run and are skipped, said once below
const CARD_FLOWS = new Set(["F4", "F5", "F12", "CARD-REFUND"]);
let spendOn = true;
const want = (f: string) => (only.length === 0 || only.includes(f)) && !provenBefore.has(f) && (spendOn || !CARD_FLOWS.has(f));
const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const EU = "prepaid-virtual-usd-eu";

// ------------------------------------------------------------------ evidence and reporting

// the commit: from git on the Mac; from the bundle's BUNDLE file in a release on the server (no git there)
const commit = existsSync(join(ROOT, "BUNDLE"))
  ? (/^commit ([0-9a-f]+)/m.exec(readFileSync(join(ROOT, "BUNDLE"), "utf8"))?.[1] ?? "unknown").slice(0, 7)
  : execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim();
const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const EVID = join(GIFTAVO_HOME, "evidence", `${net === "local" ? "local" : s.chainId}-${day}-${commit}-services`);
mkdirSync(EVID, { recursive: true });
type Result = { flow: string; ok: boolean; detail: string; txs: string[]; ms: number };
const results: Result[] = [];
const secrets: string[] = []; // link secrets and emails used: checked absent from every log afterwards
{
  // the private RPC's key (if one is set) must not reach any log either
  const priv = privateRpc(s.chainId);
  const tail = priv ? new URL(priv).pathname.split("/").filter(Boolean).pop() : undefined;
  if (tail && tail.length >= 16) secrets.push(tail);
}
const say = (m: string) => console.log(redact(m));

async function step(flow: string, f: (txs: string[]) => Promise<string>) {
  const t0 = Date.now();
  const txs: string[] = [];
  try {
    await requireActive(flow);
    const detail = await f(txs);
    results.push({ flow, ok: true, detail, txs, ms: Date.now() - t0 });
    say(`  PASS ${flow}: ${detail}`);
  } catch (e) {
    const detail = redact((e as Error).message.split("\n").slice(0, 3).join(" "));
    results.push({ flow, ok: false, detail, txs, ms: Date.now() - t0 });
    say(`  FAIL ${flow}: ${detail}`);
  }
}
function expect(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(what);
}

// ------------------------------------------------------------------ chain, keys, services

if (!(await fetch(`${API}/health`).then((r) => r.ok).catch(() => false))) throw new Error(`the API is not up on ${API}: start scripts/testnet/stack.ts first`);
spendOn = (await fetch(`${API}/config`).then((r) => r.json()).catch(() => ({ spend: true })) as { spend?: boolean }).spend !== false;
const controlToken = readFileSync(join(home, "control-token"), "utf8").trim();
const control = async <T = unknown>(path: string, method = "GET"): Promise<T> => {
  const r = await fetch(`${CONTROL}${path}`, { method, headers: { authorization: `Bearer ${controlToken}` } });
  if (!r.ok) throw new Error(`control ${path}: ${r.status}`);
  return (await r.json()) as T;
};

say(`flows on ${net} (chain ${s.chainId}) through ${API}; evidence ${EVID}`);
if (!spendOn) say("Spend is off on these services (N-019, Keep-only): card flows F4, F5, F12 and keeper card-refund are skipped");
if (onlyFailed) say(provenBefore.size ? `already proven, skipped: ${[...provenBefore].map(([id, dir]) => `${id} (${dir})`).join(", ")}` : "no earlier passes found: running every flow");
const deployer = await openKey(net, "deployer");
const tester = await openKey(net, "tester");
// the runner's own context: no vault (it opens nothing sealed), its alerts in a sink of its own under a separate prefix
const ctx = await makeCtx({ vault: new Vault(randomBytes(32)) });
const mem = memorySink();
ctx.alerts = new Alerts(ctx.redis, `${ctx.kp}flowcheck:`, [mem]);
const pub = ctx.chain.pub;
const senders = new Map<string, Sender>();
const sender = (a: PrivateKeyAccount) => {
  if (!senders.has(a.address)) senders.set(a.address, new Sender(ctx.chain, a, `flows-${a.address.slice(2, 8)}`));
  return senders.get(a.address)!;
};
const send = async (a: PrivateKeyAccount, to: Address, abi: Abi | readonly unknown[], functionName: string, args: readonly unknown[] = [], txs?: string[], value?: bigint) => {
  const r = await sender(a).send({ to, abi: abi as Abi, functionName, args, value });
  if (r.status !== "success") throw new Error(`${functionName} reverted`);
  txs?.push(r.transactionHash);
  return r;
};
const sendEth = async (to: Address, wei: bigint) => {
  const w = createWalletClient({ account: tester, chain: ctx.chain.chain, transport: rpcTransport(s.rpc, s.chainId) });
  const h = await w.sendTransaction({ to, value: wei, account: tester, chain: ctx.chain.chain });
  await pub.waitForTransactionReceipt({ hash: h });
};
const now = async () => Number(await chainNow(ctx.chain));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => Promise<T | null | undefined | false>, timeoutS: number, everyMs = 3_000): Promise<T> {
  const end = Date.now() + timeoutS * 1000;
  let last = "";
  for (;;) {
    const v = await f().catch((e) => ((last = (e as Error).message.split("\n")[0] ?? ""), null));
    if (v) return v as T;
    if (Date.now() > end) throw new Error(`timed out after ${timeoutS} s waiting for ${what}${last ? ` (last error: ${last})` : ""}`);
    await sleep(everyMs);
  }
}
const bal = (tk: Address, who: Address) => pub.readContract({ address: tk, abi: erc20Abi, functionName: "balanceOf", args: [who] });
const token = (t: string): Address => getAddress(d.tokens[d.tickers.indexOf(t)]!);
const giftState = async (id: bigint) => Number(await pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "giftState", args: [id] }));
const STATE = ["NONE", "PENDING_BUY", "OPEN", "CLAIMED", "CANCELLED", "REFUNDED"];

// tRPC over HTTP (v11, no transformer): queries by GET, mutations by POST; amounts travel as decimal strings
const KIND: Record<string, "query" | "mutation"> = {};
{
  const { appRouter } = await import("../../src/api/router.ts");
  const p = (appRouter as unknown as { _def: { procedures: Record<string, { _def: { type: "query" | "mutation" } }> } })._def.procedures;
  for (const k of Object.keys(p)) KIND[k] = p[k]!._def.type;
}
const wire = (v: unknown): unknown => (typeof v === "bigint" ? v.toString() : Array.isArray(v) ? v.map(wire) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wire(x)])) : v);
async function api<T = Record<string, unknown>>(path: string, input: unknown = undefined, o: { country?: string | null; device?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const country = o.country === undefined ? "DE" : o.country;
  if (country) headers[s.geoHeader] = country;
  if (o.device) headers["x-device-id"] = o.device;
  const kind = KIND[path];
  if (!kind) throw new Error(`no API procedure ${path}`);
  const body = input === undefined ? undefined : JSON.stringify(wire(input));
  const r = kind === "query"
    ? await fetch(`${API}/trpc/${path}${body ? `?input=${encodeURIComponent(body)}` : ""}`, { headers })
    : await fetch(`${API}/trpc/${path}`, { method: "POST", headers, body: body ?? "{}" });
  const j = (await r.json()) as { result?: { data: T }; error?: { message: string } };
  if (j.error || !r.ok) throw new Error(`${path}: ${j.error?.message ?? r.status}`);
  return j.result!.data;
}
const bigs = (x: unknown): unknown => (typeof x === "string" && /^\d+$/.test(x) ? BigInt(x) : Array.isArray(x) ? x.map(bigs) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, bigs(v)])) : x);
const signTyped = async (a: PrivateKeyAccount, typed: { domain: unknown; types: unknown; primaryType: unknown; message: unknown }) =>
  (a.signTypedData as (x: unknown) => Promise<Hex>)({ domain: bigs(typed.domain), types: typed.types, primaryType: typed.primaryType, message: bigs(typed.message) });
const giftIdOf = (r: { logs: unknown[] }) => parseEventLogs({ abi: escrowAbi, logs: r.logs as never, eventName: "GiftCreated" })[0]!.args.giftId;
// the allowlisted v3 pool per token, from the registry's PoolAdded events (public chain data, as the app reads it)
const POOLS = new Map<Address, Hex>();
const poolIdOf = async (tk: Address): Promise<Hex> => {
  if (POOLS.size === 0) {
    const logs = await pub.getLogs({ address: d.registry, event: parseAbiItem("event PoolAdded(address indexed token, bytes32 indexed poolId, uint8 venue)"), fromBlock: BigInt(d.indexFromBlock) });
    for (const l of logs) if (l.args.venue === 1 && !POOLS.has(getAddress(l.args.token!))) POOLS.set(getAddress(l.args.token!), l.args.poolId!);
  }
  const id = POOLS.get(tk);
  expect(id, `no v3 pool for ${tk} in the registry`);
  return id;
};
const expiryMin = Number(await pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "expiryMin" }));

/** F1 through the API: gift.prepare, one Permit2 signature, createGiftWithUsdg from the sender's own wallet. */
/** The sender's 24-hour proof (audit F2): gift.prepare and pot.contributePrepare refuse without it. */
async function senderProof(who: PrivateKeyAccount) {
  const validUntil = BigInt((await now()) + 23 * 3600);
  return { validUntil: validUntil.toString(), signature: await who.signMessage({ message: { raw: senderProofMessage(who.address, s.chainId, validUntil) } }) };
}

async function usdgGift(from: PrivateKeyAccount, ticker: string, usdg: bigint, o: { expiryS?: number; notBeforeS?: number; guard?: Address; txs?: string[] } = {}) {
  const link = generatePrivateKey();
  secrets.push(link.slice(2));
  const claimKey = privateKeyToAccount(link).address;
  const t = await now();
  const notBefore = BigInt(t + (o.notBeforeS ?? 0));
  const expiry = BigInt(t + (o.expiryS ?? (o.notBeforeS ?? 0) + expiryMin * 3));
  const tk = token(ticker);
  const poolId = await poolIdOf(tk);
  const prep = await api<{ entryPermit: Record<string, string>; permit2: { domain: unknown; types: unknown; primaryType: unknown; message: { nonce: string; deadline: string; permitted: { amount: string } } } }>("gift.prepare", {
    sender: from.address, senderProof: await senderProof(from), claimKey, notBefore: notBefore.toString(), expiry: expiry.toString(), guard: o.guard,
    usdgLegs: [{ token: tk, usdg: usdg.toString(), minRawOut: "0", poolId }],
  });
  const sig = await signTyped(from, prep.permit2);
  const m = prep.permit2.message;
  const permit = { permitted: { token: d.usdg, amount: BigInt(m.permitted.amount) }, nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) };
  const p = { claimKey, notBefore, expiry, guard: o.guard ?? ZERO };
  const r = await send(from, d.escrow, escrowAbi, "createGiftWithUsdg", [p, [{ token: tk, usdg, minRawOut: 0n, poolId }], false, bigs(prep.entryPermit), permit, sig], o.txs);
  return { giftId: giftIdOf(r), link, claimKey, expiry: Number(expiry), notBefore: Number(notBefore) };
}

/** F2 through the API: a stock the sender already holds. */
async function stockGift(from: PrivateKeyAccount, ticker: string, raw: bigint, txs?: string[]) {
  const link = generatePrivateKey();
  secrets.push(link.slice(2));
  const claimKey = privateKeyToAccount(link).address;
  const t = await now();
  const expiry = BigInt(t + expiryMin * 3);
  const tk = token(ticker);
  const prep = await api<{ entryPermit: Record<string, string>; permit2: { domain: unknown; types: unknown; primaryType: unknown; message: { nonce: string; deadline: string; permitted: { token: Address; amount: string }[] } } }>("gift.prepare", {
    sender: from.address, senderProof: await senderProof(from), claimKey, notBefore: String(t), expiry: expiry.toString(), stockLegs: [{ token: tk, raw: raw.toString() }],
  });
  const sig = await signTyped(from, prep.permit2);
  const m = prep.permit2.message;
  const permit = { permitted: m.permitted.map((x) => ({ token: x.token, amount: BigInt(x.amount) })), nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) };
  const r = await send(from, d.escrow, escrowAbi, "createGift", [{ claimKey, notBefore: BigInt(t), expiry, guard: ZERO }, [{ token: tk, raw }], bigs(prep.entryPermit), permit, sig], txs);
  return { giftId: giftIdOf(r), link, claimKey };
}

/** The voucher the claim page signs with the link key. */
async function voucher(link: Hex, a: Partial<ClaimArgs> & { giftId: bigint; recipient: Address }) {
  const args: ClaimArgs = { cardUsdg: 0n, orderHash: ZERO32, sellOrder: [], sellPools: [], sellLimit: 0n, fallbackKeep: true, deadline: BigInt((await now()) + 1800), ...a };
  const sig = await privateKeyToAccount(link).signTypedData({ domain: domain("GiftEscrow", s.chainId, d.escrow), types: claimTypes, primaryType: "Claim", message: claimMessage(args) });
  return { args, sig };
}
const keep = async (link: Hex, giftId: bigint, to: Address, txs?: string[]) => {
  const { args, sig } = await voucher(link, { giftId, recipient: to });
  const r = await api<{ tx: Hex }>("claim.submit", { claim: args, linkSignature: sig });
  txs?.push(r.tx);
  return r;
};
const fresh = () => privateKeyToAccount(generatePrivateKey()).address;
const guardSigner = net === "local" ? (await import("../../src/lib/keys.ts")).localAccount("guard-signer").address : addressBook(net).get("giftavo-guard-signer")!;
/** The indexer has recorded the gift's value (a gift.status read can make the row a moment before). */
const valued = (giftId: bigint) =>
  until(`gift ${giftId}'s value recorded`, async () => ((await ctx.db`select usd_at_send from gifts where chain_gift_id = ${giftId.toString()}`)[0]?.usd_at_send ?? null) !== null, 60);
const indexed = (giftId: bigint, want: string, timeoutS = 90) =>
  until(`gift ${giftId} indexed as ${want}`, async () => ((await api<{ state: string }>("gift.status", { giftId: giftId.toString() })).state === want ? true : null), timeoutS);

// ------------------------------------------------------------------ setup: prices, test money, approvals

say("\n== setup (giftavo-deployer: fresh mock prices and test money; giftavo-tester: gas for the test wallets)");
const setupTxs: string[] = [];
{
  const t = await now();
  // a mock sequencer feed only where one is set (deployment 3 and mainnet set none: guard 2 is skipped, N-018)
  if (d.sequencerFeed !== "0x0000000000000000000000000000000000000000") await send(deployer, d.sequencerFeed, mockFeedAbi, "set", [0n, BigInt(t - 3600), BigInt(t)], setupTxs);
  for (const f of d.feeds) {
    const r = await pub.readContract({ address: f, abi: aggregatorAbi, functionName: "latestRoundData" });
    await send(deployer, f, mockFeedAbi, "set", [r[1], BigInt(t), BigInt(t)], setupTxs);
  }
}
// tokens are chosen from those ACTIVE right now, never assumed (a guardian may have paused some): one to buy with USDG
// (F1, F3 to F10, F12) and one sent as stock already held (F2); SPY and QQQ stay for F11's corporate action
const STATUS_NAMES = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];
const statusOf = async (ticker: string) => STATUS_NAMES[Number(await pub.readContract({ address: d.registry, abi: registryAbi, functionName: "status", args: [token(ticker)] }))]!;
const activeNow: string[] = [];
for (const t of d.tickers) if ((await statusOf(t)) === "ACTIVE") activeNow.push(t);
const pickFrom = (order: string[], not?: string) => order.find((t) => activeNow.includes(t) && t !== not) ?? order.find((t) => activeNow.includes(t)) ?? null;
const BUY = pickFrom(["TSLA", "NVDA", "GOOGL", "META"]) ?? "TSLA";
const HELD = pickFrom(["NVDA", "GOOGL", "META", "TSLA"], BUY) ?? "NVDA";
say(`tokens ACTIVE now: ${activeNow.join(", ") || "none"}; buying ${BUY}, sending ${HELD} as stock held`);
const buyTok = token(BUY);
const heldTok = token(HELD);
// each flow's tokens, checked ACTIVE right before it starts
const FLOW_TOKENS: Record<string, string[]> = { F11: ["SPY", "QQQ"], F2: [HELD] };
const tokensFor = (id: string | null) => (id ? (FLOW_TOKENS[id] ?? [BUY]) : []);
async function requireActive(label: string) {
  for (const t of tokensFor(flowId(label))) {
    const st = await statusOf(t);
    if (st !== "ACTIVE") throw new Error(`${t} is ${st}: not started (resume it with scripts/testnet/admin-resume.ts, RUNBOOKS 3)`);
  }
}
const W1 = privateKeyToAccount(generatePrivateKey()); // card-refund holder
const W2 = privateKeyToAccount(generatePrivateKey()); // F12 holder
const C1 = privateKeyToAccount(generatePrivateKey()); // F8 second contributor
// senders: the policy allows 10 gifts per wallet per day (Backend 6 velocity), so the flows spread over four test wallets
const SA = privateKeyToAccount(generatePrivateKey()); // F6 F10 F1
const SB = privateKeyToAccount(generatePrivateKey()); // F2 F3 F7
const SC = privateKeyToAccount(generatePrivateKey()); // F4 F5 F11
const SD = privateKeyToAccount(generatePrivateKey()); // F8 organiser, F9
for (const w of [SA, SB, SC, SD]) await send(deployer, d.usdg, mockUsdgAbi, "mint", [w.address, 400_000_000n], setupTxs);
await send(deployer, heldTok, mockStockTokenAbi, "mint", [SB.address, 10n ** 18n], setupTxs);
await send(deployer, buyTok, mockStockTokenAbi, "mint", [W1.address, 10n ** 18n], setupTxs);
await send(deployer, buyTok, mockStockTokenAbi, "mint", [W2.address, 5n * 10n ** 18n], setupTxs);
await send(deployer, d.usdg, mockUsdgAbi, "mint", [C1.address, 50_000_000n], setupTxs);
// gas at three times the current price: about 0.00005 ETH for a small wallet, 0.00012 for a sender (at 0.01 gwei)
const gp = (await pub.getGasPrice()) * 3n;
for (const w of [W1, W2, C1]) await sendEth(w.address, gp * 1_500_000n);
for (const w of [SA, SB, SC, SD]) await sendEth(w.address, gp * 4_000_000n);
for (const w of [SA, SB, SC, SD]) await send(w, d.usdg, erc20Abi, "approve", [d.permit2, 1n << 255n], setupTxs);
await send(SB, heldTok, erc20Abi, "approve", [d.permit2, 1n << 255n], setupTxs);
await send(W1, buyTok, erc20Abi, "approve", [d.redeemer, 10n ** 30n], setupTxs);
await send(W2, buyTok, erc20Abi, "approve", [d.redeemer, 10n ** 30n], setupTxs);
await send(C1, d.usdg, erc20Abi, "approve", [d.permit2, 1n << 255n], setupTxs);
results.push({ flow: "setup", ok: true, detail: `${setupTxs.length} transactions`, txs: setupTxs, ms: 0 });
say(`  setup done: ${setupTxs.length} transactions`);

// ------------------------------------------------------------------ timed flows: started first, finished in the background

const background: Promise<void>[] = [];
const later = (flow: string, start: (txs: string[]) => Promise<(txs: string[]) => Promise<string>>) => {
  const t0 = Date.now();
  const txs: string[] = [];
  return requireActive(flow).then(() => start(txs)).then(
    (finish) => {
      background.push(
        finish(txs).then(
          (detail) => void (results.push({ flow, ok: true, detail, txs, ms: Date.now() - t0 }), say(`  PASS ${flow}: ${detail}`)),
          (e) => void (results.push({ flow, ok: false, detail: redact((e as Error).message), txs, ms: Date.now() - t0 }), say(`  FAIL ${flow}: ${redact((e as Error).message)}`)),
        ),
      );
    },
    (e) => void (results.push({ flow, ok: false, detail: redact((e as Error).message), txs, ms: Date.now() - t0 }), say(`  FAIL ${flow} (start): ${redact((e as Error).message)}`)),
  );
};
const mailbox = () => control<{ to: string; kind: string; text: string; subject: string }[]>("/mailbox");
const mailCount = async (kind: string, to?: string) => (await mailbox()).filter((m) => m.kind === kind && (!to || m.to === to)).length;
const keeperRun = (job: string, target: string) =>
  until(`a keeper's ${job} on ${target}`, async () => {
    const r = await ctx.db`select ok, ts from keeper_runs where job = ${job} and target = ${target} and ok = true limit 1`;
    return r.length ? r[0] : null;
  }, 240);

say("\n== timed flows started (they finish while the others run)");

if (want("F6")) await later("F6 expiry refund by a keeper, reminders 7 and 2 days before (scaled)", async (txs) => {
  const email = `f6.sender.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const g = await usdgGift(SA, BUY, 20_000_000n, { expiryS: expiryMin + 180, txs }); // slack for a slow RPC between the quote and the block
  await indexed(g.giftId, "OPEN");
  const csig = await SA.signMessage({ message: { raw: contactMessage(g.giftId, email, null) } });
  const noteCt = encryptNote(g.link, "for later");
  const nsig = await privateKeyToAccount(g.link).signMessage({ message: { raw: metaMessage(g.giftId, noteCt, "wrap", null) } });
  await api("gift.putMeta", { giftId: g.giftId.toString(), noteCt, design: "wrap", senderLabelCt: null, signature: nsig, contacts: { senderEmail: email, guardEmail: null, signature: csig } });
  const before = await bal(buyTok, SA.address);
  return async () => {
    await until("the 7-day reminder", async () => (await mailCount("expiry-7d", email)) === 1, expiryMin + 120);
    await until("the 2-day reminder", async () => (await mailCount("expiry-2d", email)) === 1, expiryMin + 120);
    await until(`gift ${g.giftId} REFUNDED on chain`, async () => (await giftState(g.giftId)) === 5, 300);
    const run = await keeperRun("expiry-refund", `gift:${g.giftId}`);
    expect((await bal(buyTok, SA.address)) > before, "the stock did not come back to the sender");
    await indexed(g.giftId, "REFUNDED");
    const who = (await ctx.db`select count(*)::int as n from keeper_runs where job = 'expiry-refund' and target = ${`gift:${g.giftId}`} and ok`)[0];
    return `gift ${g.giftId}: both reminders emailed once, refunded by a keeper (${who.n} successful run) at ${new Date(run.ts).toISOString()}, stock back with the sender`;
  };
});

if (want("F10")) await later("F10 scheduled delivery by the notifier", async (txs) => {
  const email = `f10.friend.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const g = await usdgGift(SA, BUY, 20_000_000n, { notBeforeS: 75, txs });
  await indexed(g.giftId, "OPEN");
  await valued(g.giftId);
  await api("gift.schedule", { giftId: g.giftId.toString(), mode: "send", sendAt: String(g.notBefore), email, linkSecret: g.link });
  const row = (await ctx.db`select link_secret_ct from scheduled_sends s join gifts g on g.id = s.gift_id where g.chain_gift_id = ${g.giftId.toString()}`)[0];
  expect(row?.link_secret_ct, "the scheduled send was not stored");
  return async (t) => {
    const mail = await until("the scheduled email", async () => (await mailbox()).find((m) => m.kind === "scheduled-send" && m.to === email), 240);
    expect((await now()) >= g.notBefore, "the email went out before the day");
    const frag = new RegExp(`/g/${g.giftId}#([0-9a-fA-F]{64})`).exec(mail.text);
    expect(frag && `0x${frag[1]!.toLowerCase()}` === g.link.toLowerCase(), "the emailed link does not open this gift");
    const gone = (await ctx.db`select link_secret_ct, sent_at from scheduled_sends s join gifts g on g.id = s.gift_id where g.chain_gift_id = ${g.giftId.toString()}`)[0];
    expect(gone.link_secret_ct === null && gone.sent_at, "the stored link secret was not deleted after sending");
    await keep(`0x${frag[1]}` as Hex, g.giftId, fresh(), t);
    await indexed(g.giftId, "CLAIMED");
    return `gift ${g.giftId}: emailed on its day (not before), stored secret deleted, claimed from the emailed link through the relayer`;
  };
});

if (want("F8")) await later("F8 chip-in: two contributions, finalised by a keeper", async (txs) => {
  const poolId = await poolIdOf(buyTok);
  const prep = await api<{ permit: Record<string, string | boolean> }>("pot.create", { organiser: SD.address, targets: [{ token: buyTok, weightBps: "10000", poolId }] });
  const link = generatePrivateKey();
  secrets.push(link.slice(2));
  const closeAt = BigInt((await now()) + 90);
  const guard = prep.permit.guardRequired ? guardSigner : ZERO; // a pot above the guard line is guarded (Backend 6)
  const rc = await send(SD, d.group, groupAbi, "createPot", [{ claimKey: privateKeyToAccount(link).address, closeAt, giftExpiry: BigInt(expiryMin * 5), guard }, [{ token: buyTok, weightBps: 10_000n, poolId }], bigs(prep.permit)], txs);
  const potId = parseEventLogs({ abi: groupAbi, logs: rc.logs, eventName: "PotCreated" })[0]!.args.potId;
  for (const c of [SD, C1]) {
    const cp = await api<{ entryPermit: Record<string, string>; permit2: { domain: unknown; types: unknown; primaryType: unknown; message: { permitted: { token: Address; amount: string }; nonce: string; deadline: string } } }>("pot.contributePrepare", { contributor: c.address, potId: potId.toString(), usdg: "15000000", senderProof: await senderProof(c) });
    const sig = await signTyped(c, cp.permit2);
    const m = cp.permit2.message;
    await send(c, d.group, groupAbi, "contribute", [potId, 15_000_000n, bigs(cp.entryPermit), { permitted: { token: m.permitted.token, amount: BigInt(m.permitted.amount) }, nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) }, sig], txs);
  }
  return async (t) => {
    const pot = await until(`pot ${potId} FINALIZED`, async () => {
      const [p] = await pub.readContract({ address: d.group, abi: groupAbi, functionName: "getPot", args: [potId] });
      return Number(p.state) === 2 ? p : null;
    }, 300);
    await keeperRun("pot-finalize", `pot:${potId}`);
    await indexed(pot.giftId, "OPEN", 120);
    const legs = await pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "giftLegs", args: [pot.giftId] });
    expect(legs[0]!.raw > 0n, "the pot's gift holds no stock");
    if (guard === ZERO) await keep(link, pot.giftId, fresh(), t);
    return `pot ${potId}: 2 contributors, 30 USDG, finalised by a keeper into gift ${pot.giftId} (${legs[0]!.raw} raw ${BUY}${guard === ZERO ? ", claimed through the relayer" : ", guarded as a pot above the guard line"})`;
  };
});

if (want("F9")) await later("F9 Monthly Stock, two periods run by the keepers", async (txs) => {
  const poolId = await poolIdOf(buyTok);
  const period = BigInt(await pub.readContract({ address: d.recurring, abi: recurringAbi, functionName: "planPeriodMin" }));
  const PERMIT2_APPROVE = [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "spender", type: "address" }, { name: "amount", type: "uint160" }, { name: "expiration", type: "uint48" }], outputs: [] }] as const;
  await send(SD, d.permit2, PERMIT2_APPROVE, "approve", [d.usdg, d.recurring, 100_000_000n, (await now()) + 86_400], txs);
  const email = `f9.recipient.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const prep = await api<{ permit: Record<string, string> }>("plan.create", { sender: SD.address, rotation: [buyTok], usdgPerPeriod: "20000000", arrivalEmail: email });
  // the total limit counts each period's fees too (RecurringGift._pull)
  const perFee = (await pub.readContract({ address: d.fees, abi: feesAbi, functionName: "flatFee", args: [SD.address, 20_000_000n] })) + (await pub.readContract({ address: d.fees, abi: feesAbi, functionName: "spreadFee", args: [SD.address, 20_000_000n] }));
  const planLink = generatePrivateKey();
  secrets.push(planLink.slice(2));
  const rc = await send(SD, d.recurring, recurringAbi, "createPlan", [{ claimKey: privateKeyToAccount(planLink).address, period, count: 2, usdgPerPeriod: 20_000_000n, totalLimit: 2n * (20_000_000n + perFee), giftExpiry: BigInt(expiryMin * 5), guard: ZERO }, [{ token: buyTok, poolId }], bigs(prep.permit)], txs);
  const planId = parseEventLogs({ abi: recurringAbi, logs: rc.logs, eventName: "PlanCreated" })[0]!.args.planId;
  const recipient = fresh();
  return async (t) => {
    const ran = await until("period 0 run by a keeper", async () => {
      const ev = await pub.getContractEvents({ address: d.recurring, abi: recurringAbi, eventName: "Ran", args: { planId }, fromBlock: rc.blockNumber });
      return ev.length ? ev : null;
    }, 180);
    const firstGift = ran[0]!.args.giftId!;
    await indexed(firstGift, "OPEN", 120);
    const { args, sig } = await voucher(planLink, { giftId: firstGift, recipient });
    const bindSig = await privateKeyToAccount(planLink).signTypedData({ domain: domain("RecurringGift", s.chainId, d.recurring), types: bindTypes, primaryType: "Bind", message: { planId, recipient } });
    const sub = await api<{ tx: Hex; bindTx?: Hex }>("claim.submit", { claim: args, linkSignature: sig, bind: { planId: planId.toString(), linkSignature: bindSig } });
    t.push(sub.tx);
    if (sub.bindTx) t.push(sub.bindTx);
    expect(sub.bindTx, "the first claim did not bind the recipient");
    const b1 = await bal(buyTok, recipient);
    const [plan] = await pub.readContract({ address: d.recurring, abi: recurringAbi, functionName: "getPlan", args: [planId] });
    expect(getAddress(plan.recipient) === getAddress(recipient), `the plan is not bound to the claimer (bound to ${plan.recipient})`);
    const ran1 = await until("period 1 run by a keeper", async () => {
      const ev = await pub.getContractEvents({ address: d.recurring, abi: recurringAbi, eventName: "Ran", args: { planId }, fromBlock: rc.blockNumber });
      const hit = ev.find((e) => e.args.period === 1n);
      if (hit) return hit;
      const pf = await pub.getContractEvents({ address: d.recurring, abi: recurringAbi, eventName: "PullFailed", args: { planId }, fromBlock: rc.blockNumber });
      const ok1 = await pub.readContract({ address: d.recurring, abi: recurringAbi, functionName: "succeededIn", args: [planId, 1n] });
      throw new Error(`Ran events for periods [${ev.map((e) => e.args.period).join(",")}], PullFailed for [${pf.map((e) => e.args.period).join(",")}], succeededIn(1)=${ok1}`);
    }, Number(period) + 240);
    expect(ran1.args.giftId === 0n, `period 1 became gift ${ran1.args.giftId} instead of going straight to the bound recipient`);
    expect((await bal(buyTok, recipient)) - b1 === ran1.args.raw, "the bound recipient did not receive period 1's stock");
    await until("the plan-arrival email", async () => (await mailCount("plan-arrival", email)) >= 1, 120);
    const runs = await ctx.db`select count(*)::int as n from keeper_runs where job = 'plan-run' and target like ${`plan:${planId}:%`} and ok`;
    return `plan ${planId} (period ${period} s): period 0 as gift ${firstGift}, claimed with bind through the relayer; period 1 straight to the bound recipient; ${runs[0].n} keeper plan runs; arrival email sent`;
  };
});

if (want("CARD-REFUND")) await later("keeper card-refund: an order still PENDING after the timeout", async (txs) => {
  const poolId = await poolIdOf(buyTok);
  await control("/supplier/next?mode=pending", "POST"); // the supplier answers "pending" and never sends the webhook
  const email = `refund.case.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const o = await api<{ orderId: string; permit: Record<string, string> }>("card.order", { recipient: W1.address, productId: EU, cardUsdg: "20000000", email, name: "Refund Case" }, { device: `dev-${randomBytes(3).toString("hex")}` });
  const rc = await send(W1, d.redeemer, redeemerAbi, "redeemFromAccount", [20_000_000n, [{ token: buyTok, raw: 10n ** 18n, poolId }], 10n ** 18n, 0n, bigs(o.permit)], txs);
  const orderId = parseEventLogs({ abi: redeemerAbi, logs: rc.logs, eventName: "OrderCreated" })[0]!.args.orderId;
  const timeout = Number(await pub.readContract({ address: d.redeemer, abi: redeemerAbi, functionName: "refundTimeout" }));
  const usdg0 = await bal(d.usdg, W1.address);
  return async () => {
    await until(`order ${orderId} REFUNDED by a keeper`, async () => Number((await pub.readContract({ address: d.redeemer, abi: redeemerAbi, functionName: "orders", args: [orderId] }))[1]) === 4, timeout + 240);
    await keeperRun("card-refund", `order:${orderId}`);
    const ord = await pub.readContract({ address: d.redeemer, abi: redeemerAbi, functionName: "orders", args: [orderId] });
    expect((await bal(d.usdg, W1.address)) - usdg0 === ord[3], "the refund is not the whole USDG held");
    return `order ${orderId}: supplier left it pending; refunded by a keeper after ${timeout} s, all USDG back to the holder, no fee`;
  };
});

if (want("F12")) await later("F12 queued conversion: cancel before release; a keeper executes after release with a fresh OrderPermit", async (txs) => {
  const poolId = await poolIdOf(buyTok);
  const start = await bal(buyTok, W2.address);
  const redeem = async (email: string) => {
    secrets.push(email);
    const o = await api<{ orderId: string; permit: { orderHash: Hex; recipient: Address; cardUsdg: string; validUntil: string; signature: Hex } }>("card.order", { recipient: W2.address, productId: EU, cardUsdg: "300000000", email, name: "Holder One" }, { device: `dev-${randomBytes(3).toString("hex")}` });
    const p = { orderHash: o.permit.orderHash, recipient: o.permit.recipient, cardUsdg: BigInt(o.permit.cardUsdg), validUntil: BigInt(o.permit.validUntil), signature: o.permit.signature };
    const rc = await send(W2, d.redeemer, redeemerAbi, "redeemFromAccount", [300_000_000n, [{ token: buyTok, raw: 5n * 10n ** 18n, poolId }], 5n * 10n ** 18n, 0n, p], txs);
    return { o, q: parseEventLogs({ abi: redeemerAbi, logs: rc.logs, eventName: "Queue" })[0]!.args.queueId };
  };
  const tag = randomBytes(3).toString("hex");
  const first = await redeem(`holder.one.${tag}@example.org`);
  const rowState = async (id: string) => (await ctx.db`select state from card_orders where id = ${id}`)[0]?.state as string | undefined;
  await until("the first order QUEUED", async () => (await rowState(first.o.orderId)) === "QUEUED", 90);
  const c = await api<{ to: Address }>("card.cancelQueued", { queueId: first.q.toString() });
  expect(getAddress(c.to) === d.redeemer, "cancelQueued does not point at the redeemer");
  await send(W2, d.redeemer, redeemerAbi, "cancelQueued", [first.q], txs);
  expect((await bal(buyTok, W2.address)) === start, "the stock did not come straight back on cancel");
  await until("the first order CANCELLED", async () => (await rowState(first.o.orderId)) === "CANCELLED", 90);
  const second = await redeem(`holder.two.${tag}@example.org`);
  const queueDelay = Number(await pub.readContract({ address: d.redeemer, abi: redeemerAbi, functionName: "queueDelay" }));
  return async () => {
    await until(`queue ${second.q} executed by a keeper`, async () => {
      const r = await ctx.db`select 1 from keeper_runs where job = 'queued-execute' and target = ${`queue:${second.q}`} and ok`;
      return r.length > 0;
    }, queueDelay + 340); // the deployed delay (auto 60 s, manual 5 min) plus keeper cycles
    await until("the queued order's card issued (FULFILLED)", async () => (await rowState(second.o.orderId)) === "FULFILLED", 180);
    return `queue ${first.q} cancelled by the holder (stock back at once); queue ${second.q} executed by a keeper after release, card issued by the mock supplier`;
  };
});

// ------------------------------------------------------------------ immediate flows

say("\n== flows");
if (want("F1")) await step("F1 send with USDG through gift.prepare; note sealed; indexed OPEN", async (txs) => {
  const email = `f1.sender.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const g = await usdgGift(SA, BUY, 25_000_000n, { txs });
  await indexed(g.giftId, "OPEN");
  const note = "Happy birthday from the whole team";
  const noteCt = encryptNote(g.link, note);
  const sig = await privateKeyToAccount(g.link).signMessage({ message: { raw: metaMessage(g.giftId, noteCt, "note", null) } });
  const csig = await SA.signMessage({ message: { raw: contactMessage(g.giftId, email, null) } });
  await api("gift.putMeta", { giftId: g.giftId.toString(), noteCt, design: "note", senderLabelCt: null, signature: sig, contacts: { senderEmail: email, guardEmail: null, signature: csig } });
  const prev = await api<{ meta: { noteCt: Hex } }>("claim.preview", { giftId: g.giftId.toString() });
  expect(decryptNote(g.link, prev.meta.noteCt) === note, "the note does not open with the link");
  const row = (await ctx.db`select note_ct from gift_meta m join gifts g on g.id = m.gift_id where g.chain_gift_id = ${g.giftId.toString()}`)[0];
  expect(!Buffer.from(row.note_ct).toString("utf8").includes("birthday"), "the note is stored in the clear");
  return `gift ${g.giftId}: 25 USDG of ${BUY}, OPEN in the API, note stored as ciphertext and opened with the link`;
});

if (want("F2")) await step("F2 send stock already held; claimed as stock through the relayer", async (txs) => {
  const g = await stockGift(SB, HELD, 2n * 10n ** 17n, txs);
  await indexed(g.giftId, "OPEN");
  const to = fresh();
  await keep(g.link, g.giftId, to, txs);
  expect((await bal(heldTok, to)) === 2n * 10n ** 17n, "the stock did not arrive");
  await indexed(g.giftId, "CLAIMED");
  return `gift ${g.giftId}: 0.2 ${HELD}, no swap, claimed to a fresh address through the relayer`;
});

if (want("F3")) await step("F3 claim keep to a passkey account through the relayer, then a sponsored user operation through the bundler", async (txs) => {
  expect(aa?.paymaster, "no paymaster on this chain");
  const pk = new SoftPasskey();
  const acct = await api<{ address: Address; owners: Hex[] }>("account.prepare", { x: pk.xHex, y: pk.yHex, credentialId: `cred-${randomBytes(4).toString("hex")}` });
  expect(!(await pub.getCode({ address: acct.address })), "the account exists before its first gift");
  const g = await usdgGift(SB, BUY, 40_000_000n, { txs });
  await indexed(g.giftId, "OPEN");
  await keep(g.link, g.giftId, acct.address, txs);
  await indexed(g.giftId, "CLAIMED");
  // sponsorship goes only to accounts with a recorded claim (sponsor-svc): wait for the indexer's claim row, as the
  // account page would before offering a sponsored action
  await until(`gift ${g.giftId}'s claim recorded`, async () => (await ctx.db`select 1 from claims c join gifts g on g.id = c.gift_id where g.chain_gift_id = ${g.giftId.toString()}`).length > 0, 120);
  const raw = await bal(buyTok, acct.address);
  expect(raw > 0n, "the stock did not reach the account");
  const to = fresh();
  const callData = encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [buyTok, 0n, encodeFunctionData({ abi: erc20TransferAbi, functionName: "transfer", args: [to, raw] })] });
  const initCode = `${aa!.accountFactory}${encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [acct.owners, 0n] }).slice(2)}` as Hex;
  const nonce = await pub.readContract({ address: aa!.entryPoint, abi: entryPointAbi, functionName: "getNonce", args: [acct.address, 0n] });
  const gasPrice = await pub.getGasPrice();
  const op: UserOp = { sender: acct.address, nonce, initCode, callData, callGasLimit: 300_000n, verificationGasLimit: 2_000_000n, preVerificationGas: 400_000n, maxFeePerGas: gasPrice * 3n + 1_000_000n, maxPriorityFeePerGas: 1_000_000n, paymasterAndData: "0x", signature: "0x" };
  const sp = await api<{ paymasterAndData: Hex; kinds: string[] }>("sponsor.sign", { userOp: op });
  expect(sp.kinds.join() === "transfer-out", `sponsor kinds ${sp.kinds.join()}`);
  op.paymasterAndData = sp.paymasterAndData;
  const opHash = await pub.readContract({ address: aa!.entryPoint, abi: entryPointAbi, functionName: "getUserOpHash", args: [op] });
  op.signature = pk.sign(opHash);
  const dep0 = await pub.readContract({ address: aa!.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa!.paymaster!] });
  const rpc = async <T>(method: string, params: unknown[]): Promise<T> => {
    const r = (await (await fetch(BUNDLER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as { result?: T; error?: { message: string } };
    if (r.error) throw new Error(`${method}: ${r.error.message}`);
    return r.result as T;
  };
  const hexOp = Object.fromEntries(Object.entries(op).map(([k, v]) => [k, typeof v === "bigint" ? `0x${v.toString(16)}` : v]));
  const sent = await rpc<Hex>("eth_sendUserOperation", [hexOp, aa!.entryPoint]);
  expect(sent.toLowerCase() === opHash.toLowerCase(), "the bundler answered another hash");
  const receipt = await until("the user operation receipt", () => rpc<{ success: boolean; receipt?: { transactionHash: Hex } } | null>("eth_getUserOperationReceipt", [opHash]), 180, 2_000);
  expect(receipt.success, "the user operation failed");
  if (receipt.receipt?.transactionHash) txs.push(receipt.receipt.transactionHash);
  expect((await bal(buyTok, to)) === raw, "the transfer out did not arrive");
  const dep1 = await pub.readContract({ address: aa!.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa!.paymaster!] });
  expect(dep1 < dep0, "the paymaster did not pay");
  return `gift ${g.giftId} claimed to passkey account ${acct.address} (counterfactual); one sponsored operation deployed it and moved the stock out; the paymaster paid ${dep0 - dep1} wei`;
});

if (want("F7")) await step("F7 cancel: back to the sender; claim after cancel fails; cancel after claim reverts", async (txs) => {
  const g = await usdgGift(SB, BUY, 20_000_000n, { txs });
  const before = await bal(buyTok, SB.address);
  await send(SB, d.escrow, escrowAbi, "cancel", [g.giftId], txs);
  expect((await bal(buyTok, SB.address)) > before, "the stock did not come back");
  let refused = false;
  await keep(g.link, g.giftId, fresh()).catch(() => (refused = true));
  expect(refused, "a claim after cancel went through");
  const g2 = await usdgGift(SB, BUY, 20_000_000n, { txs });
  await keep(g2.link, g2.giftId, fresh(), txs);
  let reverted = false;
  await send(SB, d.escrow, escrowAbi, "cancel", [g2.giftId]).catch(() => (reverted = true));
  expect(reverted, "a cancel after claim went through");
  await indexed(g.giftId, "CANCELLED");
  await indexed(g2.giftId, "CLAIMED");
  return `gift ${g.giftId} cancelled (stock back, later claim refused); gift ${g2.giftId} claimed, then its cancel reverted`;
});

/** F4 / F5 up to the claim: a USDG gift, a counterfactual passkey account, card.order, the voucher and claim.submit. */
async function cardClaim(usdg: bigint, card: bigint | "all", txs: string[]) {
  const email = `card.${randomBytes(3).toString("hex")}@example.org`;
  secrets.push(email);
  const g = await usdgGift(SC, BUY, usdg, { txs });
  await indexed(g.giftId, "OPEN");
  const pk = new SoftPasskey();
  const acct = await api<{ address: Address }>("account.prepare", { x: pk.xHex, y: pk.yHex, credentialId: `cred-${randomBytes(4).toString("hex")}` });
  const prev = await api<{ valueUsdg: string; spendAvailable: boolean }>("claim.preview", { giftId: g.giftId.toString() });
  expect(prev.spendAvailable, "spend is not available");
  const ord = await api<{ orderId: string; orderHash: Hex; permit: Record<string, unknown> }>("card.order", { recipient: acct.address, productId: EU, cardUsdg: card === "all" ? "all" : card.toString(), estimateUsdg: prev.valueUsdg, email, name: "Ana Example" }, { device: `dev-${randomBytes(3).toString("hex")}` });
  const legs = await pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "giftLegs", args: [g.giftId] });
  const { args, sig } = await voucher(g.link, { giftId: g.giftId, recipient: acct.address, cardUsdg: card === "all" ? SPEND_ALL : card, orderHash: ord.orderHash, sellOrder: [0n], sellPools: [await poolIdOf(buyTok)], sellLimit: card === "all" ? 0n : legs[0]!.raw, fallbackKeep: true });
  const r = await api<{ tx: Hex }>("claim.submit", { claim: args, linkSignature: sig, orderPermit: ord.permit });
  txs.push(r.tx);
  return { g, acct: acct.address, ord };
}
const orderRow = async (id: string) => (await ctx.db`select state from card_orders where id = ${id}`)[0]?.state as string | undefined;

if (want("F4")) await step("F4 spend everything on a card (mock supplier): order, issue, fulfil", async (txs) => {
  const set0 = await bal(d.usdg, d.settlement);
  const { ord, acct, g } = await cardClaim(60_000_000n, "all", txs);
  await until("the card issued and the order FULFILLED", async () => (await orderRow(ord.orderId)) === "FULFILLED", 180);
  // this order's cards only: the timed flows issue cards of their own at the same time
  const cards = await control<number>(`/supplier/emailed?order=${encodeURIComponent(ord.orderId)}`);
  expect(cards === 1, `the supplier sent ${cards} cards for this order, not exactly one`);
  expect((await bal(buyTok, acct)) === 0n, "stock left in the account after spend-everything");
  expect((await bal(d.usdg, d.settlement)) > set0, "nothing reached the settlement wallet");
  const st = await api<{ state: string }>("card.status", { orderId: ord.orderId });
  return `gift ${g.giftId}: all sold, order ${ord.orderId} ${st.state}, one card emailed by the mock supplier, USDG released to settlement`;
});

if (want("F5")) await step("F5 split: a fixed card amount; the rest stays as stock in the account", async (txs) => {
  const { ord, acct, g } = await cardClaim(60_000_000n, 20_000_000n, txs);
  expect((await bal(buyTok, acct)) > 0n, "no stock left in the account");
  await until("the order FULFILLED", async () => (await orderRow(ord.orderId)) === "FULFILLED", 180);
  return `gift ${g.giftId}: 20 USDG card issued, the unsold stock landed in the account in the same transaction`;
});

if (want("F11")) await step("F11 corporate action: scheduled multiplier on mock SPY, pause flag on mock QQQ", async (txs) => {
  const spy = token("SPY");
  const qqq = token("QQQ");
  const STATUS = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];
  const status = async (tk: Address) => STATUS[Number(await pub.readContract({ address: d.registry, abi: registryAbi, functionName: "status", args: [tk] }))];
  expect((await status(spy)) === "ACTIVE", `SPY is ${await status(spy)} before the test`);
  const expMax = Number(await pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "expiryMax" }));
  const g = await usdgGift(SC, "SPY", 20_000_000n, { expiryS: expMax - 60, txs });
  await indexed(g.giftId, "OPEN");
  const window = Number(await pub.readContract({ address: d.router, abi: routerAbi, functionName: "multiplierWindow" }));
  const eff = (await now()) + window + 60;
  // twice the multiplier in effect now (an earlier run may have left SPY at 2x already)
  const curMult = await pub.readContract({ address: spy, abi: mockStockTokenAbi, functionName: "uiMultiplier" });
  await send(deployer, spy, mockStockTokenAbi, "updateMultiplier", [2n * curMult, BigInt(eff)], txs);
  await until("SPY BUY_PAUSED by the indexer's guardian", async () => (await status(spy)) === "BUY_PAUSED", 120);
  const before = await api<{ legs: { raw: string; uiAmount: string }[] }>("claim.preview", { giftId: g.giftId.toString() });
  let refused = false;
  await api("gift.prepare", { sender: SC.address, senderProof: await senderProof(SC), claimKey: fresh(), notBefore: "0", expiry: String((await now()) + expiryMin * 2), usdgLegs: [{ token: spy, usdg: "20000000", minRawOut: "0", poolId: await poolIdOf(spy) }] }).catch(() => (refused = true));
  expect(refused, "a new SPY gift was allowed while BUY_PAUSED");
  await until("the multiplier in effect", async () => (await now()) > eff, window + 180, 5_000);
  const after = await api<{ legs: { raw: string; uiAmount: string }[] }>("claim.preview", { giftId: g.giftId.toString() });
  expect(after.legs[0]!.raw === before.legs[0]!.raw, "raw changed");
  expect(BigInt(after.legs[0]!.uiAmount) === 2n * BigInt(before.legs[0]!.uiAmount), "the shown amount did not double");
  await keep(g.link, g.giftId, fresh(), txs);
  // the issuer's pause flag on QQQ: the indexer tightens and the alert fires
  await send(deployer, qqq, mockStockTokenAbi, "setOraclePaused", [true], txs);
  await until("QQQ BUY_PAUSED", async () => (await status(qqq)) === "BUY_PAUSED", 120);
  await until("the pause-flag alert", async () => (await control<{ key: string }[]>("/alerts")).some((a) => a.key === `pauseflag:${qqq}`), 60);
  await send(deployer, qqq, mockStockTokenAbi, "setOraclePaused", [false], txs);
  return `SPY: multiplier 2x announced, BUY_PAUSED at once, new SPY gifts refused, gift ${g.giftId} shows raw unchanged and twice the units after, Keep worked; QQQ pause flag: BUY_PAUSED and the alert fired`;
});

// ------------------------------------------------------------------ wait for the timed flows

say("\n== waiting for the timed flows (keepers, notifier, release times)");
await Promise.all(background);

// ------------------------------------------------------------------ every keeper job and alert, against the live chain

say("\n== keeper jobs and alerts");
await step("keeper jobs: each job's runs on the live chain, by keeper", async () => {
  const rows = await ctx.db`select job, ok, count(*)::int as n from keeper_runs group by job, ok order by job`;
  const okJobs = new Set(rows.filter((r: { ok: boolean }) => r.ok).map((r: { job: string }) => r.job));
  // burn waits until the timelock gives the Burner a $GFTV/USDG pool (Burner.setSettings); until then the USDG stays
  // there by design, and the burn job is covered on the local chain, which has a pool (LocalBurnPool.s.sol)
  const burnPool = await pub.readContract({ address: d.burner, abi: [{ type: "function", name: "pool", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" }] as const, functionName: "pool" });
  const burnWaits = burnPool === ZERO;
  const needed = ["expiry-refund", "pot-finalize", "plan-run", "fee-distribute", ...(burnWaits ? [] : ["burn"]), ...(spendOn ? ["card-refund", "queued-execute"] : [])];
  const missing = needed.filter((j) => !okJobs.has(j));
  writeFileSync(join(EVID, "keeper-runs.json"), JSON.stringify(rows, null, 2));
  expect(missing.length === 0, `no successful run yet for: ${missing.join(", ")}`);
  return `successful runs for ${needed.join(", ")}; pending-buy needs the market to close and open (next close Friday 21:00 UTC) and is covered on the local chain${burnWaits ? "; burn waits for the $GFTV pool (none set on this chain: the USDG stays in the Burner by design) and is covered on the local chain" : ""}`;
});
await step("keepers: both alive (heartbeats), and a missing heartbeat pages", async () => {
  expect((await Keeper.watchdog(ctx, ["keeper-a", "keeper-b"])).length === 0, `late heartbeat: ${(await Keeper.watchdog(ctx, ["keeper-a", "keeper-b"])).join(", ")}`);
  const late = await Keeper.watchdog(ctx, ["keeper-a", "keeper-b"], Date.now() + 11 * 60_000);
  expect(late.length === 2 && mem.sent.filter((a) => a.key.startsWith("heartbeat:") && a.severity === "page").length === 2, "the 10-minute heartbeat alarm did not page for both");
  return "keeper-a and keeper-b heartbeats fresh; 11 minutes without one pages for each";
});
await step("balance alerts at 30% and 10% (keeper-b gas, paymaster deposit), read from the live chain", async () => {
  const book = net === "local" ? null : addressBook(net);
  const kb = book?.get("giftavo-keeper-b") ?? (await import("../../src/lib/keys.ts")).localAccount("keeper-b" as Role).address;
  const b = await pub.getBalance({ address: kb });
  const mk = (target: bigint, pm: bigint) => new Keeper(ctx, "keeper-a", sender(tester), null, { minDistributeUsdg: 1n, balances: standardBalances(ctx, [{ name: "keeper-b", address: kb, targetWei: target }], pm) });
  const dep = aa?.paymaster ? await pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster] }) : 0n;
  // fresh every run, as the heartbeat check: at 100% of target the keeper clears both alerts (as after a top-up), so a
  // run within an hour of the last one (an alert is not repeated within the hour unless it gets worse) still sees them
  const count = (key: string, sev: string) => mem.sent.filter((a) => a.key === key && a.severity === sev).length;
  const GAS = "balance:keeper-b gas";
  const PM = "balance:paymaster deposit";
  await mk(b, dep).balances();
  const [g0, p0] = [count(GAS, "low"), count(PM, "low")];
  await mk(b * 4n, dep * 4n).balances();
  expect(count(GAS, "low") === g0 + 1, "no low alert at 25%");
  expect(!aa?.paymaster || count(PM, "low") === p0 + 1, "no paymaster alert at 25%");
  await mk(b * 4n, dep * 4n).balances(); // the same level again within the hour: not repeated
  expect(count(GAS, "low") === g0 + 1, "the low alert repeated within the hour");
  await mk(b * 20n, dep * 20n).balances();
  expect(count(GAS, "critical") >= 1 && mem.sent[mem.sent.length - 1]?.severity === "critical", "no critical alert at 5%");
  return `keeper-b gas ${b} wei: cleared at target, low at a target 4x that (once, not repeated), critical at 20x; paymaster deposit ${dep} wei: cleared, then low at 4x`;
});
if (spendOn) await step("supplier float alert (the stack's card loop)", async () => {
  await control("/supplier/float?v=20000000000", "POST"); // 20,000 of the 100,000 USDG target
  await until("the float alert", async () => (await control<{ key: string; severity: string }[]>("/alerts")).some((a) => a.key === "balance:supplier float"), 60);
  await control("/supplier/float?v=50000000000", "POST");
  return "float at 20% of target: the low alert fired in the running stack";
});
await step("no link secret, key or email in any service log", async () => {
  // the Mac stack has one log; the server package one per service (/var/log/giftavo), keeper-b's among them
  const info = await control<{ logFile: string; logFiles?: string[] }>("/info");
  const logs = info.logFiles?.length ? [...info.logFiles] : [info.logFile];
  const kbLog = join(EVID, "keeper-b.log");
  const kbHost = process.env.KEEPER_B_HOST;
  if (net === "testnet" && kbHost && !logs.some((f) => f.endsWith("keeper-b.log"))) {
    const r = spawnSync("bash", ["-c", `ssh -o BatchMode=yes ${kbHost} 'cat ~/.giftavo/keeper-b.log 2>/dev/null' > "$0"`, kbLog]);
    if (r.status === 0 && existsSync(kbLog)) logs.push(kbLog);
  }
  for (const f of logs) {
    const text = readFileSync(f, "utf8").toLowerCase();
    for (const x of secrets) expect(!text.includes(x.toLowerCase()), `a test secret or email is in ${f}`);
    copyFileSync(f, join(EVID, info.logFiles?.length ? f.split("/").pop()! : f.endsWith("keeper-b.log") ? "keeper-b.log" : "stack.log"));
  }
  return `${logs.length} logs scanned for ${secrets.length} secrets (test link secrets, emails, any private RPC key): none found; copied to the evidence folder`;
});

// ------------------------------------------------------------------ report

const ethLeft: Record<string, string> = {};
if (net === "testnet") {
  for (const [n, a] of addressBook("testnet")) ethLeft[n] = (Number(await pub.getBalance({ address: a })) / 1e18).toFixed(6);
  if (aa?.paymaster) ethLeft["paymaster deposit"] = (Number(await pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster] })) / 1e18).toFixed(6);
}
const ok = results.filter((r) => r.ok).length;
writeFileSync(join(EVID, "results.json"), JSON.stringify({ network: net, chainId: s.chainId, registry: d.registry, commit, at: new Date().toISOString(), passed: ok, total: results.length, results, provenEarlier: Object.fromEntries(provenBefore), ethLeft }, null, 2));
const lines = results.map((r) => `${r.ok ? "PASS" : "FAIL"}  ${r.flow}: ${r.detail}${r.txs.length ? ` [${r.txs.length} tx]` : ""}`);
writeFileSync(join(EVID, "flows.txt"), lines.join("\n") + "\n");
say(`\n${ok} of ${results.length} passed${provenBefore.size ? ` (plus ${provenBefore.size} flows proven in earlier runs: ${[...provenBefore.keys()].join(", ")})` : ""}. Evidence: ${EVID}`);
if (Object.keys(ethLeft).length) say(`test ETH left: ${Object.entries(ethLeft).map(([k, v]) => `${k.replace("giftavo-", "")} ${v}`).join(", ")}`);
await ctx.close();
process.exit(ok === results.length ? 0 : 1);
