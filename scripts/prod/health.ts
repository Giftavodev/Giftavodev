#!/usr/bin/env bun
/**
 * Health check for the Giftavo services on the server (docs/DEPLOY-PROD.md), run every minute by giftavo-health.timer
 * as the giftavo user. Holds no key. It checks each Giftavo unit, the API, the bundler, heartbeats, how far the
 * indexer is behind, disk and memory, and raises or clears alerts (log, and the Telegram alert group once set up).
 * systemd restarts a failed unit by itself (Restart=on-failure); this check says when that is not enough.
 *   bun scripts/prod/health.ts            one round; prints one line per check; exit 0
 *   bun scripts/prod/health.ts --strict   exit 1 if a serious check fails: a unit down, the API or the bundler not
 *                                         answering (the install box rolls back on it; a fresh indexer catching up
 *                                         or a late heartbeat does not roll a release back)
 * Names (playbook 06b style): unit-down-<unit>, api-down, bundler-down, heartbeat-late-<service>, indexer-behind,
 * disk-low (under 10% free, clears at 12%), memory-high (over 90%, clears under 85%).
 */
import { statfsSync, readFileSync } from "node:fs";
import Redis from "ioredis";
import { Alerts, logSink, type AlertSink, type Severity } from "../../src/lib/alerts.ts";
import { alertOrigin, telegramSinkFor } from "../../src/lib/telegram.ts";
import { MAINNET, TESTNET } from "../../packages/config/chains.ts";
import { MONITORING } from "../../packages/config/limits.ts";

export const UNITS = ["postgres", "redis", "api", "indexer", "notifier", "keeper-a", "keeper-b", "bundler", "web"] as const;
export type Check = { key: string; ok: boolean; severity: Severity; text: string; okText?: string };

/** The pure part: given what was observed, which checks pass. Tested without a server. */
export function evaluate(o: {
  units: Record<string, string>;
  apiOk: boolean;
  bundlerOk: boolean;
  beats: Record<string, string> | null;
  head: number | null;
  indexedTo: number | null;
  diskFreePct: number;
  memUsedPct: number;
  wasDiskLow: boolean;
  wasMemHigh: boolean;
}): Check[] {
  const c: Check[] = [];
  for (const u of UNITS) {
    const st = o.units[u] ?? "unknown";
    c.push({ key: `unit-down-${u}`, ok: st === "active", severity: "critical", text: `the giftavo-${u} service is ${st}`, okText: `giftavo-${u} is running` });
  }
  c.push({ key: "api-down", ok: o.apiOk, severity: "critical", text: "the API does not answer on 127.0.0.1:9787/health", okText: "the API answers" });
  c.push({ key: "bundler-down", ok: o.bundlerOk, severity: "critical", text: "the bundler does not answer on 127.0.0.1:9791", okText: "the bundler answers" });
  for (const [n, v] of Object.entries(o.beats ?? {})) {
    if (n === "claim-relayer") continue; // the relayer beats only when it relays a claim
    c.push({ key: `heartbeat-late-${n}`, ok: v === "ok", severity: "low", text: `${n}: ${v}` });
  }
  // about 5 blocks a second (measured on 46630, 2026-12-19: 110 blocks in 22 s): 5 minutes behind is about 1,500 blocks
  const behind = o.head !== null && o.indexedTo !== null ? o.head - o.indexedTo : null;
  c.push({ key: "indexer-behind", ok: behind === null || behind <= 1_500, severity: "low", text: `the indexer is ${behind ?? "?"} blocks behind the chain` });
  const diskLow = o.wasDiskLow ? o.diskFreePct < 12 : o.diskFreePct < 10;
  c.push({ key: "disk-low", ok: !diskLow, severity: "low", text: `${o.diskFreePct.toFixed(1)}% disk free` });
  const memHigh = o.wasMemHigh ? o.memUsedPct >= 85 : o.memUsedPct > 90;
  c.push({ key: "memory-high", ok: !memHigh, severity: "low", text: `${o.memUsedPct.toFixed(1)}% memory in use` });
  return c;
}

async function observe(redis: Redis, prefix: string) {
  const units: Record<string, string> = {};
  for (const u of UNITS) units[u] = Bun.spawnSync(["systemctl", "is-active", `giftavo-${u}`]).stdout.toString().trim() || "unknown";
  const get = (url: string, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  const apiOk = await get("http://127.0.0.1:9787/health").then((r) => r.ok, () => false);
  const st = (await get("http://127.0.0.1:9787/status.json").then((r) => r.json(), () => null)) as { services?: Record<string, string>; head?: string | number | null; indexedTo?: string | null } | null;
  const bundlerOk = await get("http://127.0.0.1:9791", { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"eth_supportedEntryPoints","params":[]}' }).then(async (r) => r.ok && /0x[0-9a-fA-F]{40}/.test(await r.text()), () => false);
  const fs = statfsSync("/var/lib/giftavo");
  const mem = readFileSync("/proc/meminfo", "utf8");
  const kb = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(mem)?.[1] ?? 0);
  const was = async (k: string) => Boolean(await redis.exists(`${prefix}alert:${k}`));
  return {
    units,
    apiOk,
    bundlerOk,
    beats: st?.services ?? null,
    head: st?.head !== undefined && st?.head !== null ? Number(st.head) : null,
    indexedTo: st?.indexedTo ? Number(st.indexedTo) : null,
    diskFreePct: (fs.bavail / fs.blocks) * 100,
    memUsedPct: (1 - kb("MemAvailable") / Math.max(1, kb("MemTotal"))) * 100,
    wasDiskLow: await was("disk-low"),
    wasMemHigh: await was("memory-high"),
  };
}

if (import.meta.main) {
  const redis = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", { db: 7, maxRetriesPerRequest: 2 });
  const prefix = process.env.GIFTAVO_HEALTH_PREFIX || "giftavo:health:";
  const net = process.env.GIFTAVO_NETWORK;
  const tg = telegramSinkFor(redis, prefix, new Map(), alertOrigin(net === "mainnet" ? MAINNET.id : net === "testnet" ? TESTNET.id : 31337));
  const sinks: AlertSink[] = tg ? [logSink(), tg] : [logSink()];
  const alerts = new Alerts(redis, prefix, sinks);
  const checks = evaluate(await observe(redis, prefix));
  for (const c of checks) {
    console.log(c.ok ? `ok   ${c.okText ?? c.text}` : `FAIL ${c.key}: ${c.text}`);
    if (c.ok) await alerts.clear(c.key);
    else await alerts.raise({ key: c.key, severity: c.severity, text: c.text });
  }
  if (tg) await tg.flush();
  redis.disconnect();
  const failed = checks.filter((c) => !c.ok);
  const serious = failed.filter((c) => c.severity === "critical");
  console.log(`health: ${checks.length - failed.length} of ${checks.length} ok, ${serious.length} serious (heartbeat limit ${MONITORING.keeperHeartbeatMissS / 60} min)`);
  if (process.argv.includes("--strict") && serious.length) process.exit(1);
}
