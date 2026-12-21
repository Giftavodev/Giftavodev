#!/usr/bin/env bun
/**
 * Telegram alert set-up (playbook 06 and 06b). Run by the owner only; nothing here runs on its own.
 *   bun scripts/telegram/setup.ts --token-file <path>                    where the token was saved (the server:
 *                                                                        /etc/giftavo/secrets/teambot-token, by
 *                                                                        giftavo-secret); can go with the line below
 *   bun scripts/telegram/setup.ts --alert-chat <id> --staff-chat <id>   record the two groups (alerts stay off)
 *   bun scripts/telegram/setup.ts --enable-alerts | --disable-alerts      switch the alert sink on or off
 *   bun scripts/telegram/setup.ts --status                               what is set (never the token)
 *   bun scripts/telegram/setup.ts --test-posts                           the setup posts to the ALERT group only
 *                                                                        (06b section 7): a "can post" line, a fake
 *                                                                        SETUP_TEST alert and its CLEARED line
 *   bun scripts/telegram/setup.ts --find-chats                           the groups the bot can see (title and id),
 *                                                                        from its recent updates; sends nothing
 *   bun scripts/telegram/setup.ts --test-alert [--chain 46630|4663]      ONE test alert to the ALERT group only, in
 *                                                                        the real look (project, chain, what happened,
 *                                                                        what to do); default chain: testnet
 *   bun scripts/telegram/setup.ts --site-live <https url> [--chain ...]  ONE "the site is live" post to the ALERT group
 *                                                                        only, in the same look (owner-authorised
 *                                                                        announcement, N-032); checks the URL answers first
 * The alert group is "Alert Test" (testChatId): errors and risk alarms only; the staff group gets everything else and
 * never an alarm. The two ids must differ. The token comes from TELEGRAM_BOT_TOKEN in .env (scripts/telegram/save-token.sh),
 * a token file, or the server's systemd credential; it is never printed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import Redis from "ioredis";
import { MAINNET, TESTNET } from "../../packages/config/chains.ts";
import { alertOrigin, formatAlert, formatCleared, loadTeambotSettings, TEST_ALERT, TEAMBOT_SETTINGS, TelegramSink, telegramRefusals, type TeambotSettings } from "../../src/lib/telegram.ts";
import type { Post } from "../../src/lib/alerts.ts";

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const origin = alertOrigin(opt("chain") === String(MAINNET.id) || (!opt("chain") && process.env.GIFTAVO_NETWORK === "mainnet") ? MAINNET.id : TESTNET.id);
const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const st: TeambotSettings = loadTeambotSettings() ?? { enabled: false, alertsEnabled: false, tokenFile: "", testChatId: "", staffChatId: "", ...(envToken ? { token: envToken } : {}) };
// the token itself is never written to the settings file
const save = () => {
  const { token: _t, ...keep } = st;
  mkdirSync(dirname(TEAMBOT_SETTINGS), { recursive: true, mode: 0o700 });
  writeFileSync(TEAMBOT_SETTINGS, JSON.stringify(keep, null, 2) + "\n", { mode: 0o600 });
  chmodSync(TEAMBOT_SETTINGS, 0o600);
};
const hasToken = () => st.token !== undefined || Boolean(st.tokenFile && existsSync(st.tokenFile));
const token = () => st.token ?? readFileSync(st.tokenFile!, "utf8").trim();
/** One Bot API call; errors carry Telegram's status and description only, never the token. */
const api = async <T>(method: string, body: Record<string, unknown> = {}): Promise<T> => {
  const t = token();
  const r = await fetch(`https://api.telegram.org/bot${t}/${method}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) }).catch((e: Error) => {
    throw new Error(`Telegram could not be reached (${method}): ${e.name}`);
  });
  const j = (await r.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!j.ok) throw new Error(`Telegram refused ${method}: HTTP ${r.status} ${(j.description ?? "").split(t).join("[token]").slice(0, 160)}`);
  return j.result as T;
};
const chatId = (v: string | undefined, what: string) => {
  if (!v || !/^-?\d{5,20}$/.test(v)) { console.error(`STOP: ${what} must be a Telegram chat id (digits, groups start with -100). Nothing was changed.`); process.exit(1); }
  return v;
};

if (opt("token-file") !== undefined) {
  const tf = opt("token-file")!;
  if (!tf.startsWith("/") || !existsSync(tf)) { console.error("STOP: --token-file needs the full path of a saved token file. Nothing was changed."); process.exit(1); }
  st.tokenFile = tf;
  mkdirSync(dirname(TEAMBOT_SETTINGS), { recursive: true, mode: 0o700 });
  save();
  console.log("Token file recorded (the token itself is not read here and never shown). Alerts are still off.");
  if (opt("alert-chat") === undefined && opt("staff-chat") === undefined) process.exit(0);
}
if (opt("alert-chat") !== undefined || opt("staff-chat") !== undefined) {
  if (!hasToken()) { console.error("STOP: save the token first: bash scripts/telegram/save-token.sh. Nothing was changed."); process.exit(1); }
  const a = chatId(opt("alert-chat"), "--alert-chat"), s = chatId(opt("staff-chat"), "--staff-chat");
  if (a === s) { console.error("STOP: the alert group and the staff group must be different groups (playbook 06). Nothing was changed."); process.exit(1); }
  Object.assign(st, { testChatId: a, staffChatId: s });
  save();
  console.log("Groups recorded. Alerts are still off until --enable-alerts.");
} else if (args.includes("--enable-alerts") || args.includes("--disable-alerts")) {
  st.alertsEnabled = args.includes("--enable-alerts");
  const refused = telegramRefusals(st);
  if (st.alertsEnabled && refused.length) { console.error(`STOP: ${refused.join("; ")}. Nothing was changed.`); process.exit(1); }
  save();
  console.log(`Telegram alerts ${st.alertsEnabled ? "ON (from the next service start)" : "OFF"}.`);
} else if (args.includes("--status")) {
  const refused = telegramRefusals(st);
  const tok = st.token !== undefined ? "saved (TELEGRAM_BOT_TOKEN in .env)" : st.tokenFile && existsSync(st.tokenFile) ? "saved (token file)" : "missing";
  console.log(`settings: ${TEAMBOT_SETTINGS}\nalert group: ${st.testChatId || "not set"}\nstaff group: ${st.staffChatId || "not set"}\ntoken: ${tok}\nalerts: ${refused.length ? `off (${refused[0]})` : "ON"}`);
} else if (args.includes("--find-chats")) {
  if (!hasToken()) { console.error("STOP: save the token first: bash scripts/telegram/save-token.sh. Nothing was read."); process.exit(1); }
  type Chat = { id: number; type: string; title?: string };
  type Update = Record<string, { chat?: Chat } | undefined>;
  const me = await api<{ username: string }>("getMe");
  const hook = await api<{ url: string }>("getWebhookInfo");
  if (hook.url) { console.error("STOP: this bot has a webhook set, so its updates cannot be read here. Nothing was changed."); process.exit(1); }
  // no offset: the updates are only read, never marked as handled
  const ups = await api<Update[]>("getUpdates", { limit: 100, timeout: 0, allowed_updates: ["message", "channel_post", "my_chat_member", "chat_member", "edited_message"] });
  const chats = new Map<number, Chat>();
  for (const u of ups) for (const v of Object.values(u)) if (v && typeof v === "object" && v.chat && v.chat.type !== "private") chats.set(v.chat.id, v.chat);
  for (const id of [st.testChatId, st.staffChatId]) {
    if (!id || chats.has(Number(id))) continue;
    const c = await api<Chat>("getChat", { chat_id: id }).catch(() => null);
    if (c) chats.set(c.id, c);
  }
  console.log(`bot: @${me.username}\ngroups it can see (${chats.size}):`);
  for (const c of chats.values()) console.log(`  ${String(c.id).padEnd(16)} ${c.type.padEnd(11)} ${c.title ?? ""}`);
  if (!chats.size) console.log("  none yet: post any message in each group, then run this again");
} else if (args.includes("--site-live")) {
  const url = opt("site-live") ?? "";
  if (!/^https:\/\/[a-z0-9.-]+\/?$/.test(url)) { console.error("STOP: --site-live needs the site's https address, for example https://giftavo.org. Nothing was sent."); process.exit(1); }
  const res = await fetch(url, { redirect: "manual" }).catch(() => null);
  if (!res || res.status !== 200) { console.error(`STOP: ${url} does not answer 200 (got ${res?.status ?? "no answer"}). Nothing was sent.`); process.exit(1); }
  const refused = telegramRefusals({ ...st, alertsEnabled: true });
  if (refused.length) { console.error(`STOP: ${refused.join("; ")}. Nothing was sent.`); process.exit(1); }
  const post: Post = { key: "site-live", severity: "low", text: `${url.replace(/\/$/, "")} is live: the website, with HTTPS, serving this chain's deployment.`, todo: "Nothing: an announcement, not a problem." };
  const r = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", { db: 7, lazyConnect: false, maxRetriesPerRequest: 2 });
  const prefix = `giftavo:site-live:${Date.now()}:`;
  const sink = new TelegramSink({ ...st, alertsEnabled: true }, r, prefix, new Map(), fetch, undefined, undefined, origin);
  process.stdout.write(`sending ONE post to the alert group (${st.testChatId}) only:\n${formatAlert(post, new Map(), origin)}\n\n`);
  await sink.send(post);
  const left = await r.llen(`${prefix}tg:outbox`);
  if (left) await r.del(`${prefix}tg:outbox`);
  r.disconnect();
  if (left) { console.error("FAILED: Telegram did not take the post (see the line above). Nothing else was sent."); process.exit(1); }
  console.log("Sent: one post in the alert group. The staff group got nothing.");
} else if (args.includes("--test-alert")) {
  const refused = telegramRefusals({ ...st, alertsEnabled: true });
  if (refused.length) { console.error(`STOP: ${refused.join("; ")}. Nothing was sent.`); process.exit(1); }
  const text = formatAlert(TEST_ALERT, new Map(), origin);
  const r = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", { db: 7, lazyConnect: false, maxRetriesPerRequest: 2 });
  const prefix = `giftavo:setup-test-alert:${Date.now()}:`;
  const sink = new TelegramSink({ ...st, alertsEnabled: true }, r, prefix, new Map(), fetch, undefined, undefined, origin);
  process.stdout.write(`sending ONE post to the alert group (${st.testChatId}) only:\n${text}\n\n`);
  await sink.send(TEST_ALERT);
  const left = await r.llen(`${prefix}tg:outbox`);
  if (left) await r.del(`${prefix}tg:outbox`); // a one-off test is not kept for a later retry
  r.disconnect();
  if (left) { console.error("FAILED: Telegram did not take the post (see the line above). Nothing else was sent."); process.exit(1); }
  console.log("Sent: one test alert in the alert group. The staff group got nothing.");
} else if (args.includes("--test-posts")) {
  const refused = telegramRefusals({ ...st, alertsEnabled: true });
  if (refused.length) { console.error(`STOP: ${refused.join("; ")}. Nothing was sent.`); process.exit(1); }
  const r = new Redis(process.env.REDIS_URL || "redis://127.0.0.1:6379", { db: 7, lazyConnect: false, maxRetriesPerRequest: 2 });
  const sink = new TelegramSink({ ...st, alertsEnabled: true }, r, "giftavo:setup-test:", new Map(), fetch, undefined, undefined, origin);
  const fake = { key: "SETUP_TEST", severity: "low" as const, text: "A test alert from the set-up. Nothing is wrong." };
  for (const text of ["Giftavo alerts can post here.", formatAlert(fake, new Map(), origin), formatCleared(fake.key, new Map(), origin)]) {
    process.stdout.write(`sending to the alert group:\n${text}\n\n`);
  }
  await sink.alertGroup("Giftavo alerts can post here.");
  await sink.send(fake);
  await sink.cleared(fake.key);
  await sink.flush();
  r.disconnect();
  console.log("Three setup posts sent to the alert group. If they did not arrive: the bot must be a member of that group.");
} else {
  console.error(readFileSync(import.meta.path, "utf8").split("\n").slice(2, 12).join("\n"));
  process.exit(2);
}
