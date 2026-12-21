/**
 * The arithmetic and rules of the mainnet preflight (scripts/mainnet/preflight.ts), kept apart so they are tested
 * without a network. Nothing here reads a key or sends anything.
 */
import { getAddress, type Address } from "viem";
import { MAINNET } from "../../packages/config/chains.ts";

export type Mark = "ok" | "owner" | "wait" | "FAIL";
export type Line = { section: string; mark: Mark; text: string };

/** Every keystore role of the mainnet layout (scripts/keys/ceremony.sh), by where it lives. */
export const MAINNET_ROLES = {
  mac: ["deployer", "gftv-deployer", "guardian-2"],
  server: ["guardian-1", "policy-signer", "guard-signer", "order-signer", "fulfilment-operator", "paymaster-signer", "relayer", "keeper-a", "keeper-b", "bundler"],
  owners: ["admin-owner-1", "admin-owner-2", "admin-owner-3"],
} as const;
export const ALL_MAINNET_ROLES: string[] = [...MAINNET_ROLES.mac, ...MAINNET_ROLES.server, ...MAINNET_ROLES.owners];

/** "giftavo-mainnet-relayer 0xabc..." lines into a map (later lines win, as the ceremony appends). */
export function parseBook(text: string): Map<string, Address> {
  const m = new Map<string, Address>();
  for (const line of text.split("\n")) {
    const [n, a] = line.trim().split(/\s+/);
    if (!n || !a || n.startsWith("#")) continue;
    try {
      // the owners ceremony (ceremony.sh --owners) records owners as "admin-owner-N", not as keystores: kept under
      // both names, so every lookup by "giftavo-mainnet-<role>" finds them
      m.set(/^admin-owner-\d$/.test(n) ? `giftavo-mainnet-${n}` : n, getAddress(a));
      if (/^admin-owner-\d$/.test(n)) m.set(n, getAddress(a));
    } catch {
      /* not an address line */
    }
  }
  return m;
}

/** The address book check: every role recorded, no address used twice, no testnet address reused (N-017 ceremony). */
export function checkBook(mainnet: Map<string, Address>, testnet: Map<string, Address>): Line[] {
  const out: Line[] = [];
  const testnetAddrs = new Set([...testnet.values()].map((a) => a.toLowerCase()));
  const seen = new Map<string, string>();
  const missing: string[] = [];
  for (const r of ALL_MAINNET_ROLES) {
    const a = mainnet.get(`giftavo-mainnet-${r}`);
    if (!a) {
      missing.push(r);
      continue;
    }
    const k = a.toLowerCase();
    if (testnetAddrs.has(k)) out.push({ section: "keys", mark: "FAIL", text: `${r}: the same address as a testnet key (never reuse testnet keys)` });
    const twin = seen.get(k);
    if (twin) out.push({ section: "keys", mark: "FAIL", text: `${r} and ${twin} have the same address (one key per role)` });
    seen.set(k, r);
  }
  const where = (r: string) => ((MAINNET_ROLES.mac as readonly string[]).includes(r) ? "Mac" : (MAINNET_ROLES.server as readonly string[]).includes(r) ? "server" : "owners");
  if (missing.length) {
    const by = new Map<string, string[]>();
    for (const r of missing) by.set(where(r), [...(by.get(where(r)) ?? []), r]);
    for (const [w, rs] of by) out.push({ section: "keys", mark: "owner", text: `not made yet (${w} ceremony): ${rs.join(", ")}` });
  }
  if (!missing.length && !out.some((l) => l.mark === "FAIL")) out.push({ section: "keys", mark: "ok", text: `all ${ALL_MAINNET_ROLES.length} mainnet roles recorded, all different, none from testnet` });
  return out;
}

export type GasPlan = { margin: number; roles: Record<string, { gas: number; why: string }>; noEth: string[] };

/** ETH each role needs: gas units x gas price x margin, and what is still missing given the balances read. */
export function fundsNeeded(plan: GasPlan, gasPriceWei: bigint, balances: Map<string, bigint | null>): { role: string; need: bigint; has: bigint | null; missing: bigint }[] {
  if (!Number.isInteger(plan.margin) || plan.margin < 1) throw new Error("margin must be a whole number of at least 1");
  return Object.entries(plan.roles).map(([role, r]) => {
    const need = BigInt(r.gas) * gasPriceWei * BigInt(plan.margin);
    const has = balances.has(role) ? (balances.get(role) ?? null) : null;
    return { role, need, has, missing: has === null ? need : has >= need ? 0n : need - has };
  });
}

/**
 * Price impact of buying the stock with `usdgIn` (6 decimals) in one Uniswap v3 range, in basis points: the price
 * move from the pool's current price, with the pool fee taken first. The same one-range step the price service uses
 * (src/services/price-svc.ts); a deep pool keeps the trade in range, so this is the figure T4's 1% rule reads.
 */
