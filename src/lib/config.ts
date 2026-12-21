/**
 * Service settings. One setting picks the chain and its addresses: GIFTAVO_NETWORK = local | testnet | mainnet.
 *   local    the anvil fork of testnet on 127.0.0.1:9790 (chain id 31337, so nothing signed there is valid on 46630);
 *            addresses from contracts/deployments/31337.json; anvil's own test keys from ~/.giftavo/local/anvil.json
 *   testnet  46630; addresses from contracts/deployments/46630.json (written by scripts/deploy/testnet.sh);
 *            keys from the giftavo-<role> keystores, opened at hidden prompts when a service starts
 *   mainnet  refused unless CONFIRM_MAINNET=4663 (project rule 3); nothing in this build sends to mainnet
 * Ports: API 9787 (Backend 7), anvil fork 9790. Postgres database giftavo, Redis DB 7, BullMQ prefix giftavo.
 */
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Address } from "viem";
import { MAINNET, TESTNET } from "../../packages/config/chains.ts";
import { phaseSetting, type Phase } from "../../packages/config/phases.ts";
import { velocityDaySetting } from "../../packages/config/limits.ts";

/** $CREDENTIALS_DIRECTORY/<name> when systemd handed this service that secret (see keys.ts credentialFile). */
function credentialFile(name: string): string | null {
  const d = process.env.CREDENTIALS_DIRECTORY;
  if (!d) return null;
  const f = join(d, name);
  return existsSync(f) && readFileSync(f).length > 0 ? f : null;
}

export type Network = "local" | "testnet" | "mainnet";

export const ROOT = join(import.meta.dir, "..", "..");
export const GIFTAVO_HOME = process.env.GIFTAVO_HOME ?? join(homedir(), ".giftavo");

export const PORTS = { api: 9787, web: 5186, fork: 9790 } as const;

const CHAIN: Record<Network, { chainId: number; rpc: string }> = {
  local: { chainId: 31337, rpc: `http://127.0.0.1:${PORTS.fork}` },
  testnet: { chainId: 46630, rpc: process.env.RPC_TESTNET_46630 || TESTNET.rpc },
  mainnet: { chainId: 4663, rpc: process.env.RPC_MAINNET_4663 || MAINNET.rpc },
};

/** The deployment record written by the deploy scripts (contracts/script/DeployCore.sol `_writeRecord`). */
export type Deployment = {
  chainId: number;
  deployedAtBlock: number;
  /** The L2 block of the deploy (scripts/deploy/stamp-index-block.ts): where log scans start. */
  indexFromBlock: number;
  timelock: Address;
  registry: Address;
  router: Address;
  fees: Address;
  splitter: Address;
  burner: Address;
  escrow: Address;
  redeemer: Address;
  group: Address;
  recurring: Address;
  usdg: Address;
  permit2: Address;
  sequencerFeed: Address;
  guardian1: Address;
  guardian2: Address;
  policySigner: Address;
  orderSigner: Address;
  fulfilmentOperator: Address;
  settlement: Address;
  perksLock: Address;
  adminSafe: Address; // the admin multisig on 46630 (behind the timelock); an admin account on the local chain
  tickers: string[];
  tokens: Address[];
  feeds: Address[];
};

/** Account abstraction parts (Backend 4): EntryPoint, passkey account factory, the verifying paymaster. */
export type AaRecord = { entryPoint: Address; accountFactory: Address; paymaster: Address | null; bundlerUrl: string | null };

