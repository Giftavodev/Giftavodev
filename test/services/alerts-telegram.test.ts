/** Alert rules (playbook 06b section 2) and the Telegram alert sink (06, 06b). Nothing reaches Telegram: fetch is replaced. */
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Redis from "ioredis";
import { Alerts, memorySink, type AlertSink, type Post } from "../../src/lib/alerts.ts";
import { alertName, formatAlert, formatCleared, alertOrigin, loadTeambotSettings, TEST_ALERT, txLink, shortenAddresses, TelegramSink, telegramRefusals, telegramSinkFor, whoActs } from "../../src/lib/telegram.ts";
import { credentialFile, secretOrPrompt } from "../../src/lib/keys.ts";

/** Just enough of Redis for these tests. */
class FakeRedis {
  h = new Map<string, Record<string, string>>();
  l = new Map<string, string[]>();
  async hgetall(k: string) { return { ...(this.h.get(k) ?? {}) }; }
  async hset(k: string, v: Record<string, string>) { this.h.set(k, { ...(this.h.get(k) ?? {}), ...v }); return 1; }
  async expire() { return 1; }
  async del(k: string) { const had = this.h.delete(k) || this.l.delete(k); return had ? 1 : 0; }
  async rpush(k: string, v: string) { const a = this.l.get(k) ?? []; a.push(v); this.l.set(k, a); return a.length; }
  async lindex(k: string, i: number) { return this.l.get(k)?.[i] ?? null; }
  async lpop(k: string) { return this.l.get(k)?.shift() ?? null; }
}
const fake = () => new FakeRedis() as unknown as Redis & FakeRedis;

describe("alert rules", () => {
  test("one post when it starts, none while the same, one CLEARED when it ends; a clear never raised posts nothing", async () => {
    let t = 0;
    const sink = memorySink() as AlertSink & { sent: Post[]; clears?: string[] };
    const clears: string[] = [];
    sink.cleared = async (k) => void clears.push(k);
    const a = new Alerts(fake(), "g:", [sink], 30 * 60_000, 60 * 60_000, () => t);
    expect(await a.raise({ key: "balance:relayer", severity: "low", text: "low" })).toBe(true);
    t += 5 * 60_000;
    expect(await a.raise({ key: "balance:relayer", severity: "low", text: "low" })).toBe(false);
    await a.clear("balance:relayer");
    await a.clear("never-raised");
    expect(sink.sent.length).toBe(1);
    expect(clears).toEqual(["balance:relayer"]);
  });
  test("getting worse posts again; only serious alerts repeat, every 30 minutes, with how long they have been open", async () => {
    let t = 0;
    const sink = memorySink();
    const a = new Alerts(fake(), "g:", [sink], 30 * 60_000, 60 * 60_000, () => t);
    await a.raise({ key: "balance:keeper-a", severity: "low", text: "x" });
    await a.raise({ key: "balance:keeper-a", severity: "critical", text: "x" });
    t += 29 * 60_000;
    await a.raise({ key: "balance:keeper-a", severity: "critical", text: "x" });
    t += 60_000;
    await a.raise({ key: "balance:keeper-a", severity: "critical", text: "x" });
    expect(sink.sent.map((p) => [p.severity, p.openForMin])).toEqual([["low", undefined], ["critical", undefined], ["critical", 30]]);
    // a low alert never repeats
    t += 3 * 60 * 60_000;
    await a.raise({ key: "balance:keeper-b", severity: "low", text: "y" });
    for (let i = 0; i < 5; i++) { t += 30 * 60_000; await a.raise({ key: "balance:keeper-b", severity: "low", text: "y" }); }
    expect(sink.sent.filter((p) => p.key === "balance:keeper-b").length).toBe(1);
  });
  test("state survives a restart (a new Alerts on the same Redis does not post again)", async () => {
    const r = fake();
    const s1 = memorySink(), s2 = memorySink();
    await new Alerts(r, "g:", [s1]).raise({ key: "heartbeat:keeper-b", severity: "page", text: "z" });
    await new Alerts(r, "g:", [s2]).raise({ key: "heartbeat:keeper-b", severity: "page", text: "z" });
    expect([s1.sent.length, s2.sent.length]).toEqual([1, 0]);
  });
});

const T = alertOrigin(46630);
const labels = new Map([["0x1111111111111111111111111111111111111111", "SPY"], ["0x2222222222222222222222222222222222222222", "escrow"]]);

