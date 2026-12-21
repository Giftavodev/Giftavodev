/**
 * Telegram alert sink (playbook 06 section 1 and 06b). Routing (owner setup 2026-12-20): the alert group ("Alert Test",
 * testChatId) gets errors and risk alarms only, with their CLEARED lines; the staff group (staffChatId) gets everything
 * else, information posts included, and never an alarm.
 * OFF until the owner sets it up: nothing is sent unless ~/.giftavo/teambot/settings.json has "alertsEnabled": true,
 * two different group ids, and the bot token: TELEGRAM_BOT_TOKEN in the repo's .env (mode 600, typed at a hidden prompt:
 * scripts/telegram/save-token.sh), a token file of mode 600, or on the server the systemd credential teambot-token.
 *
 * The look (owner decision 2026-12-20, N-023: Alert Test is shared by every project, so every post names the project and
 * the chain), plain short lines:
 *   🟡 ALERT · name            (🔴 for the serious ones: act now)
 *   Project: Giftavo
 *   Chain: Robinhood Chain Testnet (46630)
 *   What happened: one or two plain sentences.
 *   Tx: explorer link          (only when the alert is about a transaction)
 *   What to do: what
 * and when it ends: 🟢 CLEARED · name with the same Project and Chain lines. A serious alert still open repeats every
 * 30 minutes with "Still open after Xm."
 * No full addresses: known ones become role names or token symbols, anything else 0x1234…abcd. Every text passes the
 * redact step. The token is never printed, logged or written: errors carry only Telegram's status and description.
 * Delivery: at most 18 messages a minute per group; a 429 waits Telegram's retry_after (+1 s, at least 1 s, default 5 s);
 * network errors back off 2 s, 4 s, 6 s; 4 tries. A post that still fails stays in the outbox (Redis) and is sent on
 * the next flush: a failed post is never lost.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type Redis from "ioredis";
import { GIFTAVO_HOME } from "./config.ts";
import { redact } from "./log.ts";
import { logger } from "./log.ts";
import { SERIOUS, type AlertSink, type Post, type Severity } from "./alerts.ts";
import { credentialFile } from "./keys.ts";
import { MAINNET, TESTNET } from "../../packages/config/chains.ts";

/** Which project and chain a post comes from (the first lines of every post). */
export type AlertOrigin = { project: string; chain: string; explorer: string | null };
export function alertOrigin(chainId: number): AlertOrigin {
  const c = chainId === MAINNET.id ? MAINNET : chainId === TESTNET.id ? TESTNET : null;
  return { project: "Giftavo", chain: c ? `${c.name} (${c.id})` : `Local chain (${chainId})`, explorer: c ? c.explorer : null };
}

export const TEAMBOT_SETTINGS = join(GIFTAVO_HOME, "teambot", "settings.json");
/** `token` is only ever held in memory (from TELEGRAM_BOT_TOKEN); it is never written to the settings file. */
export type TeambotSettings = { enabled?: boolean; alertsEnabled?: boolean; tokenFile?: string; token?: string; testChatId?: string; staffChatId?: string };

/** The shape of a BotFather token (digits, a colon, the secret part). */
export const BOT_TOKEN_RE = /^[0-9]{6,12}:[A-Za-z0-9_-]{30,}$/;

/** Every reason the alert sink stays off. Empty means it may send. */
export function telegramRefusals(st: TeambotSettings | null): string[] {
  const r: string[] = [];
  if (!st) return ["no settings file: Telegram alerts are off"];
  if (st.alertsEnabled !== true) r.push('"alertsEnabled" is not true: Telegram alerts are off');
  if (st.token !== undefined) {
    if (!BOT_TOKEN_RE.test(st.token)) r.push("the bot token (TELEGRAM_BOT_TOKEN or the teambot-token credential) does not look like a bot token (save it again)");
  } else if (!st.tokenFile || !existsSync(st.tokenFile)) r.push("no bot token (scripts/telegram/save-token.sh)");
  else if ((statSync(st.tokenFile).mode & 0o077) !== 0) r.push("the token file must be readable by its owner only (chmod 600)");
  if (!st.testChatId || !st.staffChatId) r.push("both group ids are needed (the alert group and the staff group)");
  else if (st.testChatId === st.staffChatId) r.push("the alert group and the staff group are the same group: refused (playbook 06)");
  return r;
}