export type Settings = {
  network: Network;
  chainId: number;
  rpc: string;
  deployment: Deployment;
  aa: AaRecord | null;
  databaseUrl: string;
  dbSchema: string;
  redisUrl: string;
  redisDb: number;
  queuePrefix: string;
  apiPort: number;
  /** HTTP header carrying the caller's country (ISO 3166-1 alpha-2), set by the edge in front of the API. */
  geoHeader: string;
  /** Envelope-encryption key file (link-svc vault, encrypted emails). */
  kekFile: string;
  cardSupplier: string;
  /** Spend (the card) on or off (N-019): CARD_SPEND=on|off; off by default on mainnet (launch Keep-only). Off hides
   *  Spend in every API answer; card exits (refunds, queued cancels) keep running. */
  cardSpend: boolean;
  /** GIFTAVO_PHASE: the formats, card choices, guard and gift limit this stack opens (N-026). */
  phase: Phase;
  /** GIFTAVO_VELOCITY_DAY_S: the velocity day (N-035); 86,400 on mainnet, refused otherwise. */
  velocityDayS: number;
  emailProvider: string;
  /** EMAIL_API_KEY_FILE: the provider's API key alone in a 600 file (N-021). */
  emailKeyFile: string | null;
  /** EMAIL_FROM, else "Giftavo <gifts@GIFTAVO_DOMAIN>". */
  emailFrom: string | null;
  /** GIFTAVO_DOMAIN (one setting for the domain everywhere): the site's host name, for example giftavo.example. */
  domain: string | null;
  /** https://<domain> when the domain is set (claim links, emails, CORS); else PUBLIC_ORIGIN or the local web port. */
  publicOrigin: string;
  /** The passkey relying-party id: the domain itself. It can never change after launch (passkeys are bound to it). */
  passkeyRpId: string;
  /** Origins the API answers cross-origin requests from: only the public origin. */
  corsOrigins: string[];
};

/** GIFTAVO_DOMAIN: a bare host name (no scheme, path or port), lower case. */
export function domainSetting(v = process.env.GIFTAVO_DOMAIN): string | null {
  if (v === undefined || v === "") return null;
  const d = v.trim().toLowerCase();
  if (!/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(d)) throw new Error(`GIFTAVO_DOMAIN must be a bare host name such as giftavo.example (got ${v})`);
  return d;
}

/** What a mainnet service refuses to start without (N-019, N-021, the domain rule): a domain, a real email provider,
 *  and, while Spend is on, a real card supplier. Gives every problem; empty means ready. */
export function mainnetStartProblems(s: Pick<Settings, "network" | "domain" | "emailProvider" | "cardSpend" | "cardSupplier">): string[] {
  if (s.network !== "mainnet") return [];
  const p: string[] = [];
  if (!s.domain) p.push("GIFTAVO_DOMAIN is not set (claim links, emails and the passkey domain need it)");
  else if (s.domain !== MAINNET.domain) p.push(`GIFTAVO_DOMAIN is ${s.domain}, but the mainnet domain is ${MAINNET.domain} (N-022: the passkey domain never changes after launch)`);
  if (s.emailProvider === "mock") p.push("EMAIL_PROVIDER is mock: on mainnet it must be resend or postmark (a scheduled link sent to the mock would be lost)");
  if (s.cardSpend && s.cardSupplier === "mock") p.push("CARD_SPEND is on with the mock card supplier");
  return p;
}

export function network(): Network {
  const n = (process.env.GIFTAVO_NETWORK ?? "local") as Network;
  if (!(n in CHAIN)) throw new Error(`GIFTAVO_NETWORK must be local, testnet or mainnet (got ${n})`);
  if (n === "mainnet" && process.env.CONFIRM_MAINNET !== "4663") {
    throw new Error("mainnet services need CONFIRM_MAINNET=4663 and the owner's yes for that exact step");
  }
  return n;
}

export function recordPath(chainId: number, suffix = ""): string {
  return join(ROOT, "contracts", "deployments", `${chainId}${suffix}.json`);
}

/** A deployment's own name for its database schema and Redis prefix: the registry address's first 8 hex digits (N-014).
 *  A redeploy gets fresh gift and order ids, so its rows and keys must not meet those of the deployment it retires. */
export function deploymentTag(d: Pick<Deployment, "registry">): string {
  return d.registry.slice(2, 10).toLowerCase();
}

export function loadDeployment(chainId: number): Deployment {
  const p = recordPath(chainId);
  if (!existsSync(p)) {
    throw new Error(
      chainId === 31337
        ? "no local deployment: run scripts/local/up.sh first"
        : `no deployment record for chain ${chainId} (${p}): run the deploy for that chain first`,
    );
  }
  const d = JSON.parse(readFileSync(p, "utf8")) as Deployment;
  if (Number(d.chainId) !== chainId) throw new Error(`${p} is for chain ${d.chainId}, not ${chainId}`);
  if (typeof d.indexFromBlock !== "number") {
    throw new Error(`${p} has no indexFromBlock: run bun scripts/deploy/stamp-index-block.ts ${chainId} (right after the deploy)`);
  }
  return d;
}

