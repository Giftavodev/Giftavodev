#!/usr/bin/env bun
/**
 * Starts Giftavo services. One setting picks the chain: GIFTAVO_NETWORK=local (default) | testnet | mainnet.
 *   bun src/main.ts api        the API on 9787 (policy-svc, link-svc, claim-relayer, card-order-svc, sponsor-svc,
 *                              price-svc, support tool) and the status page
 *   bun src/main.ts indexer    indexer and price-svc ticks, with the guardian key (tighten only)
 *   bun src/main.ts notifier   scheduled delivery and notices (BullMQ)
 *   bun src/main.ts keeper-a   keeper with the keeper-a key; keeper-b likewise (KEEPER_API_URL, KEEPER_API_TOKEN)
 *   bun src/main.ts local      everything above in one process, on the local fork only
 * On testnet and mainnet each key is opened from its giftavo-<role> keystore at a hidden password prompt, and its
 * address is checked against ~/.giftavo/keystore-addresses.txt. On the local fork, anvil's test keys are used.
 */
import { TESTNET_PAYMASTER_DEPOSIT_WEI } from "../packages/config/testnet-gas.ts";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { makeCtx } from "./lib/ctx.ts";
import { Vault } from "./lib/vault.ts";
import { GIFTAVO_HOME, network } from "./lib/config.ts";
import { join } from "node:path";
import { controlApp, controlToken, testControlOn } from "./lib/test-control.ts";
import { credentialFile, openKey, type Role } from "./lib/keys.ts";
import { logger } from "./lib/log.ts";
import { API_IDLE_TIMEOUT_S, createApp } from "./api/server.ts";
import { startMockSupplier } from "./card/mock-supplier.ts";
import { HttpSupplier } from "./card/supplier.ts";
import { buildServices, buildIndexer, buildNotifier, buildKeeper, localPermits, httpPermits, type Keys } from "./wiring.ts";

const log = logger("main");
const what = process.argv[2] ?? "";
const NEEDS: Record<string, Role[]> = {
  api: ["policy-signer", "relayer", "guard-signer", "order-signer", "fulfilment-operator", "paymaster-signer"],
  indexer: ["guardian-1"],
  notifier: [],
  "keeper-a": ["keeper-a"],
  "keeper-b": ["keeper-b"],
  local: ["policy-signer", "relayer", "guard-signer", "order-signer", "fulfilment-operator", "paymaster-signer", "guardian-1", "keeper-a", "keeper-b"],
};
if (!NEEDS[what]) {
  console.error("usage: bun src/main.ts api | indexer | notifier | keeper-a | keeper-b | local");
  process.exit(2);
}
const net = network();
if (what === "local" && net !== "local") throw new Error("'local' runs everything in one process on the local fork only");

const keys: Keys = {};
for (const r of NEEDS[what]!) keys[r] = await openKey(net, r); // hidden prompts on testnet and mainnet
// a keeper seals and opens nothing: a throwaway vault key, so a keeper host (keeper-b on the server) needs no vault key
const keeperOnly = what === "keeper-a" || what === "keeper-b";
// test chains with the test control on and the mock card supplier: the API runs the mock itself on a loopback port, so
// Spend and Split can be tried through the web app (never on mainnet: testControlOn refuses it there)
const mockSupplier =
  what === "api" && net !== "mainnet" && testControlOn(net) && (process.env.CARD_SUPPLIER || "mock") === "mock" && !process.env.CARD_SUPPLIER_URL
    ? startMockSupplier({ port: Number(process.env.MOCK_SUPPLIER_PORT || 0) })
    : null;
