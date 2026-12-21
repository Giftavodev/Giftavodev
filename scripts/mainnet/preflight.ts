#!/usr/bin/env bun
/**
 * Mainnet preflight (read only): checks every mainnet prerequisite and prints a checklist. No key, no password, no
 * transaction: it only reads the chain (public RPC, or GIFTAVO_RPC_4663 from .env), the committed files and the
 * address books. Terminal 2 (the Mac):
 *   bun scripts/mainnet/preflight.ts [--settings <file>] [--teambot <settings.json>]
 *     --settings  a settings file to check by name (GIFTAVO_DOMAIN, EMAIL_PROVIDER, CARD_SPEND); default: this shell
 *     --teambot   the Telegram settings to check; default GIFTAVO_HOME/teambot/settings.json
 * Marks: ok = ready; owner = waiting on the owner; wait = waiting on time or a later step; FAIL = wrong, fix first.
 * Exit 0 when everything is ok, 2 when items wait, 1 on any FAIL.
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createPublicClient, formatEther, getAddress, keccak256, parseAbi, toBytes, type Address, type Hex, type PublicClient } from "viem";
import { ACCOUNT_FACTORY_CANDIDATES, ENTRY_POINTS, FEEDS, MAINNET, P256_PRECOMPILE, SEQUENCER_UPTIME_FEED, SPEC_ADDRESSES } from "../../packages/config/chains.ts";
import { GIFTAVO_HOME } from "../../src/lib/config.ts";
import { rpcTransport } from "../../src/lib/rpc.ts";
import type { ChainFacts } from "../m0/lib.ts";
import { problems as m0Problems } from "../m0/required.ts";
import {
  ALL_MAINNET_ROLES, checkBook, checkSettings, DEPLOY_ADDRESS_INPUTS, DEPLOY_CONTRACT_INPUTS, DEPLOY_NUMBER_INPUTS, DEPLOY_OPTIONAL_CONTRACT_INPUTS, fundsNeeded, parseBook,
  summary, T4_LIMIT_BPS, T4_SIZES_USDG, TICKERS, v3ImpactBps, type GasPlan, type Line,
  checkDeployerOwnsNothing, checkSafe, MAINNET_SAFES, parseSafes,
} from "./preflight-lib.ts";

const ROOT = resolve(import.meta.dir, "../..");
const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const lines: Line[] = [];
const add = (section: string, mark: Line["mark"], text: string) => lines.push({ section, mark, text });

// ---- the chain (read only)
const pub = createPublicClient({ transport: rpcTransport(MAINNET.rpc, MAINNET.id, { timeout: 30_000 }) }) as PublicClient;
const chainId = await pub.getChainId();
if (chainId !== MAINNET.id) {
  console.log(`the RPC answers chain ${chainId}, not mainnet ${MAINNET.id}: stopped, nothing checked`);
  process.exit(1);
}
const block = await pub.getBlockNumber();
const gasPrice = await pub.getGasPrice();
const hasCode = async (a: Address) => ((await pub.getCode({ address: a })) ?? "0x").length > 2;

// ---- 1. M0 chain facts
{
  const s = "M0 chain facts";
  const file = join(ROOT, "chain-facts.json");
  if (!existsSync(file)) add(s, "FAIL", "chain-facts.json is missing: bun scripts/m0/run.ts");
  else {
    const facts = JSON.parse(readFileSync(file, "utf8")) as ChainFacts;
    const p = m0Problems(facts);
    if (p.length) add(s, "FAIL", `${p.length} problem(s) in chain-facts.json (bun scripts/m0/check.ts)`);
    const rows = facts.rows.filter((r) => r.chainId === MAINNET.id);
    const by = (st: string) => rows.filter((r) => r.status === st);
    add(s, "ok", `${rows.length} mainnet rows, ${by("VERIFIED").length} verified, ${by("REPLACED").length} replaced by the chain's real value (generated ${facts.generatedAt.slice(0, 10)})`);
    for (const r of by("PENDING")) add(s, "wait", `${r.id}: ${r.value}${r.readyBy ? ` (ready by ${r.readyBy})` : ""}`);
    for (const r of by("UNVERIFIED")) add(s, "wait", `${r.id}: ${String(r.value).slice(0, 110)}`);
  }
}

// ---- 2. Feeds and the sequencer uptime feed
const FEED_ABI = parseAbi(["function decimals() view returns (uint8)", "function latestRoundData() view returns (uint80, int256, uint256, uint256, uint80)", "function description() view returns (string)"]);
{
  const s = "price feeds";
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (const t of TICKERS) {
    const f = FEEDS[t];
    try {
      const [dec, rd] = await Promise.all([pub.readContract({ address: f, abi: FEED_ABI, functionName: "decimals" }), pub.readContract({ address: f, abi: FEED_ABI, functionName: "latestRoundData" })]);
      const ageH = Number(now - rd[3]) / 3600;
      if (dec !== 8) add(s, "FAIL", `${t} feed ${short(f)}: ${dec} decimals, the deploy expects 8`);
      else if (rd[1] <= 0n) add(s, "FAIL", `${t} feed ${short(f)}: answer ${rd[1]}`);
      else add(s, "ok", `${t} feed ${short(f)}: 8 decimals, last answer ${ageH.toFixed(1)} h old (heartbeat 24 h; weekends pause, M0 T2)`);
    } catch {
      add(s, "FAIL", `${t} feed ${short(f)} does not answer`);
    }
  }
  if (SEQUENCER_UPTIME_FEED) add(s, (await hasCode(SEQUENCER_UPTIME_FEED)) ? "ok" : "FAIL", `sequencer uptime feed ${short(SEQUENCER_UPTIME_FEED)}`);
  else add(s, "ok", "sequencer uptime feed: none published for Robinhood Chain; SEQUENCER_FEED stays unset and router guard 2 is skipped (N-018). When one is published: runbook 9");
}

// ---- 3. Token registry and the stock tokens
const TOKEN_ABI = parseAbi(["function symbol() view returns (string)", "function oraclePaused() view returns (bool)", "function paused() view returns (bool)"]);
const tokenAddr = new Map<string, Address>();
{
  const s = "stock tokens";
  const facts = existsSync(join(ROOT, "chain-facts.json")) ? (JSON.parse(readFileSync(join(ROOT, "chain-facts.json"), "utf8")) as ChainFacts) : null;
  for (const t of TICKERS) {
    const row = facts?.rows.find((r) => r.id === `T1.4663.token.${t}`);
    const a = row && /^0x[0-9a-fA-F]{40}$/.test(String(row.value)) ? getAddress(String(row.value)) : null;
    if (!a) {
      add(s, "FAIL", `${t}: no token address in chain-facts.json`);
      continue;
    }
    tokenAddr.set(t, a);
    try {
      const [paused, oPaused] = await Promise.all([
        pub.readContract({ address: a, abi: TOKEN_ABI, functionName: "paused" }).catch(() => null),
        pub.readContract({ address: a, abi: TOKEN_ABI, functionName: "oraclePaused" }).catch(() => null),
      ]);
      const why = [paused ? "the token is paused" : "", oPaused ? "its oracle is paused" : ""].filter(Boolean).join(", ");
      add(s, why ? "wait" : "ok", `${t} ${short(a)}${why ? `: ${why}` : ": live, not paused"}`);
    } catch {
      add(s, "FAIL", `${t} ${short(a)} does not answer`);
    }
  }
}

// ---- 4. Uniswap pools and depth (T4: a direct USDG pool with impact under 1% at $1,000)
const V3F_ABI = parseAbi(["function getPool(address, address, uint24) view returns (address)"]);
const POOL_ABI = parseAbi(["function slot0() view returns (uint160, int24, uint16, uint16, uint16, uint8, bool)", "function liquidity() view returns (uint128)", "function token0() view returns (address)", "function fee() view returns (uint24)"]);
{
  const s = "pools (T4)";
  const usdg = getAddress(SPEC_ADDRESSES.usdg);
  for (const [t, token] of tokenAddr) {
    const found: { pool: Address; fee: number; impacts: number[] }[] = [];
    for (const fee of [100, 500, 3000, 10000]) {
      const pool = await pub.readContract({ address: getAddress(SPEC_ADDRESSES.uniV3Factory), abi: V3F_ABI, functionName: "getPool", args: [usdg, token, fee] }).catch(() => null);
      if (!pool || /^0x0{40}$/i.test(pool)) continue;
      const [s0, liq, t0] = await Promise.all([pub.readContract({ address: pool, abi: POOL_ABI, functionName: "slot0" }), pub.readContract({ address: pool, abi: POOL_ABI, functionName: "liquidity" }), pub.readContract({ address: pool, abi: POOL_ABI, functionName: "token0" })]);
      const usdgIs1 = getAddress(t0) !== usdg;
      found.push({ pool, fee, impacts: T4_SIZES_USDG.map((u) => v3ImpactBps({ sqrtP: s0[0], liquidity: liq, fee, usdgIn: u, usdgIs1 })) });
    }
    if (!found.length) {
      add(s, "FAIL", `${t}: no direct USDG pool on Uniswap v3 (a ticker without one leaves the launch list, Backend 7)`);
      continue;
    }
    const best = found.reduce((a, b) => (a.impacts[2]! <= b.impacts[2]! ? a : b));
    const pct = (b: number) => `${(b / 100).toFixed(2)}%`;
    add(s, best.impacts[2]! < T4_LIMIT_BPS ? "ok" : "FAIL", `${t}: best pool ${short(best.pool)} (fee ${best.fee / 10_000}%), impact $10 ${pct(best.impacts[0]!)}, $100 ${pct(best.impacts[1]!)}, $1,000 ${pct(best.impacts[2]!)} (one-range estimate; needs under 1% at $1,000)${found.length > 1 ? `; ${found.length} USDG pools in all` : ""}`);
  }
  add(s, "wait", "v4 pools and hooks: compared by hand before the allowlist is set (the router takes one v3 pool per ticker)");
}

// ---- 5. Permit2, EntryPoint, account factory, paymaster plan
{
  const s = "accounts and gas sponsor";
  add(s, (await hasCode(getAddress(SPEC_ADDRESSES.permit2))) ? "ok" : "FAIL", `Permit2 ${short(SPEC_ADDRESSES.permit2)}`);
  add(s, (await hasCode(ENTRY_POINTS["0.6"])) ? "ok" : "FAIL", `EntryPoint v0.6 ${short(ENTRY_POINTS["0.6"])} (the one the accounts and the paymaster use)`);
  const fac = ACCOUNT_FACTORY_CANDIDATES["Coinbase Smart Wallet factory v1.1"];
  add(s, (await hasCode(fac)) ? "ok" : "FAIL", `passkey account factory (Coinbase Smart Wallet v1.1) ${short(fac)}`);
  const p256 = await pub.call({ to: P256_PRECOMPILE, data: "0x" }).then(() => true, () => false);
  add(s, "ok", `P-256 precompile at ${short(P256_PRECOMPILE)} ${p256 ? "answers" : "present per M0 T8"}`);
  // the paymaster (RUNBOOKS section 1, step 4b): after the core deploy, by the deployer, behind CONFIRM_MAINNET=4663,
  // with its EntryPoint deposit given in wei: the gas plan's paymaster-deposit row at today's price (section 7)
  const gp = JSON.parse(readFileSync(join(ROOT, "packages/config/mainnet-gas.json"), "utf8")) as GasPlan;
  const depRow = fundsNeeded(gp, gasPrice, new Map()).find((r) => r.role === "paymaster-deposit");
  add(s, existsSync(join(ROOT, "contracts/out-aa06/VerifyingPaymaster.sol/VerifyingPaymaster.json")) ? "ok" : "wait", "paymaster build: contracts/out-aa06 (cd contracts && FOUNDRY_PROFILE=aa06 forge build)");
  add(s, "wait", `paymaster: after the core deploy, CONFIRM_MAINNET=4663 PAYMASTER_SIGNER=<giftavo-mainnet-paymaster-signer> PAYMASTER_DEPOSIT=${depRow?.need ?? 0n} (${eth(depRow?.need ?? 0n)} at today's price) ADMIN_SAFE=<the admin multisig> forge script script/DeployPaymaster.s.sol with giftavo-mainnet-deployer: deploy, deposit, ownership to the admin multisig in one step; bundler: our own Alto on the server`);
}

// ---- 6. Keys and multisig owners (address books only)
const book = parseBook(existsSync(join(GIFTAVO_HOME, "keystore-addresses-mainnet.txt")) ? readFileSync(join(GIFTAVO_HOME, "keystore-addresses-mainnet.txt"), "utf8") : "");
const testBook = parseBook(existsSync(join(GIFTAVO_HOME, "keystore-addresses.txt")) ? readFileSync(join(GIFTAVO_HOME, "keystore-addresses.txt"), "utf8") : "");
for (const l of checkBook(book, testBook)) lines.push(l);

// ---- 6b. The five multisigs (N-024): the canonical 1.4.1 multisig contracts on mainnet, then each one made by the ceremony's box 9
const SAFE_ABI = parseAbi(["function getThreshold() view returns (uint256)", "function getOwners() view returns (address[])", "function isOwner(address) view returns (bool)"]);
const owners = [1, 2, 3].map((i) => book.get(`giftavo-mainnet-admin-owner-${i}`)).filter((a): a is Address => Boolean(a));
const deployerAddr = book.get("giftavo-mainnet-deployer");
{
  const s = "multisigs";
  const canon = { "multisig proxy factory 1.4.1": "0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67", "multisig L2 singleton 1.4.1": "0x29fcB43b46531BcA003ddC8FCB67FFE91900C762", "multisig fallback handler 1.4.1": "0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99" } as const;
  for (const [n, a] of Object.entries(canon)) add(s, (await hasCode(a as Address)) ? "ok" : "FAIL", `${n} ${short(a)}`);
  const file = join(GIFTAVO_HOME, "safes-4663.txt");
  const made = existsSync(file) ? parseSafes(readFileSync(file, "utf8")) : new Map<string, Address>();
  if (made.size === 0) add(s, "owner", "not made yet: admin, treasury, operations, perks pool, settlement (KEY-CEREMONY.md box 9, after the gas step)");
  for (const { name, input } of MAINNET_SAFES) {
    const a = made.get(name);
    if (!a) { if (made.size) add(s, "owner", `${name} multisig not made yet`); continue; }
    const code = await hasCode(a);
    const read = code ? { code, threshold: await pub.readContract({ address: a, abi: SAFE_ABI, functionName: "getThreshold" }), owners: [...(await pub.readContract({ address: a, abi: SAFE_ABI, functionName: "getOwners" }))] } : null;
    const line = checkSafe(name, read, owners, deployerAddr);
    lines.push({ ...line, text: `${line.text}; ${input}=${a}` });
  }
}

// ---- 6c. After the deploy: the deployer owns nothing (timelock roles, the paymaster, the multisigs)
{
  const dep = join(ROOT, "contracts/deployments/4663.json"), aa = join(ROOT, "contracts/deployments/4663-aa.json");
  if (!existsSync(dep) || !deployerAddr) add("after the deploy: the deployer owns nothing", "wait", "checked once contracts/deployments/4663.json exists (after step 4b)");
  else {
    const d = JSON.parse(readFileSync(dep, "utf8")) as Record<string, string>;
    const TL = parseAbi(["function hasRole(bytes32, address) view returns (bool)"]);
    const roles = { proposer: keccak256(toBytes("PROPOSER_ROLE")), executor: keccak256(toBytes("EXECUTOR_ROLE")), canceller: keccak256(toBytes("CANCELLER_ROLE")), admin: `0x${"00".repeat(32)}` as Hex };
    const timelockRoles: Record<string, boolean> = {};
    for (const [k, r] of Object.entries(roles)) timelockRoles[k] = await pub.readContract({ address: d.timelock as Address, abi: TL, functionName: "hasRole", args: [r, deployerAddr] });
    const pm = existsSync(aa) ? (JSON.parse(readFileSync(aa, "utf8")) as { paymaster?: Address }).paymaster : undefined;
    const paymasterOwner = pm ? await pub.readContract({ address: pm, abi: parseAbi(["function owner() view returns (address)"]), functionName: "owner" }) : null;
    const ownsSafe: string[] = [];
    for (const k of ["adminSafe", "treasury", "operations", "perksPool", "settlement"]) {
      if (d[k] && (await hasCode(d[k] as Address)) && (await pub.readContract({ address: d[k] as Address, abi: SAFE_ABI, functionName: "isOwner", args: [deployerAddr] }))) ownsSafe.push(k);
    }
    for (const l of checkDeployerOwnsNothing({ timelockRoles, paymasterOwner, adminSafe: d.adminSafe as Address, ownsSafe })) lines.push(l);
  }
}

// ---- 7. Gas money per role, at today's mainnet gas price
{
  const s = "gas money";
  const plan = JSON.parse(readFileSync(join(ROOT, "packages/config/mainnet-gas.json"), "utf8")) as GasPlan;
  const balances = new Map<string, bigint | null>();
  for (const role of Object.keys(plan.roles)) {
    const a = book.get(`giftavo-mainnet-${role}`);
    balances.set(role, a ? await pub.getBalance({ address: a }) : null);
  }
  const rows = fundsNeeded(plan, gasPrice, balances);
  let total = 0n, missing = 0n;
  for (const r of rows) {
    total += r.need;
    missing += r.missing;
    const has = r.has === null ? (r.role === "paymaster-deposit" ? "deposit made after the paymaster deploy" : "no address yet") : `holds ${eth(r.has)}`;
    add(s, r.missing === 0n ? "ok" : "owner", `${r.role}: needs ${eth(r.need)} (${plan.roles[r.role]!.why}); ${has}`);
  }
  add(s, "owner", `total ${eth(total)}, still missing ${eth(missing)}, at ${(Number(gasPrice) / 1e9).toFixed(4)} gwei x margin ${plan.margin} (block ${block}). Signer-only roles need none: ${plan.noEth.join(", ")}`);
}

// ---- 8. Deploy inputs (DeployMainnet.s.sol), by name
{
  const s = "deploy inputs";
  const missing = [...new Set([...DEPLOY_ADDRESS_INPUTS, ...DEPLOY_CONTRACT_INPUTS, ...DEPLOY_NUMBER_INPUTS])].filter((n) => !process.env[n]);
  const noCode: string[] = [];
  for (const n of [...DEPLOY_CONTRACT_INPUTS, ...DEPLOY_OPTIONAL_CONTRACT_INPUTS]) {
    const v = process.env[n];
    if (v && /^0x[0-9a-fA-F]{40}$/.test(v) && !(await hasCode(getAddress(v)))) noCode.push(n);
  }
  if (noCode.length) add(s, "FAIL", `no contract at: ${noCode.join(", ")}`);
  if (missing.length) add(s, "owner", `${missing.length} not set in this shell yet (set at the deploy step, docs/DEPLOY-PROD.md): ${missing.slice(0, 12).join(", ")}${missing.length > 12 ? ", ..." : ""}`);
  else if (!noCode.length) add(s, "ok", "every input DeployMainnet.s.sol reads is set, and each contract input has code");
  add(s, process.env.CONFIRM_MAINNET === "4663" ? "owner" : "ok", process.env.CONFIRM_MAINNET === "4663" ? "CONFIRM_MAINNET=4663 is set in this shell: unset it until the owner's yes for the deploy step" : "CONFIRM_MAINNET is not set (it is set only at the deploy step, with the owner's yes)");
}

// ---- 9. Domain, email, Telegram
{
  const file = arg("--settings");
  const env: Record<string, string | undefined> = file ? Object.fromEntries(readFileSync(file, "utf8").split("\n").filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).trim()])) : process.env;
  const tbFile = arg("--teambot") ?? join(GIFTAVO_HOME, "teambot", "settings.json");
  const tb = existsSync(tbFile) ? (JSON.parse(readFileSync(tbFile, "utf8")) as Parameters<typeof checkSettings>[1]) : null;
  // the token: a token file, TELEGRAM_BOT_TOKEN (the repo's .env) or the server's systemd credential; never read here
  const tokenSaved = Boolean((tb?.tokenFile && existsSync(tb.tokenFile)) || process.env.TELEGRAM_BOT_TOKEN || (process.env.CREDENTIALS_DIRECTORY && existsSync(join(process.env.CREDENTIALS_DIRECTORY, "teambot-token"))));
  for (const l of checkSettings(env, tb, tokenSaved)) lines.push(l);
}

// ---- print
const MARK = { ok: "[ok]   ", owner: "[owner]", wait: "[wait] ", FAIL: "[FAIL] " } as const;
console.log(`Giftavo mainnet preflight, chain ${chainId}, block ${block}, ${new Date().toISOString().slice(0, 16)} UTC. Read only: nothing was sent.`);
let last = "";
for (const l of lines) {
  if (l.section !== last) console.log(`\n${l.section}`);
  last = l.section;
  console.log(`  ${MARK[l.mark]} ${l.text}`);
}
const sum = summary(lines);
console.log(`\n${sum.ok} ok, ${sum.owner} waiting on the owner, ${sum.wait} waiting on time or a later step, ${sum.fail} FAIL (${ALL_MAINNET_ROLES.length} key roles planned)`);
process.exit(sum.exitCode);

function short(a: string) {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
function eth(w: bigint) {
  const s = formatEther(w);
  const [i, f = ""] = s.split(".");
  return `${i}.${(f + "000000").slice(0, 6)} ETH`;
}