export function loadAa(chainId: number): AaRecord | null {
  const p = recordPath(chainId, "-aa");
  if (!existsSync(p)) return null;
  const aa = JSON.parse(readFileSync(p, "utf8")) as AaRecord;
  // the testnet stack beside mainnet runs its bundler on its own port (DEPLOY-PROD section 4)
  return process.env.BUNDLER_URL ? { ...aa, bundlerUrl: process.env.BUNDLER_URL } : aa;
}

let cached: Settings | null = null;

export function settings(over: Partial<Settings> = {}): Settings {
  if (cached && Object.keys(over).length === 0) return cached;
  const n = network();
  const { chainId, rpc } = CHAIN[n];
  const deployment = over.deployment ?? loadDeployment(chainId);
  const s: Settings = {
    network: n,
    chainId,
    rpc: process.env.GIFTAVO_RPC ?? rpc,
    deployment,
    aa: over.aa !== undefined ? over.aa : loadAa(chainId),
    databaseUrl: process.env.DATABASE_URL || "postgres://localhost:5432/giftavo",
    // local keeps "public"; testnet and mainnet each get a schema per deployment (chain id plus the registry's first
    // 8 hex digits, N-014), so their rows never mix with the local chain's or with a retired deployment's
    dbSchema: process.env.GIFTAVO_DB_SCHEMA || (n === "local" ? "public" : `chain_${chainId}_${deploymentTag(deployment)}`),
    redisUrl: process.env.REDIS_URL || "redis://127.0.0.1:6379",
    redisDb: Number(process.env.REDIS_DB || 7),
    queuePrefix: process.env.BULLMQ_PREFIX || "giftavo",
    apiPort: Number(process.env.API_PORT || PORTS.api),
    geoHeader: (process.env.GEO_HEADER || "cf-ipcountry").toLowerCase(),
    kekFile: process.env.GIFTAVO_KEK_FILE || join(GIFTAVO_HOME, n === "local" ? "local/vault.kek" : `vault-${chainId}.kek`),
    cardSupplier: process.env.CARD_SUPPLIER || "mock",
    cardSpend: cardSpendSetting(n),
    phase: phaseSetting(n),
    velocityDayS: velocityDaySetting(n),
    emailProvider: process.env.EMAIL_PROVIDER || "mock",
    emailKeyFile: process.env.EMAIL_API_KEY_FILE || credentialFile("email-key"),
    emailFrom: null,
    domain: null,
    publicOrigin: "",
    passkeyRpId: "",
    corsOrigins: [],
    ...over,
  };
  // the domain drives the origin, the passkey id, CORS and the email sender, unless a test sets them itself
  // mainnet: giftavo.org unless GIFTAVO_DOMAIN says otherwise (then the start check refuses); testnet and local: only
  // GIFTAVO_DOMAIN, so they keep working as before
  if (over.domain === undefined) s.domain = domainSetting() ?? (n === "mainnet" ? MAINNET.domain : null);
  if (!over.publicOrigin) s.publicOrigin = s.domain ? `https://${s.domain}` : process.env.PUBLIC_ORIGIN || `http://127.0.0.1:${PORTS.web}`;
  if (!over.passkeyRpId) s.passkeyRpId = s.domain ?? new URL(s.publicOrigin).hostname;
  if (!over.corsOrigins) s.corsOrigins = [s.publicOrigin];
  if (over.emailFrom === undefined) s.emailFrom = process.env.EMAIL_FROM || (s.domain ? `Giftavo <gifts@${s.domain}>` : null);
  // DB 7 is Giftavo's; DB 8 only for the testnet stack that keeps running beside mainnet (DEPLOY-PROD section 4)
  if (s.redisDb !== 7 && !(s.redisDb === 8 && n === "testnet")) throw new Error("Giftavo uses Redis DB 7 (and DB 8 for the testnet stack only)");
  if (Object.keys(over).length === 0) cached = s;
  return s;
}

/** CARD_SPEND=on|off; unset: off on mainnet, on for the test chains (where Spend is tested on the mock). */
export function cardSpendSetting(n: Network, v = process.env.CARD_SPEND): boolean {
  if (v === undefined || v === "") return n !== "mainnet";
  if (v !== "on" && v !== "off") throw new Error(`CARD_SPEND must be on or off (got ${v})`);
  return v === "on";
}

export function resetSettings() {
  cached = null;
}