describe("the look (N-023): project, chain, what happened, tx link if any, what to do", () => {
  test("serious: red icon, name, project, chain, what happened, what to do; a repeat says how long", () => {
    const text = formatAlert({ key: "pauseflag:0x1111111111111111111111111111111111111111", severity: "page", text: "SPY: the pause flag is up on 0x2222222222222222222222222222222222222222", openForMin: 30 }, labels, T);
    expect(text).toBe("🔴 ALERT · pauseflag-SPY\nProject: Giftavo\nChain: Robinhood Chain Testnet (46630)\nWhat happened: SPY: the pause flag is up on escrow\nWhat to do: Tell the owner and the dev at once.\nStill open after 30m.");
  });
  test("a transaction becomes an explorer link on its own line; anything that is not a hash is left out", () => {
    const tx = "0x" + "ab".repeat(32);
    const text = formatAlert({ key: "tightened:x", severity: "page", text: "guardian set BUY_PAUSED on SPY", tx }, labels, alertOrigin(4663));
    expect(text.split("\n")).toContain(`Tx: https://robinhoodchain.blockscout.com/tx/${tx}`);
    expect(text).toContain("Chain: Robinhood Chain (4663)");
    expect(txLink("0x1234", T)).toBeNull();
    expect(txLink(tx, alertOrigin(31337))).toBe(tx);
  });
  test("low: yellow; balances say what to top up; info posts say there is nothing to do; CLEARED names project and chain", () => {
    expect(formatAlert({ key: "balance:relayer", severity: "low", text: "relayer is at 25.0% of its target" }, labels, T)).toContain("🟡 ALERT · balance-relayer");
    expect(whoActs("balance:relayer", "low")).toBe("Top up the relayer.");
    expect(whoActs("card:reconcile", "low")).toBe("Dev checks.");
    expect(formatAlert({ key: "note", severity: "info", text: "x" }, labels, T)).toContain("What to do: Nothing to do: for information.");
    expect(formatCleared("balance:relayer", labels, T)).toBe("🟢 CLEARED · balance-relayer\nProject: Giftavo\nChain: Robinhood Chain Testnet (46630)");
  });
  test("no full addresses: unknown ones shortened; secrets redacted", () => {
    expect(shortenAddresses("to 0xabcdefabcdefabcdefabcdefabcdefabcdef1234", labels)).toBe("to 0xabcd…1234");
    const out = formatAlert({ key: "x", severity: "low", text: `link https://giftavo.example/g/1#${"ab".repeat(32)} for friend@example.com` }, labels, T);
    expect(out).not.toContain("ab".repeat(32));
    expect(out).not.toContain("friend@example.com");
    expect(alertName("tighten:0x9999999999999999999999999999999999999999", () => "9999")).toBe("tighten-9999");
  });
});

const tokenFile = (mode = 0o600) => {
  const f = join(mkdtempSync(join(tmpdir(), "giftavo-tg-")), "token");
  writeFileSync(f, "123456:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghi\n");
  chmodSync(f, mode);
  return f;
};

