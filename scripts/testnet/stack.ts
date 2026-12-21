#!/usr/bin/env bun
/**
 * Every Giftavo service on testnet 46630 in one Mac terminal (or on the local chain, for the rehearsal):
 *   GIFTAVO_NETWORK=testnet bun scripts/testnet/stack.ts
 * On testnet it opens these keystores at hidden prompts, in this order, and checks each address against
 * ~/.giftavo/keystore-addresses.txt: policy-signer, relayer, guard-signer, order-signer, fulfilment-operator,
 * paymaster-signer, guardian-1, keeper-a, bundler. On the local chain it uses anvil's test keys and asks nothing.
 * Then it starts, all on 127.0.0.1:
 *   - the API on 9787 (policy-svc, link-svc, claim-relayer, card-order-svc, sponsor-svc, price-svc, status page), with
 *     the card loop (issue, reconcile, PII clean-up, supplier float check)
 *   - the indexer (with the guardian key: it tightens only), the notifier (a sweep every 5 s on test chains, so the
 *     scaled reminder windows are never missed), keeper-a
 *   - the mock card supplier on 9792 (N-003: no real supplier yet) and the mock email provider (N-003)
 *   - testnet only: the bundler (Alto) on 9791 with the giftavo-bundler key
 *   - a test control on 9796 for the flow runner (scripts/testnet/flows.ts): the mock mailbox, the alerts raised, the
 *     mock supplier's test switches. Bearer token in ~/.giftavo/<chain>/control-token (mode 600). Test chains only.
 *   - testnet only, unless KEEPER_B_LINK=0: the link to keeper-b on the server (N-004): the keeper API token is copied
 *     there (mode 600, never shown), and a reverse SSH tunnel gives keeper-b the API (19787), Postgres (15432) and
 *     Redis (16379) on the server's own loopback. Nothing else on that server is touched.
 * Logs: the terminal and ~/.giftavo/<chain>/logs/stack-<time>.log (every line passes the logger's redaction).
 * Stop with Ctrl-C (it stops only what it started).
 */