export function v3ImpactBps(o: { sqrtP: bigint; liquidity: bigint; fee: number; usdgIn: bigint; usdgIs1: boolean }): number {
  if (o.liquidity === 0n) return 10_000;
  const Q96 = 2n ** 96n;
  const afterFee = (o.usdgIn * BigInt(1_000_000 - o.fee)) / 1_000_000n;
  let next: bigint;
  if (o.usdgIs1) next = o.sqrtP + (afterFee * Q96) / o.liquidity; // USDG is token1 in: sqrtP rises
  else next = (o.liquidity * Q96 * o.sqrtP) / (o.liquidity * Q96 + afterFee * o.sqrtP); // USDG is token0 in: sqrtP falls
  // price = sqrtP^2 (token1 per token0); the change in price is the square of the change in sqrtP
  const before = o.sqrtP * o.sqrtP;
  const after = next * next;
  const diff = after > before ? after - before : before - after;
  return Number((diff * 10_000n) / before);
}

/** T4's rule (Backend section 7): a direct USDG pool with impact under 1% at $1,000. */
export const T4_LIMIT_BPS = 100;
export const T4_SIZES_USDG = [10_000_000n, 100_000_000n, 1_000_000_000n] as const;

/** Production settings, by name only: the domain, email and Telegram (values beyond the domain are never shown). */
export function checkSettings(env: Record<string, string | undefined>, teambot: { enabled?: boolean; alertsEnabled?: boolean; testChatId?: string | number; staffChatId?: string | number; tokenFile?: string } | null, tokenSaved: boolean): Line[] {
  const out: Line[] = [];
  const d = (env.GIFTAVO_DOMAIN ?? "").trim();
  if (!d) out.push({ section: "settings", mark: "owner", text: `domain: GIFTAVO_DOMAIN not set; set GIFTAVO_DOMAIN=${MAINNET.domain} (the HTTPS box reads it; the passkey domain never changes after launch)` });
  else if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d.toLowerCase())) out.push({ section: "settings", mark: "FAIL", text: `domain: "${d}" is not a bare host name` });
  else if (d.toLowerCase() !== MAINNET.domain) out.push({ section: "settings", mark: "FAIL", text: `domain: "${d}" is not the mainnet domain ${MAINNET.domain} (N-022)` });
  else out.push({ section: "settings", mark: "ok", text: `domain: ${d.toLowerCase()} (claim links, emails, passkey domain, CORS)` });
  const ep = env.EMAIL_PROVIDER ?? "mock";
  if (ep === "resend" || ep === "postmark") out.push({ section: "settings", mark: "ok", text: `email: ${ep} (key saved on the server with giftavo-secret email-key)` });
  else out.push({ section: "settings", mark: "owner", text: `email: ${ep === "mock" ? "the mock (testnet only)" : `"${ep}" is not resend or postmark`}. Open a Resend or Postmark account, then EMAIL_PROVIDER and giftavo-secret email-key` });
  const spend = (env.CARD_SPEND ?? "").trim();
  out.push(spend === "on" ? { section: "settings", mark: "FAIL", text: "card: CARD_SPEND=on, but the launch is Keep-only (N-019)" } : { section: "settings", mark: "ok", text: "card: Spend off (Keep-only launch, N-019)" });
  const vd = (env.GIFTAVO_VELOCITY_DAY_S ?? "").trim();
  out.push(
    vd === "" || vd === "86400"
      ? { section: "settings", mark: "ok", text: "velocity: 24-hour days (10 gifts per day, $2,000 per 7 days, Backend 9)" }
      : { section: "settings", mark: "FAIL", text: `velocity: GIFTAVO_VELOCITY_DAY_S=${vd}, but mainnet counts the spec's 24-hour days; remove it or set 86400 (N-035)` },
  );
  if (!teambot) out.push({ section: "settings", mark: "owner", text: "Telegram: not set up. Make the bot, save its token at the hidden prompt, then set the two group ids" });
  else if (String(teambot.testChatId ?? "") === "" || String(teambot.staffChatId ?? "") === "") out.push({ section: "settings", mark: "owner", text: "Telegram: a group id is missing (Alert Test group and staff group)" });
  else if (String(teambot.testChatId) === String(teambot.staffChatId)) out.push({ section: "settings", mark: "FAIL", text: "Telegram: the Alert Test group and the staff group are the same chat" });
  else if (!tokenSaved) out.push({ section: "settings", mark: "owner", text: "Telegram: the bot token is not saved" });
  else out.push({ section: "settings", mark: teambot.alertsEnabled ? "ok" : "owner", text: teambot.alertsEnabled ? "Telegram: alerts on, two groups set" : "Telegram: set up, alerts still off (scripts/telegram/setup.ts --enable-alerts)" });
  return out;
}