const ctx = await makeCtx({
  migrate: true,
  ...(keeperOnly ? { vault: new Vault(randomBytes(32)) } : {}),
  ...(mockSupplier ? { supplier: new HttpSupplier("mock", mockSupplier.url, "mock", mockSupplier.secret) } : {}),
});
const loop = (name: string, everyMs: number, f: () => Promise<unknown>) => {
  const tick = async () => {
    try {
      await f();
    } catch (e) {
      log.error(`${name} cycle failed`, { err: e });
    }
    setTimeout(tick, everyMs);
  };
  void tick();
};
// alert targets (30% and 10% of these): on testnet the budget file, elsewhere the settings or their defaults
const targets = {
  gasWei: BigInt(process.env.GAS_TARGET_WEI ?? "20000000000000000"),
  paymasterWei: BigInt(process.env.PAYMASTER_TARGET_WEI ?? (net === "testnet" ? TESTNET_PAYMASTER_DEPOSIT_WEI.toString() : "50000000000000000")),
};

/** The keeper API token (fresh permits for keepers in other processes): systemd's credential, else KEEPER_API_TOKEN(_FILE). */
function keeperToken(): string | undefined {
  const f = credentialFile("keeper-api-token") ?? process.env.KEEPER_API_TOKEN_FILE;
  if (f && existsSync(f)) return readFileSync(f, "utf8").trim() || undefined;
  return process.env.KEEPER_API_TOKEN || undefined;
}

if (what === "api" || what === "local") {
  const svc = buildServices(ctx, keys);
  const kt = keeperToken();
  Bun.serve({ hostname: "127.0.0.1", port: ctx.s.apiPort, idleTimeout: API_IDLE_TIMEOUT_S, fetch: createApp(svc, kt ? { keeperToken: kt } : {}).fetch });
  log.info("API listening", { port: ctx.s.apiPort, network: net });
  if (mockSupplier) {
    mockSupplier.setWebhookUrl(`http://127.0.0.1:${ctx.s.apiPort}/webhooks/supplier`);
    log.info("mock card supplier running (test chain only)", { url: mockSupplier.url });
  }
  // the test control for the flow runner, test chains only (src/lib/test-control.ts)
  if (what === "api" && testControlOn(net)) {
    const port = Number(process.env.TEST_CONTROL_PORT || 9796);
    const token = controlToken(join(GIFTAVO_HOME, String(ctx.s.chainId)));
    Bun.serve({ hostname: "127.0.0.1", port, fetch: controlApp({ redis: ctx.redis, kp: ctx.kp, network: net, chainId: ctx.s.chainId, token, logDir: process.env.GIFTAVO_LOG_DIR || null }) });
    log.info("test control listening (test chain only)", { port });
  }
  loop("claim-relayer heartbeat", 60_000, () => svc.relayer.heartbeat());
  loop("card", 5_000, async () => {
    await svc.card.processPending();
    await svc.card.reconcile();
    await svc.card.deleteOldPii();
    if (ctx.s.cardSpend && process.env.SUPPLIER_FLOAT_TARGET) await svc.card.checkFloat(BigInt(process.env.SUPPLIER_FLOAT_TARGET));
  });
  if (what === "local") {
    loop("keeper-a", 15_000, () => buildKeeper(ctx, "keeper-a", keys["keeper-a"]!, localPermits(svc), keys, targets).cycle());
    loop("keeper-b", 15_000, () => buildKeeper(ctx, "keeper-b", keys["keeper-b"]!, localPermits(svc), keys, targets).cycle());
  }
}
if (what === "indexer" || what === "local") {
  const ix = buildIndexer(ctx, keys);
  loop("indexer", 3_000, () => ix.fast());
  loop("prices", 5_000, () => ix.slow());
}
if (what === "notifier" || what === "local") await buildNotifier(ctx).start();
if (what === "keeper-a" || what === "keeper-b") {
  const url = process.env.KEEPER_API_URL ?? `http://127.0.0.1:${ctx.s.apiPort}`;
  const token = keeperToken();
  const k = buildKeeper(ctx, what, keys[what]!, token ? httpPermits(url, token) : null, keys, targets);
  loop(what, 15_000, () => k.cycle());
}