import { mkdirSync, writeFileSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { TESTNET_PAYMASTER_DEPOSIT_WEI } from "../../packages/config/testnet-gas.ts";
import { makeCtx } from "../../src/lib/ctx.ts";
import { network, settings, GIFTAVO_HOME, PORTS } from "../../src/lib/config.ts";
import { openKey, openKeystoreRaw, type Role } from "../../src/lib/keys.ts";
import { logger, addLogSink } from "../../src/lib/log.ts";
import { logSink, memorySink } from "../../src/lib/alerts.ts";
import { MockEmail } from "../../src/lib/email.ts";
import { HttpSupplier } from "../../src/card/supplier.ts";
import { startMockSupplier, type IssueMode } from "../../src/card/mock-supplier.ts";
import { API_IDLE_TIMEOUT_S, createApp } from "../../src/api/server.ts";
import { ser } from "../../src/api/router.ts";
import { buildServices, buildIndexer, buildNotifier, buildKeeper, localPermits, type Keys } from "../../src/wiring.ts";
import { startAlto } from "../bundler/alto.ts";
import { privateRpc } from "../../src/lib/rpc.ts";

export const CONTROL_PORT = Number(process.env.CONTROL_PORT || 9796); // another port only for a rehearsal beside a live stack
export const SUPPLIER_PORT = Number(process.env.SUPPLIER_PORT || 9792);
const ROLES: Role[] = ["policy-signer", "relayer", "guard-signer", "order-signer", "fulfilment-operator", "paymaster-signer", "guardian-1", "keeper-a"];

const net = network();
if (net === "mainnet") throw new Error("the stack is for test chains only");
const s = settings();
const home = join(GIFTAVO_HOME, net === "local" ? "local" : String(s.chainId));
mkdirSync(join(home, "logs"), { recursive: true, mode: 0o700 });
const logFile = join(home, "logs", `stack-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
addLogSink((l) => appendFileSync(logFile, l + "\n"));
const log = logger("stack");

if (net === "testnet" && !s.aa?.paymaster) throw new Error("no paymaster in deployments/46630-aa.json: run scripts/testnet/paymaster.sh first");
if (net !== "local" && !existsSync(s.kekFile)) throw new Error(`no vault key at ${s.kekFile}: run GIFTAVO_NETWORK=${net} bun scripts/keys/make-vault-key.ts first`);

// keys first, at hidden prompts (testnet), before anything starts
const keys: Keys = {};
for (const r of ROLES) keys[r] = await openKey(net, r);
const bundlerKey = net === "testnet" ? (await openKeystoreRaw("bundler")).key : null;

const children: ChildProcess[] = [];
const email = new MockEmail();
const alerts = memorySink();
const supplier = startMockSupplier({ port: SUPPLIER_PORT });
const ctx = await makeCtx({
  migrate: true,
  email,
  sinks: [logSink(), alerts],
  supplier: new HttpSupplier("mock", supplier.url, "mock", supplier.secret),
});
const svc = buildServices(ctx, keys);
const keeperToken = randomBytes(24).toString("hex");
const tokenFile = join(home, "keeper-api-token");
writeFileSync(tokenFile, keeperToken, { mode: 0o600 });
Bun.serve({ hostname: "127.0.0.1", port: ctx.s.apiPort, idleTimeout: API_IDLE_TIMEOUT_S, fetch: createApp(svc, { keeperToken }).fetch });
supplier.setWebhookUrl(`http://127.0.0.1:${ctx.s.apiPort}/webhooks/supplier`);
log.info("API listening", { port: ctx.s.apiPort, network: net, schema: ctx.s.dbSchema });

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
const floatTarget = BigInt(process.env.SUPPLIER_FLOAT_TARGET ?? "100000000000"); // 100,000 USDG; the mock holds 50,000
loop("card", 5_000, async () => {
  await svc.card.processPending();
  await svc.card.reconcile();
  await svc.card.deleteOldPii();
  await svc.card.checkFloat(floatTarget);
});
const ix = buildIndexer(ctx, keys);
loop("indexer", 2_000, () => ix.fast());
loop("prices", 5_000, () => ix.slow());
await buildNotifier(ctx).start(Number(process.env.NOTIFIER_EVERY_MS ?? 5_000));
const targets = {
  gasWei: BigInt(process.env.GAS_TARGET_WEI ?? "20000000000000000"),
  paymasterWei: BigInt(process.env.PAYMASTER_TARGET_WEI ?? TESTNET_PAYMASTER_DEPOSIT_WEI.toString()),
};
const keeperA = buildKeeper(ctx, "keeper-a", keys["keeper-a"]!, localPermits(svc), keys, targets);
loop("keeper-a", 15_000, () => keeperA.cycle());

if (bundlerKey) {
  const b = startAlto({ key: bundlerKey, rpc: privateRpc(ctx.s.chainId) ?? ctx.s.rpc, entryPoint: s.aa!.entryPoint, blockTimeMs: 4_000 });
  children.push(b);
  b.on("exit", (code) => log.error("the bundler stopped", { code }));
  log.info("bundler starting", { port: 9791 });
}

// test control (loopback, bearer token): what the flow runner needs to see of the mock providers
const controlToken = randomBytes(24).toString("hex");
writeFileSync(join(home, "control-token"), controlToken, { mode: 0o600 });
Bun.serve({
  hostname: "127.0.0.1",
  port: CONTROL_PORT,
  fetch: async (req) => {
    if (req.headers.get("authorization") !== `Bearer ${controlToken}`) return new Response("no", { status: 401 });
    const u = new URL(req.url);
    const j = (v: unknown) => Response.json(ser(v));
    if (u.pathname === "/mailbox") return j(email.outbox);
    if (u.pathname === "/alerts") return j(alerts.sent);
    if (u.pathname === "/supplier/next" && req.method === "POST") return j(supplier.setNext(u.searchParams.get("mode") as IssueMode) ?? true);
    if (u.pathname === "/supplier/float" && req.method === "POST") return j(supplier.setFloat(BigInt(u.searchParams.get("v") ?? "0")) ?? true);
    if (u.pathname === "/supplier/emailed") return j(supplier.cardsEmailed(u.searchParams.get("order") ?? undefined));
    if (u.pathname === "/info") return j({ network: net, chainId: ctx.s.chainId, schema: ctx.s.dbSchema, keyPrefix: ctx.kp, logFile, keeperTokenFile: tokenFile });
    return new Response("unknown", { status: 404 });
  },
});

// keeper-b link (testnet): token to the server, reverse tunnel for the API, Postgres and Redis
let stopping = false;
// keeper-b's host is the ssh name in KEEPER_B_HOST (.env); without it the link is off and says so
const keeperBHost = process.env.KEEPER_B_HOST;
if (net === "testnet" && process.env.KEEPER_B_LINK !== "0" && !keeperBHost) log.warn("keeper-b link off: KEEPER_B_HOST (the ssh name of keeper-b's host) is not set in .env");
if (net === "testnet" && process.env.KEEPER_B_LINK !== "0" && keeperBHost) {
  const host = keeperBHost;
  const cp = spawnSync("bash", ["-c", `ssh -o BatchMode=yes ${host} 'umask 077; mkdir -p ~/.giftavo && cat > ~/.giftavo/keeper-api-token' < "$0"`, tokenFile], { stdio: ["ignore", "ignore", "pipe"] });
  if (cp.status !== 0) log.error("could not copy the keeper API token to keeper-b's host", { host });
  // the paymaster record (public addresses) for keeper-b's paymaster deposit alert; written after setup-server.sh ran
  const aaFile = `${import.meta.dir}/../../contracts/deployments/${ctx.s.chainId}-aa.json`;
  if (existsSync(aaFile)) spawnSync("bash", ["-c", `ssh -o BatchMode=yes ${host} 'cat > ~/giftavo/contracts/deployments/${ctx.s.chainId}-aa.json' < "$0"`, aaFile], { stdio: "ignore" });
  const pg = new URL(ctx.s.databaseUrl);
  // the tunnel is reopened whenever it closes (a network blip, a server-side timeout); keeper-b's Redis and database
  // clients reconnect by themselves once it is back
  let opens = 0;
  const openTunnel = () => {
    const tunnel = spawn("ssh", ["-N", "-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=15", "-o", "ServerAliveCountMax=3",
      "-R", `127.0.0.1:19787:127.0.0.1:${ctx.s.apiPort}`,
      "-R", `127.0.0.1:15432:${pg.hostname === "localhost" ? "127.0.0.1" : pg.hostname}:${pg.port || "5432"}`,
      "-R", `127.0.0.1:16379:127.0.0.1:${new URL(ctx.s.redisUrl).port || "6379"}`, host], { stdio: ["ignore", "ignore", "pipe"] });
    let why = "";
    tunnel.stderr?.on("data", (d: Buffer) => (why = (why + d.toString()).slice(-300)));
    children.push(tunnel);
    tunnel.on("exit", (code) => {
      if (stopping) return;
      log.error("the keeper-b tunnel closed: reopening it in 5 s", { exit: String(code), ssh: why.trim().split("\n").pop() ?? "" });
      setTimeout(openTunnel, 5_000);
    });
    log.info(opens++ === 0 ? "keeper-b link up" : "keeper-b link reopened", { host, ports: "19787 API, 15432 Postgres, 16379 Redis on the server's loopback" });
  };
  openTunnel();
}

const stop = () => {
  stopping = true;
  for (const c of children) c.kill("SIGTERM");
  supplier.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
log.info("stack up", { api: `http://127.0.0.1:${ctx.s.apiPort}/status`, supplier: SUPPLIER_PORT, control: CONTROL_PORT, log: logFile });
console.log(`\nGiftavo services are up on ${net}. Status page: http://127.0.0.1:${ctx.s.apiPort}/status  (leave this terminal open; Ctrl-C stops them)\n`);
