/**
 * Alerting (Backend 5 keepers; B4; playbook 06b): balances alert at 30% and 10% of their target (keeper and relayer gas,
 * the paymaster deposit, the supplier float), and a keeper with no heartbeat for 10 minutes pages whoever is on call.
 * Alerts go to pluggable sinks: the log, and the Telegram alert group when it is set up (src/lib/telegram.ts).
 * Rules (playbook 06b section 2): one post when an alert starts (or gets worse), one when it ends, never twice in the
 * same state, also across restarts (the state is in Redis); while open, only the most serious ("critical", "page")
 * repeat, every 30 minutes, and only while the condition is still being raised. A clear for something never raised here
 * is not sent. An alert nobody raised again for an hour is treated as ended (it was an event, or its service stopped).
 */
import type Redis from "ioredis";
import { MONITORING } from "../../packages/config/limits.ts";
import { logger } from "./log.ts";

export type Severity = "info" | "low" | "critical" | "page";
/** `tx`: a transaction hash the alert is about (posted as an explorer link). `todo`: overrides the standard "What to do". */
export type Alert = { key: string; severity: Severity; text: string; data?: Record<string, unknown>; tx?: string; todo?: string };
/** A repeat of an open serious alert carries how long it has been open. */
export type Post = Alert & { openForMin?: number };
export type AlertSink = { name: string; send: (a: Post) => Promise<void>; cleared?: (key: string, severity: Severity) => Promise<void> };

export const SERIOUS: ReadonlySet<Severity> = new Set(["critical", "page"]);
const REPEAT_MS = 30 * 60_000;
const STALE_MS = 60 * 60_000;

export function logSink(): AlertSink {
  const log = logger("alerts");
  return {
    name: "log",
    send: async (a) => {
      (a.severity === "info" ? log.info : log.error)(`ALERT ${a.severity}: ${a.text}`, { key: a.key, ...a.data });
    },
  };
}

/** For tests: keeps every alert sent. */
export function memorySink(): AlertSink & { sent: Post[] } {
  const sent: Post[] = [];
  return { name: "memory", sent, send: async (a) => void sent.push(a) };
}

const RANK: Record<Severity, number> = { info: 0, low: 1, critical: 2, page: 3 };

export class Alerts {
  constructor(
    readonly redis: Redis,
    readonly prefix: string,
    readonly sinks: AlertSink[],
    readonly repeatMs = REPEAT_MS,
    readonly staleMs = STALE_MS,
    readonly now: () => number = Date.now,
  ) {}

  async #open(key: string): Promise<{ severity: Severity; opened: number; last: number; seen: number } | null> {
    const k = `${this.prefix}alert:${key}`;
    // a key written by the older code (a plain string with an hour's expiry) is dropped and read as not open
    const h = await this.redis.hgetall(k).catch(async (e: Error) => {
      if (!/WRONGTYPE/.test(e.message)) throw e;
      await this.redis.del(k);
      return {} as Record<string, string>;
    });
    if (!h || !h.severity) return null;
    const v = { severity: h.severity as Severity, opened: Number(h.opened), last: Number(h.last), seen: Number(h.seen) };
    return this.now() - v.seen > this.staleMs ? null : v;
  }

  /** Raises (or keeps raising) an alert. Gives true when something was posted. */
  async raise(a: Alert): Promise<boolean> {
    const k = `${this.prefix}alert:${a.key}`;
    const prev = await this.#open(a.key);
    const t = this.now();
    if (!prev || RANK[a.severity] > RANK[prev.severity]) {
      // state saved before posting, so a restart part way never posts it twice
      await this.redis.hset(k, { severity: a.severity, opened: String(t), last: String(t), seen: String(t) });
      await this.redis.expire(k, 7 * 86_400);
      await Promise.all(this.sinks.map((s) => s.send(a)));
      return true;
    }
    await this.redis.hset(k, { seen: String(t) });
    if (SERIOUS.has(prev.severity) && t - prev.last >= this.repeatMs) {
      await this.redis.hset(k, { last: String(t) });
      const post: Post = { ...a, severity: prev.severity, openForMin: Math.floor((t - prev.opened) / 60_000) };
      await Promise.all(this.sinks.map((s) => s.send(post)));
      return true;
    }
    return false;
  }

  /** The condition is over: one CLEARED post, only for an alert that is open here. */
  async clear(key: string) {
    const prev = await this.#open(key);
    await this.redis.del(`${this.prefix}alert:${key}`);
    if (prev) await Promise.all(this.sinks.map((s) => s.cleared?.(key, prev.severity) ?? Promise.resolve()));
  }

  /** 30% and 10% of target (MONITORING.balanceAlertPct). Gives the level raised, if any. */
  async balance(name: string, balance: bigint, target: bigint, unit: string): Promise<Severity | null> {
    if (target <= 0n) return null;
    const [low, critical] = MONITORING.balanceAlertPct as unknown as [number, number];
    const pct = Number((balance * 10_000n) / target) / 100;
    const sev: Severity | null = pct <= critical ? "critical" : pct <= low ? "low" : null;
    if (!sev) {
      await this.clear(`balance:${name}`);
      return null;
    }
    await this.raise({
      key: `balance:${name}`,
      severity: sev,
      text: `${name} is at ${pct.toFixed(1)}% of its target (${sev === "critical" ? `at or below ${critical}%` : `at or below ${low}%`})`,
      data: { balance: balance.toString(), target: target.toString(), unit },
    });
    return sev;
  }
}