/** The deploy inputs DeployMainnet.s.sol reads (contracts/script/DeployMainnet.s.sol), by name. */
export const TICKERS = ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"] as const;
export const DEPLOY_ADDRESS_INPUTS = ["ADMIN_SAFE", "TREASURY_SAFE", "OPERATIONS", "PERKS_POOL", "SETTLEMENT", "GUARDIAN_1", "GUARDIAN_2", "POLICY_SIGNER", "GUARD_SIGNER", "ORDER_SIGNER", "FULFILMENT_OPERATOR"];
/** Optional: SEQUENCER_FEED (none exists on Robinhood Chain; unset means guard 2 is skipped, N-018). A set one must have code. */
export const DEPLOY_OPTIONAL_CONTRACT_INPUTS = ["SEQUENCER_FEED"];
export const DEPLOY_CONTRACT_INPUTS = ["ADMIN_SAFE", "TREASURY_SAFE", ...TICKERS.flatMap((t) => [`TOKEN_${t}`, `FEED_${t}`, `POOL_${t}`])];
export const DEPLOY_NUMBER_INPUTS = ["GIFT_USDG_MAX", "FULFIL_CAP_24H", "CARD_TIER_UP_TO", "CARD_TIER_BPS", ...TICKERS.flatMap((t) => [`LIVE_MAX_AGE_${t}`, `MAX_RAW_PER_GIFT_${t}`, `MAX_RAW_OPEN_TOTAL_${t}`, `MAX_USDG_PER_SWAP_${t}`, `EVIDENCE_HASH_${t}`])];

export function summary(lines: Line[]): { ok: number; owner: number; wait: number; fail: number; exitCode: 0 | 1 | 2 } {
  const c = (m: Mark) => lines.filter((l) => l.mark === m).length;
  const s = { ok: c("ok"), owner: c("owner"), wait: c("wait"), fail: c("FAIL") };
  return { ...s, exitCode: s.fail ? 1 : s.owner || s.wait ? 2 : 0 };
}

/** The five mainnet multisigs (N-024), in the order MakeSafes.runMainnet makes them, with the deploy input each fills. */
export const MAINNET_SAFES = [
  { name: "admin", input: "ADMIN_SAFE" },
  { name: "treasury", input: "TREASURY_SAFE" },
  { name: "operations", input: "OPERATIONS" },
  { name: "perks-pool", input: "PERKS_POOL" },
  { name: "settlement", input: "SETTLEMENT" },
] as const;

/** One multisig read from the chain: code, threshold 2, exactly the three recorded owners, the deployer not among them. */
export function checkSafe(name: string, read: { code: boolean; threshold: bigint; owners: Address[] } | null, owners: Address[], deployer: Address | undefined): Line {
  const s = "multisigs";
  if (!read || !read.code) return { section: s, mark: "FAIL", text: `${name} multisig: no contract at its address` };
  const want = new Set(owners.map((a) => a.toLowerCase()));
  const have = read.owners.map((a) => a.toLowerCase());
  const same = have.length === 3 && want.size === 3 && have.every((a) => want.has(a));
  if (read.threshold !== 2n || !same) return { section: s, mark: "FAIL", text: `${name} multisig: ${read.threshold} of ${have.length}, owners ${same ? "as recorded" : "NOT the three recorded owners"} (needs 2 of 3 of admin-owner-1/2/3)` };
  if (deployer && have.includes(deployer.toLowerCase())) return { section: s, mark: "FAIL", text: `${name} multisig: the deployer is an owner` };
  return { section: s, mark: "ok", text: `${name} multisig: 2 of 3 of admin-owner-1/2/3, the deployer not an owner` };
}

/** After the deploy (RUNBOOKS section 1 step 4b): the deployer owns nothing. */
export function checkDeployerOwnsNothing(r: { timelockRoles: Record<string, boolean>; paymasterOwner: Address | null; adminSafe: Address; ownsSafe: string[] }): Line[] {
  const s = "after the deploy: the deployer owns nothing";
  const out: Line[] = [];
  const held = Object.entries(r.timelockRoles).filter(([, v]) => v).map(([k]) => k);
  out.push(held.length ? { section: s, mark: "FAIL", text: `the deployer still holds timelock roles: ${held.join(", ")} (ExecuteConfig gives them up)` } : { section: s, mark: "ok", text: "no timelock role (proposer, executor, canceller, admin)" });
  if (r.paymasterOwner === null) out.push({ section: s, mark: "wait", text: "paymaster not deployed yet (step 4b)" });
  else out.push(r.paymasterOwner.toLowerCase() === r.adminSafe.toLowerCase() ? { section: s, mark: "ok", text: "the paymaster belongs to the admin multisig" } : { section: s, mark: "FAIL", text: `the paymaster's owner is ${r.paymasterOwner}, not the admin multisig ${r.adminSafe}` });
  out.push(r.ownsSafe.length ? { section: s, mark: "FAIL", text: `the deployer is an owner of: ${r.ownsSafe.join(", ")}` } : { section: s, mark: "ok", text: "not an owner of any multisig" });
  return out;
}

/** safes-4663.txt (written by scripts/wallets/make-safes-mainnet.sh): "<name>-multisig 0x…" lines. */
export function parseSafes(text: string): Map<string, Address> {
  const m = new Map<string, Address>();
  for (const l of text.split("\n")) {
    const x = /^([a-z-]+)-multisig\s+(0x[0-9a-fA-F]{40})\s*$/.exec(l.trim());
    if (x) m.set(x[1]!, x[2] as Address);
  }
  return m;
}
