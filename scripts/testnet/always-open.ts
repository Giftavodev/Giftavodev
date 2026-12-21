/**
 * Testnet "always open" (owner rule N-009, SPEC_NOTES N-031) for a deployment made before the calendar became a deploy
 * setting, and the mock price feeds kept fresh so the market is open in fact, not only on the calendar.
 *
 *   1. one admin batch through the timelock (admin-timelock.ts; giftavo-admin-1 and giftavo-admin-2 at hidden prompts):
 *      registry.setCalendar(token, every hour of the week, no closures) for each token not yet always open, and
 *      registry.setStatus(token, ACTIVE) for each token a guardian left BUY_PAUSED (flow F14 does that on purpose);
 *      skipped when there is nothing to change;
 *   2. --keep-feeds-fresh: opens giftavo-deployer (the owner of the mock feeds) and re-stamps each mock feed with its own
 *      last answer and the current time, now and then every 20 minutes (inside the 4,500 s live window), until Ctrl-C.
 *      The price itself never moves. Only the feeds in the deployment record, only ones that call themselves "(mock)"
 *      and that giftavo-deployer owns.
 *
 *   3. --service (the giftavo-feeds unit on the server, testnet 46630 only): the feeds part alone, unattended. No admin
 *      batch and no prompt: giftavo-deployer's password comes from the unit's credential (giftavo-unlock). Every 5
 *      minutes it reads each feed's age and re-stamps once the oldest is 20 minutes old; a feed older than 45 minutes,
 *      a failed re-stamp or a calendar that is no longer always open alerts Alert Test (key feeds-stale), and the
 *      CLEARED line follows when it is fresh again.
 * Mainnet: refused (real feeds, the spec calendar; DeployMainnet.s.sol refuses any other calendar).
 *   Mac terminal: GIFTAVO_NETWORK=testnet bun scripts/testnet/always-open.ts --keep-feeds-fresh
 * Rehearsal on a fork of the live testnet, no key (anvil fork, chain id 46630, 127.0.0.1:9793):
 *   GIFTAVO_NETWORK=testnet GIFTAVO_RPC=http://127.0.0.1:9793 bun scripts/testnet/always-open.ts --impersonate --once
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createWalletClient, encodeFunctionData, getAddress, http, toHex, type Address, type Hex } from "viem";
import { GIFTAVO_HOME } from "../../src/lib/config.ts";
import { addressBook, openKey } from "../../src/lib/keys.ts";
import { rpcTransport } from "../../src/lib/rpc.ts";
import { registryAbi } from "../../packages/abi/generated.ts";
import { adminContext, adminTimelockBatch } from "./admin-timelock.ts";
import Redis from "ioredis";
import { Alerts, logSink } from "../../src/lib/alerts.ts";
import { addressLabels } from "../../src/lib/ctx.ts";
import { deploymentTag } from "../../src/lib/config.ts";
import { alertOrigin, telegramSinkFor } from "../../src/lib/telegram.ts";

export const ALWAYS_OPEN = (1n << 168n) - 1n; // DeploySettings.ALWAYS_OPEN
const FRESH_EVERY_MS = 20 * 60_000;
const STATUS = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];
const FEED_ABI = [
  { type: "function", name: "owner", inputs: [], outputs: [{ type: "address" }], stateMutability: "view" },
  { type: "function", name: "description", inputs: [], outputs: [{ type: "string" }], stateMutability: "view" },
  { type: "function", name: "latestRoundData", inputs: [], outputs: [{ type: "uint80" }, { type: "int256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint80" }], stateMutability: "view" },
  { type: "function", name: "set", inputs: [{ type: "int256" }, { type: "uint256" }, { type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
] as const;

const SERVICE = process.argv.includes("--service");
const x = adminContext();
const { net, impersonate, s, d, chain, pub } = x;
if (s.chainId !== 46630 && net !== "local") throw new Error(`test chains only (chain ${s.chainId})`);
if (SERVICE && (s.chainId !== 46630 || net !== "testnet" || impersonate)) throw new Error(`--service runs on testnet 46630 only (chain ${s.chainId}, network ${net}): refused`);
const tickers = d.tokens.map((t, i) => d.tickers?.[i] ?? t);
const name = (t: string) => tickers[(d.tokens as string[]).indexOf(t)]!;

// ---- 1. the calendar and the statuses
const read = async () => {
  const out: Record<string, { status: string; openHours: bigint; closures: number }> = {};
  for (const t of d.tokens as Address[]) {
    const [st, cfg, cl] = await Promise.all([
      pub.readContract({ address: d.registry, abi: registryAbi, functionName: "status", args: [t] }),
      pub.readContract({ address: d.registry, abi: registryAbi, functionName: "config", args: [t] }),
      pub.readContract({ address: d.registry, abi: registryAbi, functionName: "closures", args: [t] }),
    ]);
    out[name(t)] = { status: STATUS[Number(st)]!, openHours: (cfg as { openHours: bigint }).openHours, closures: (cl as unknown[]).length };
  }
  return out;
};
const show = (r: Awaited<ReturnType<typeof read>>) =>
  Object.entries(r).map(([k, v]) => `${k} ${v.status}, ${v.openHours === ALWAYS_OPEN && v.closures === 0 ? "always open" : "spec calendar"}`).join("; ");
const before = await read();
console.log(`now: ${show(before)}`);
const targets: Address[] = [];
const payloads: Hex[] = [];
for (const t of d.tokens as Address[]) {
  const b = before[name(t)]!;
  if (b.openHours !== ALWAYS_OPEN || b.closures !== 0) {
    targets.push(getAddress(d.registry));
    payloads.push(encodeFunctionData({ abi: registryAbi, functionName: "setCalendar", args: [t, ALWAYS_OPEN, []] }));
  }
  if (b.status === "BUY_PAUSED") {
    targets.push(getAddress(d.registry));
    payloads.push(encodeFunctionData({ abi: registryAbi, functionName: "setStatus", args: [t, 1] }));
  }
}
if (payloads.length === 0) console.log("calendar and statuses already in place: no admin batch needed");
else if (SERVICE) console.log(`not always open or a token paused (${payloads.length} calls needed): the service never runs the admin batch; alerting`);
else {
  console.log(`admin batch: ${payloads.length} calls (always-open calendar, BUY_PAUSED tokens back to ACTIVE)`);
  const run = await adminTimelockBatch(x, { targets, payloads, label: "testnet always open" });
  const after = await read();
  console.log(`after: ${show(after)}`);
  const commit = execSync("git rev-parse --short HEAD", { cwd: join(import.meta.dir, "../..") }).toString().trim();
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const label = impersonate ? `fork${s.chainId}` : net === "local" ? "local" : String(s.chainId);
  const dir = join(GIFTAVO_HOME, "evidence", `${label}-${day}-${commit}-always-open`);
  mkdirSync(dir, { recursive: true });
  const big = (_k: string, v: unknown) => (typeof v === "bigint" ? v.toString() : v);
  writeFileSync(join(dir, `always-open-${Date.now()}.json`), JSON.stringify({ why: "SPEC_NOTES N-031: testnet always open (owner rule N-009)", chainId: s.chainId, rehearsal: impersonate, at: new Date().toISOString(), ...run, before, after }, big, 2));
  const bad = Object.entries(after).filter(([, v]) => v.status !== "ACTIVE" || v.openHours !== ALWAYS_OPEN || v.closures !== 0);
  if (bad.length) throw new Error(`not in place: ${bad.map(([k]) => k).join(", ")}`);
  console.log(`calendar always open and every token ACTIVE. Evidence: ${dir}`);
}

// ---- 2. the mock feeds kept fresh
if (!SERVICE && !process.argv.includes("--keep-feeds-fresh") && !process.argv.includes("--once")) process.exit(0);
const feeds = (d as unknown as { feeds: Address[] }).feeds ?? [];
if (feeds.length === 0) throw new Error("the deployment record lists no feeds");
let send: (to: Address, data: Hex) => Promise<Hex>;
let me: Address;
if (impersonate) {
  me = getAddress(addressBook("testnet").get("giftavo-deployer")!);
  await pub.request({ method: "anvil_impersonateAccount" as never, params: [me] as never });
  await pub.request({ method: "anvil_setBalance" as never, params: [me, toHex(10n ** 22n)] as never });
  const w = createWalletClient({ chain: chain.chain, transport: http(s.rpc) });
  send = (to, data) => w.sendTransaction({ account: me, to, data, chain: chain.chain });
} else {
  const acct = await openKey(net, "deployer");
  me = acct.address;
  const w = createWalletClient({ account: acct, chain: chain.chain, transport: rpcTransport(s.rpc, s.chainId) });
  send = (to, data) => w.sendTransaction({ account: acct, to, data, chain: chain.chain });
}
for (const [i, f] of feeds.entries()) {
  const [owner, desc] = await Promise.all([pub.readContract({ address: f, abi: FEED_ABI, functionName: "owner" }), pub.readContract({ address: f, abi: FEED_ABI, functionName: "description" })]);
  if (!desc.endsWith("(mock)")) throw new Error(`feed ${i} (${desc}) is not a mock feed: refused`);
  if (getAddress(owner) !== getAddress(me)) throw new Error(`feed ${desc} is owned by ${owner}, not giftavo-deployer`);
}
const freshen = async () => {
  const now = Number((await pub.getBlock()).timestamp);
  for (const f of feeds) {
    const [desc, r] = await Promise.all([pub.readContract({ address: f, abi: FEED_ABI, functionName: "description" }), pub.readContract({ address: f, abi: FEED_ABI, functionName: "latestRoundData" })]);
    const h = await send(f, encodeFunctionData({ abi: FEED_ABI, functionName: "set", args: [r[1], BigInt(now), BigInt(now)] }));
    const rc = await pub.waitForTransactionReceipt({ hash: h, timeout: 120_000 });
    if (rc.status !== "success") throw new Error(`${desc}: re-stamp reverted (${h})`);
  }
  console.log(`${new Date().toISOString().slice(11, 19)} mock feeds re-stamped (price unchanged, age 0)`);
};
if (SERVICE) await service();
await freshen();
if (process.argv.includes("--once")) process.exit(0);
console.log("keeping the mock feeds fresh every 20 minutes; leave this terminal open, Ctrl-C to stop");
for (;;) {
  await new Promise((r) => setTimeout(r, FRESH_EVERY_MS));
  await freshen().catch((e: Error) => console.log(`re-stamp failed, retried in 20 minutes: ${e.message.split("\n")[0]}`));
}

/** --service: unattended on the server (testnet only), with alerts to the Alert Test group. */
async function service(): Promise<never> {
  const CHECK_MS = 5 * 60_000, STAMP_AT_S = 20 * 60, STALE_S = 45 * 60;
  const redis = new Redis(s.redisUrl, { db: s.redisDb, maxRetriesPerRequest: null });
  const kp = `giftavo:${s.chainId}:${deploymentTag(s.deployment)}:`;
  const tg = telegramSinkFor(redis, kp, addressLabels(s.deployment), alertOrigin(s.chainId));
  const alerts = new Alerts(redis, `${kp}feeds:`, [logSink(), ...(tg ? [tg] : [])]);
  console.log(`service: checking every 5 minutes, re-stamping at 20 minutes, alerting at 45 (Telegram ${tg ? "on" : "off"})`);
  for (;;) {
    let problem = "";
    let oldest = -1;
    try {
      const now = Number((await pub.getBlock()).timestamp);
      const ages = await Promise.all(feeds.map(async (f) => now - Number((await pub.readContract({ address: f, abi: FEED_ABI, functionName: "latestRoundData" }))[3])));
      if (Math.max(...ages) >= STAMP_AT_S) await freshen().catch((e: Error) => { problem = `re-stamp failed: ${e.message.split("\n")[0]}`; });
      const after = Number((await pub.getBlock()).timestamp);
      oldest = Math.max(...(await Promise.all(feeds.map(async (f) => after - Number((await pub.readContract({ address: f, abi: FEED_ABI, functionName: "latestRoundData" }))[3])))));
      if (oldest > STALE_S) problem ||= `the oldest mock feed is ${Math.round(oldest / 60)} minutes old`;
      const cal = await read();
      const closed = Object.entries(cal).filter(([, v]) => v.status !== "ACTIVE" || v.openHours !== ALWAYS_OPEN || v.closures !== 0).map(([k]) => k);
      if (closed.length) problem ||= `not always open or paused: ${closed.join(", ")}`;
    } catch (e) {
      problem = `feeds could not be read: ${(e as Error).message.split("\n")[0]}`;
    }
    console.log(`${new Date().toISOString().slice(11, 19)} check: ${problem || `feeds fresh (oldest ${Math.round(oldest / 60)} min), market always open`}`);
    if (problem) {
      await alerts.raise({ key: "feeds-stale", severity: "page", text: `testnet mock price feeds: ${problem}. Prices turn HELD after 75 minutes and STALE later; new gifts stop.`, todo: "Check giftavo-feeds on the server: sudo tail -n 30 /var/log/giftavo/feeds.log" });
    } else await alerts.clear("feeds-stale");
    await new Promise((r) => setTimeout(r, CHECK_MS));
  }
}