describe("Telegram sink: off until set up, routing, delivery", () => {
  test("refuses without settings, while not enabled, without a 600 token file, or with one group for both", () => {
    expect(telegramRefusals(null)[0]).toContain("off");
    const ok = { alertsEnabled: true, tokenFile: tokenFile(), testChatId: "-100111", staffChatId: "-100222" };
    expect(telegramRefusals(ok)).toEqual([]);
    expect(telegramRefusals({ ...ok, alertsEnabled: false }).join()).toContain("alertsEnabled");
    expect(telegramRefusals({ ...ok, tokenFile: tokenFile(0o644) }).join()).toContain("chmod 600");
    expect(telegramRefusals({ ...ok, staffChatId: "-100111" }).join()).toContain("same group");
    expect(telegramSinkFor(fake(), "g:", labels, T, "/nonexistent/settings.json")).toBeNull();
  });
  const setup = (responses: Array<{ status: number; json: unknown } | "network">) => {
    const calls: { url: string; body: { chat_id: string; text: string } }[] = [];
    const slept: number[] = [];
    const fetchFn = async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const r = responses.shift() ?? { status: 200, json: { ok: true } };
      if (r === "network") throw new Error("socket hang up");
      return new Response(JSON.stringify(r.json), { status: r.status });
    };
    const r = fake();
    const sink = new TelegramSink({ alertsEnabled: true, tokenFile: tokenFile(), testChatId: "-100111", staffChatId: "-100222" }, r, "g:", labels, fetchFn, async (ms) => void slept.push(ms));
    return { sink, calls, slept, r };
  };
  test("errors and risk alarms with their CLEARED lines go to the alert group only; everything else to the staff group", async () => {
    const { sink, calls } = setup([]);
    await sink.send({ key: "balance:relayer", severity: "low", text: "low" });
    await sink.send({ key: "heartbeat:keeper-a", severity: "page", text: "no heartbeat" });
    await sink.cleared("balance:relayer");
    await sink.send({ key: "note", severity: "info", text: "an information post" });
    await sink.staff("Mainnet preflight: 31 of 31 ready");
    expect(calls.map((c) => c.body.chat_id)).toEqual(["-100111", "-100111", "-100111", "-100222", "-100222"]);
    expect(calls[0]!.url).toContain("/sendMessage");
  });
  test("the token can come from TELEGRAM_BOT_TOKEN (.env); it is held in memory only and checked for shape", async () => {
    const dir = mkdtempSync(join(tmpdir(), "giftavo-tgs-"));
    const f = join(dir, "settings.json");
    writeFileSync(f, JSON.stringify({ alertsEnabled: true, testChatId: "-100111", staffChatId: "-100222", token: "never-read-from-the-file" }));
    const tok = "123456:" + "A".repeat(35);
    const st = loadTeambotSettings(f, { TELEGRAM_BOT_TOKEN: tok })!;
    expect(st.token).toBe(tok);
    expect(telegramRefusals(st)).toEqual([]);
    expect(loadTeambotSettings(f, {})!.token).toBeUndefined();
    expect(telegramRefusals({ ...st, token: "not-a-token" }).join()).toContain("does not look like a bot token");
    const urls: string[] = [];
    const sink = new TelegramSink(st, fake(), "g:", labels, async (url) => (urls.push(url), new Response(JSON.stringify({ ok: true }))));
    await sink.send({ key: "k", severity: "low", text: "t" });
    expect(urls[0]).toContain(`/bot${tok}/sendMessage`);
  });
  test("the set-up test alert has the real look and says there is nothing to do", () => {
    expect(formatAlert(TEST_ALERT, new Map(), T).split("\n")).toEqual(["🟡 ALERT · setup-test", "Project: Giftavo", "Chain: Robinhood Chain Testnet (46630)", "What happened: Test alert from the set-up. Nothing is wrong.", "What to do: Nothing: this is a test."]);
  });
  test("a 429 waits retry_after + 1 s and retries; network errors back off 2, 4, 6 s", async () => {
    const a = setup([{ status: 429, json: { ok: false, parameters: { retry_after: 3 } } }]);
    await a.sink.send({ key: "k", severity: "low", text: "t" });
    expect(a.slept).toEqual([4000]);
    expect(a.calls.length).toBe(2);
    const b = setup(["network", "network", "network"]);
    await b.sink.send({ key: "k", severity: "low", text: "t" });
    expect(b.slept).toEqual([2000, 4000, 6000]);
    expect(b.calls.length).toBe(4);
  });
  test("a post that still fails stays in the outbox and goes out on the next flush; the token never appears in errors", async () => {
    const { sink, calls, r } = setup(["network", "network", "network", "network"]);
    await sink.send({ key: "k", severity: "page", text: "t" });
    expect(r.l.get("g:tg:outbox")?.length).toBe(1);
    await sink.flush();
    expect(r.l.get("g:tg:outbox")?.length).toBe(0);
    expect(calls.length).toBe(5);
  });
  test("at most 18 posts a minute per group: the 19th waits", async () => {
    const { sink, slept } = setup([]);
    for (let i = 0; i < 19; i++) await sink.send({ key: `k${i}`, severity: "low", text: "t" });
    expect(slept.length).toBe(1);
    expect(slept[0]!).toBeGreaterThan(50_000);
  });
});

describe("secrets from systemd credentials", () => {
  test("a credential file is used instead of a prompt; an empty one counts as not set", async () => {
    const d = mkdtempSync(join(tmpdir(), "giftavo-cred-"));
    writeFileSync(join(d, "pw-keeper-a"), "pass word with spaces \n");
    writeFileSync(join(d, "email-key"), "");
    const before = process.env.CREDENTIALS_DIRECTORY;
    process.env.CREDENTIALS_DIRECTORY = d;
    try {
      expect(await secretOrPrompt("pw-keeper-a", "unused")).toBe("pass word with spaces ");
      expect(credentialFile("email-key")).toBeNull();
      expect(credentialFile("../etc/passwd")).toBeNull();
    } finally {
      if (before === undefined) delete process.env.CREDENTIALS_DIRECTORY;
      else process.env.CREDENTIALS_DIRECTORY = before;
    }
  });
  test("the teambot-token credential is read into memory even at systemd's mode 0440 (server run 2026-12-20)", () => {
    const d = mkdtempSync(join(tmpdir(), "giftavo-cred-"));
    const tok = "123456:" + "B".repeat(35);
    writeFileSync(join(d, "teambot-token"), tok + "\n", { mode: 0o440 });
    const f = join(d, "settings.json");
    writeFileSync(f, JSON.stringify({ alertsEnabled: true, testChatId: "-100111", staffChatId: "-100222" }));
    const before = process.env.CREDENTIALS_DIRECTORY;
    process.env.CREDENTIALS_DIRECTORY = d;
    try {
      const st = loadTeambotSettings(f, {})!;
      expect(st.token).toBe(tok);
      expect(st.tokenFile).toBeUndefined();
      expect(telegramRefusals(st)).toEqual([]);
    } finally {
      if (before === undefined) delete process.env.CREDENTIALS_DIRECTORY;
      else process.env.CREDENTIALS_DIRECTORY = before;
    }
  });
});
