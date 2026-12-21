/**
 * Everything a service needs, built once per process: settings, Postgres, Redis (DB 7), the chain, the vault, alerts,
 * the email and supplier adapters. Tests build one with their own database schema and Redis key prefix.
 */
import Redis from "ioredis";
import { deploymentTag, mainnetStartProblems, settings as loadSettings, type Settings, type Deployment } from "./config.ts";
import { connect, migrate, type Db } from "../db/db.ts";
import { connectChain, type Chain } from "./chain.ts";
import { openVault, Vault } from "./vault.ts";
import { Alerts, logSink, type AlertSink } from "./alerts.ts";
import { alertOrigin, telegramSinkFor } from "./telegram.ts";
import { redisAlertSink, RedisMockEmail, testControlOn } from "./test-control.ts";
import { emailAdapter, type EmailAdapter } from "./email.ts";
import { supplierAdapter, type SupplierAdapter } from "../card/supplier.ts";

export type Ctx = {
  s: Settings;
  d: Deployment;
  db: Db;
  redis: Redis;
  /** Redis key prefix: "giftavo:" in services, "giftavo:<test schema>:" in tests */
  kp: string;
  /** BullMQ prefix and queue-name suffix */
  queuePrefix: string;
  queueSuffix: string;
  chain: Chain;
  vault: Vault;
  alerts: Alerts;
  email: EmailAdapter;
  supplier: SupplierAdapter;
  close: () => Promise<void>;
};

export type CtxOptions = {
  settings?: Partial<Settings>;
  vault?: Vault;
  sinks?: AlertSink[];
  email?: EmailAdapter;
  supplier?: SupplierAdapter;
  keyPrefix?: string;
  queueSuffix?: string;
  migrate?: boolean;
};

/** Names for the addresses alerts may mention (06b: no full addresses): token symbols and Giftavo's contracts. */
export function addressLabels(d: Deployment): Map<string, string> {
  const m = new Map<string, string>();
  d.tokens.forEach((t, i) => m.set(t.toLowerCase(), d.tickers[i] ?? "token"));
  const named: [keyof Deployment, string][] = [["escrow", "escrow"], ["redeemer", "card redeemer"], ["router", "swap router"], ["registry", "registry"], ["group", "chip-in"], ["recurring", "Monthly Stock"], ["timelock", "timelock"], ["fees", "fee schedule"], ["splitter", "fee splitter"], ["burner", "burner"], ["usdg", "USDG"], ["permit2", "Permit2"], ["adminSafe", "admin multisig"], ["guardian1", "guardian 1"], ["guardian2", "guardian 2"], ["policySigner", "policy signer"], ["orderSigner", "order signer"], ["fulfilmentOperator", "fulfilment operator"], ["perksLock", "perks lock"]];
  for (const [k, n] of named) {
    const v = d[k];
    if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) m.set(v.toLowerCase(), n);
  }
  return m;
}

export async function makeCtx(o: CtxOptions = {}): Promise<Ctx> {
  const s = loadSettings(o.settings ?? {});
  const problems = mainnetStartProblems(s);
  if (problems.length) throw new Error(`mainnet services will not start:\n- ${problems.join("\n- ")}`);
  const db = connect(s.databaseUrl, s.dbSchema);
  if (o.migrate) await migrate(db, s.dbSchema);
  const redis = new Redis(s.redisUrl, { db: s.redisDb, maxRetriesPerRequest: null, lazyConnect: false });
  // a lost Redis link (keeper-b's tunnel) retries by itself; one line a minute instead of an unhandled-error flood
  let redisErrAt = 0;
  redis.on("error", (e: Error) => {
    if (Date.now() - redisErrAt < 60_000) return;
    redisErrAt = Date.now();
    console.error(`redis unreachable, retrying: ${e.message}`);
  });
  // Redis keys: local keeps "giftavo:"; testnet and mainnet add their chain id and the deployment's tag (N-014), so they
  // never mix with each other or with a retired deployment's keys
  const kp = o.keyPrefix ?? process.env.GIFTAVO_KEY_PREFIX ?? (s.network === "local" ? "giftavo:" : `giftavo:${s.chainId}:${deploymentTag(s.deployment)}:`);
  const vault = o.vault ?? (await openVault(s.network, s.kekFile));
  // the log always; the Telegram alert group only once the owner has set it up (src/lib/telegram.ts; off by default)
  const tg = o.sinks ? null : telegramSinkFor(redis, kp, addressLabels(s.deployment), alertOrigin(s.chainId));
  // the production package on a test chain: alerts and mock emails also kept in Redis for the flow runner (test-control.ts)
  const testControl = testControlOn(s.network);
  const sinks = o.sinks ?? [logSink(), ...(tg ? [tg] : []), ...(testControl ? [redisAlertSink(redis, kp)] : [])];
  const alerts = new Alerts(redis, kp, sinks);
  return {
    s,
    d: s.deployment,
    db,
    redis,
    kp,
    queuePrefix: s.queuePrefix,
    queueSuffix: o.queueSuffix ?? (s.network === "local" ? "" : `-${s.chainId}`),
    chain: connectChain(s),
    vault,
    alerts,
    email: o.email ?? (testControl && s.emailProvider === "mock" ? new RedisMockEmail(redis, kp) : emailAdapter(s.emailProvider, { from: s.emailFrom ?? undefined, keyFile: s.emailKeyFile ?? undefined, key: process.env.RESEND_API_KEY })),
    supplier: o.supplier ?? supplierAdapter(s.cardSupplier),
    close: async () => {
      await db.close();
      redis.disconnect();
    },
  };
}
