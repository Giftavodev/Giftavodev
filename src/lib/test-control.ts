/**
 * The test control for the production package on a test chain (the server on 46630, 2026-12-20): what the flow runner
 * (scripts/testnet/flows.ts) reads while the services run as separate systemd units. The Mac stack
 * (scripts/testnet/stack.ts) has its own in one process; this one works across processes through Giftavo's Redis.
 *   GIFTAVO_TEST_CONTROL=1   switches it on (in /etc/giftavo/giftavo.env); refused on mainnet
 *   TEST_CONTROL_PORT        default 9796, on 127.0.0.1 only; served by the API unit
 * With it on:
 *   - the mock email provider also keeps each email in a Redis list (test chains only; the mock still sends nothing),
 *   - every alert any service raises is also kept in a Redis list,
 *   - GET /mailbox, GET /alerts and GET /info answer with a bearer token (GIFTAVO_HOME/<chain>/control-token, mode 600).
 * Both lists keep the newest 500 entries for 7 days. Never on mainnet: mainnet emails are real (N-021) and the lists
 * would hold link secrets.
 */
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes, timingSafeEqual } from "node:crypto";
import type Redis from "ioredis";
import type { AlertSink } from "./alerts.ts";
import { MockEmail, type Email } from "./email.ts";
import type { Network } from "./config.ts";

const KEEP = 500;
const TTL_S = 7 * 86_400;

export function testControlOn(network: Network, env: Record<string, string | undefined> = process.env): boolean {
  if (env.GIFTAVO_TEST_CONTROL !== "1") return false;
  if (network === "mainnet") throw new Error("GIFTAVO_TEST_CONTROL is for test chains only: remove it from the mainnet settings");
  return true;
}

const push = async (redis: Redis, key: string, v: unknown) => {
  await redis.rpush(key, JSON.stringify(v));
  await redis.ltrim(key, -KEEP, -1);
  await redis.expire(key, TTL_S);
};

/** The mock provider that also keeps each email in Redis, so the flow runner can read it from another process. */
export class RedisMockEmail extends MockEmail {
  constructor(readonly redis: Redis, readonly kp: string) {
    super();
  }
  override async send(e: Email) {
    const r = await super.send(e);
    await push(this.redis, `${this.kp}test:mailbox`, { to: e.to, kind: e.kind, subject: e.subject, text: e.text, at: Date.now() });
    return r;
  }
}

/** Every alert raised, kept in Redis for the flow runner. */
export function redisAlertSink(redis: Redis, kp: string): AlertSink {
  return { name: "test-list", send: async (a) => push(redis, `${kp}test:alerts`, { key: a.key, severity: a.severity, text: a.text, at: Date.now() }) };
}

/** The bearer token file, made once (mode 600). */
export function controlToken(home: string): string {
  const f = join(home, "control-token");
  if (!existsSync(f)) {
    mkdirSync(home, { recursive: true, mode: 0o700 });
    writeFileSync(f, randomBytes(24).toString("hex"), { mode: 0o600 });
  }
  chmodSync(f, 0o600);
  return readFileSync(f, "utf8").trim();
}

export type ControlOptions = { redis: Redis; kp: string; network: Network; chainId: number; token: string; logDir: string | null };

/** The control's answers (a fetch handler, so tests need no port). */
export function controlApp(o: ControlOptions) {
  const want = Buffer.from(`Bearer ${o.token}`);
  const list = async (k: string) => (await o.redis.lrange(`${o.kp}test:${k}`, 0, -1)).map((x) => JSON.parse(x));
  const j = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
  return async (req: Request): Promise<Response> => {
    const got = Buffer.from(req.headers.get("authorization") ?? "");
    if (got.length !== want.length || !timingSafeEqual(got, want)) return j({ error: "unauthorized" }, 401);
    const u = new URL(req.url);
    if (req.method === "GET" && u.pathname === "/mailbox") return j(await list("mailbox"));
    if (req.method === "GET" && u.pathname === "/alerts") return j(await list("alerts"));
    if (req.method === "GET" && u.pathname === "/info") {
      const logFiles = o.logDir && existsSync(o.logDir) ? readdirSync(o.logDir).filter((f) => f.endsWith(".log")).map((f) => join(o.logDir!, f)) : [];
      return j({ network: o.network, chainId: o.chainId, keyPrefix: o.kp, logFiles, logFile: logFiles[0] ?? null });
    }
    return j({ error: "not found" }, 404);
  };
}