/** The settings file. The token: on the server from systemd (credential teambot-token, read into memory: systemd hands
 *  credentials over as 0440 root with an ACL for the service, in a folder only that unit can open, so the mode-600
 *  file check does not apply to it); else TELEGRAM_BOT_TOKEN from the repo's .env (Bun loads it); else the settings'
 *  token file. */
export function loadTeambotSettings(file = TEAMBOT_SETTINGS, env: Record<string, string | undefined> = process.env): TeambotSettings | null {
  if (!existsSync(file)) return null;
  const { token: _never, ...st } = JSON.parse(readFileSync(file, "utf8")) as TeambotSettings;
  const cred = credentialFile("teambot-token");
  if (cred) return { ...st, token: readFileSync(cred, "utf8").trim() };
  const t = env.TELEGRAM_BOT_TOKEN?.trim();
  return t ? { ...st, token: t } : st;
}

/** Who acts, Cofer's fixed sentences (06b section 1). */
export const WHO = {
  dev: "Dev checks.",
  now: "Tell the owner and the dev at once.",
  topUp: (what: string) => `Top up the ${what}.`,
} as const;

/** lower-dash names (06b): "balance:keeper-a" → "balance-keeper-a"; an address in a key becomes its label. */
export function alertName(key: string, label: (a: string) => string): string {
  return key
    .replace(/0x[0-9a-fA-F]{40}/g, (a) => label(a))
    .replace(/[:_\s]+/g, "-")
    .replace(/[^A-Za-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

/** Known addresses become their names; anything else 0x1234…abcd (06b: no full addresses). */
export function shortenAddresses(text: string, labels: Map<string, string>): string {
  return text.replace(/0x[0-9a-fA-F]{40}/g, (a) => labels.get(a.toLowerCase()) ?? `${a.slice(0, 6)}…${a.slice(-4)}`);
}

export function whoActs(key: string, severity: Severity): string | null {
  if (severity === "info") return "Nothing to do: for information.";
  const bal = /^balance:(.+)$/.exec(key);
  if (bal) return SERIOUS.has(severity) ? `${WHO.topUp(bal[1]!)} ${WHO.now}` : WHO.topUp(bal[1]!);
  return SERIOUS.has(severity) ? WHO.now : WHO.dev;
}

/** The explorer link for a transaction hash; nothing for anything that is not exactly a hash. */
export function txLink(tx: string | undefined, origin: AlertOrigin): string | null {
  if (!tx || !/^0x[0-9a-fA-F]{64}$/.test(tx)) return null;
  return origin.explorer ? `${origin.explorer}/tx/${tx}` : tx;
}

export function formatAlert(p: Post, labels: Map<string, string>, origin: AlertOrigin): string {
  const label = (a: string) => labels.get(a.toLowerCase()) ?? `${a.slice(2, 6)}`;
  const name = alertName(p.key, label);
  const icon = SERIOUS.has(p.severity) ? "🔴" : "🟡";
  const what = shortenAddresses(redact(p.text), labels);
  const todo = p.todo !== undefined ? shortenAddresses(redact(p.todo), labels) : whoActs(p.key, p.severity);
  const lines = [`${icon} ALERT · ${name}`, `Project: ${origin.project}`, `Chain: ${origin.chain}`, `What happened: ${what}`];
  const link = txLink(p.tx, origin);
  if (link) lines.push(`Tx: ${link}`);
  if (todo) lines.push(`What to do: ${todo}`);
  if (p.openForMin !== undefined) lines.push(`Still open after ${p.openForMin}m.`);
  return lines.join("\n");
}

/** The one-off set-up test alert: the same look as a real alarm. */
export const TEST_ALERT: Post = { key: "setup-test", severity: "low", text: "Test alert from the set-up. Nothing is wrong.", todo: "Nothing: this is a test." };

export function formatCleared(key: string, labels: Map<string, string>, origin: AlertOrigin): string {
  return [`🟢 CLEARED · ${alertName(key, (a) => labels.get(a.toLowerCase()) ?? a.slice(2, 6))}`, `Project: ${origin.project}`, `Chain: ${origin.chain}`].join("\n");
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Outgoing = { id: string; chat: string; text: string };

export class TelegramSink implements AlertSink {
  readonly name = "telegram";
  readonly log = logger("telegram");
  readonly #token: string;
  readonly #sent = new Map<string, number[]>(); // per chat: send times in the last minute
  #flushing: Promise<void> | null = null;

  constructor(
    st: TeambotSettings,
    readonly redis: Redis,
    readonly prefix: string,
    readonly labels: Map<string, string> = new Map(),
    readonly fetchFn: Fetch = fetch,
    readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    readonly perMinute = 18,
    readonly origin: AlertOrigin = alertOrigin(0),
  ) {
    const refused = telegramRefusals(st);
    if (refused.length) throw new Error(`Telegram alerts are off: ${refused.join("; ")}`);
    this.#token = st.token ?? readFileSync(st.tokenFile!, "utf8").trim();
    this.alertChat = st.testChatId!;
    this.staffChat = st.staffChatId!;
  }
  readonly alertChat: string;
  readonly staffChat: string;

  get #outbox() {
    return `${this.prefix}tg:outbox`;
  }

  /** Errors and risk alarms to the alert group; an information post (severity info) to the staff group. */
  async send(p: Post) {
    await this.#enqueue(p.severity === "info" ? this.staffChat : this.alertChat, formatAlert(p, this.labels, this.origin));
  }

  async cleared(key: string) {
    await this.#enqueue(this.alertChat, formatCleared(key, this.labels, this.origin));
  }

  /** A plain line to the alert group (set-up posts, the pinned guide). */
  async alertGroup(text: string) {
    await this.#enqueue(this.alertChat, shortenAddresses(redact(text), this.labels));
  }

  /** Everything that is not an alert goes to the staff group (06 section 1). */
  async staff(text: string) {
    await this.#enqueue(this.staffChat, shortenAddresses(redact(text), this.labels));
  }

  /** Saved first (a crash never loses it), then the outbox is flushed in order. */
  async #enqueue(chat: string, text: string) {
    const o: Outgoing = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, chat, text };
    await this.redis.rpush(this.#outbox, JSON.stringify(o));
    await this.flush();
  }

  /** Sends what waits in the outbox, oldest first; stops at the first post that still fails (kept for next time). */
  async flush(): Promise<void> {
    if (this.#flushing) return this.#flushing;
    this.#flushing = (async () => {
      try {
        for (;;) {
          const head = await this.redis.lindex(this.#outbox, 0);
          if (!head) return;
          const o = JSON.parse(head) as Outgoing;
          if (!(await this.#deliver(o))) return;
          await this.redis.lpop(this.#outbox);
        }
      } finally {
        this.#flushing = null;
      }
    })();
    return this.#flushing;
  }

  async #budget(chat: string) {
    const now = Date.now();
    const times = (this.#sent.get(chat) ?? []).filter((t) => now - t < 60_000);
    if (times.length >= this.perMinute) await this.sleep(60_000 - (now - times[0]!) + 50);
    times.push(Date.now());
    this.#sent.set(chat, times.filter((t) => Date.now() - t < 60_000));
  }

  async #deliver(o: Outgoing): Promise<boolean> {
    const backoff = [2_000, 4_000, 6_000];
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.#budget(o.chat);
      let res: Response;
      try {
        res = await this.fetchFn(`https://api.telegram.org/bot${this.#token}/sendMessage`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chat_id: o.chat, text: o.text, disable_web_page_preview: true }),
          signal: AbortSignal.timeout(15_000),
        });
      } catch {
        if (attempt < 3) await this.sleep(backoff[attempt]!);
        continue;
      }
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string; parameters?: { retry_after?: number } };
      if (j.ok) return true;
      if (res.status === 429) {
        const wait = Math.max(1, (j.parameters?.retry_after ?? 4) + 1) * 1000;
        await this.sleep(wait);
        continue;
      }
      // a refusal (bad chat id, bot not in the group): logged without the token, kept in the outbox
      this.log.error("Telegram refused a post", { status: res.status, description: (j.description ?? "").split(this.#token).join("[token]").slice(0, 200) });
      return false;
    }
    this.log.error("Telegram could not be reached (sendMessage): the post stays in the outbox");
    return false;
  }
}

/** The sink for a service, or null while Telegram alerts are off (the reason is logged once, never a secret). */
export function telegramSinkFor(redis: Redis, prefix: string, labels: Map<string, string>, origin: AlertOrigin, file = TEAMBOT_SETTINGS): TelegramSink | null {
  const st = loadTeambotSettings(file);
  const refused = telegramRefusals(st);
  if (refused.length) {
    logger("telegram").info("Telegram alerts are off", { reason: refused[0] });
    return null;
  }
  return new TelegramSink(st!, redis, prefix, labels, fetch, undefined, undefined, origin);
}
