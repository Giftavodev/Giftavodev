/** The package's test control (src/lib/test-control.ts): test chains only, bearer token, mailbox and alerts across processes. */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Redis from "ioredis";
import { Alerts } from "../../src/lib/alerts.ts";
import { controlApp, controlToken, redisAlertSink, RedisMockEmail, testControlOn } from "../../src/lib/test-control.ts";

class FakeRedis {
  l = new Map<string, string[]>();
  h = new Map<string, Record<string, string>>();
  ttl = new Map<string, number>();
  async rpush(k: string, v: string) { const a = this.l.get(k) ?? []; a.push(v); this.l.set(k, a); return a.length; }
  async ltrim(k: string, start: number, stop: number) { const a = this.l.get(k) ?? []; this.l.set(k, a.slice(start < 0 ? Math.max(0, a.length + start) : start, stop === -1 ? undefined : stop + 1)); return "OK"; }
  async lrange(k: string) { return [...(this.l.get(k) ?? [])]; }
  async expire(k: string, s: number) { this.ttl.set(k, s); return 1; }
  async hgetall(k: string) { return { ...(this.h.get(k) ?? {}) }; }
  async hset(k: string, v: Record<string, string>) { this.h.set(k, { ...(this.h.get(k) ?? {}), ...v }); return 1; }
  async del(k: string) { return this.h.delete(k) ? 1 : 0; }
}
const fake = () => new FakeRedis() as unknown as Redis & FakeRedis;

describe("test control (package on a test chain)", () => {
  test("off unless GIFTAVO_TEST_CONTROL=1; refused on mainnet", () => {
    expect(testControlOn("testnet", {})).toBe(false);
    expect(testControlOn("testnet", { GIFTAVO_TEST_CONTROL: "1" })).toBe(true);
    expect(() => testControlOn("mainnet", { GIFTAVO_TEST_CONTROL: "1" })).toThrow("test chains only");
    expect(testControlOn("mainnet", {})).toBe(false);
  });
  test("mock emails and alerts from any process land in Redis lists (newest 500, 7 days)", async () => {
    const r = fake();
    const mail = new RedisMockEmail(r, "g:");
    for (let i = 0; i < 502; i++) await mail.send({ to: `f${i}@example.org`, subject: "s", text: "t", kind: "scheduled-send" });
    expect(r.l.get("g:test:mailbox")!.length).toBe(500);
    expect(JSON.parse(r.l.get("g:test:mailbox")!.at(-1)!).to).toBe("f501@example.org");
    expect(r.ttl.get("g:test:mailbox")).toBe(7 * 86_400);
    await new Alerts(r, "g:", [redisAlertSink(r, "g:")]).raise({ key: "pauseflag:0x1", severity: "page", text: "QQQ paused" });
    expect(JSON.parse(r.l.get("g:test:alerts")![0]!)).toMatchObject({ key: "pauseflag:0x1", severity: "page" });
  });
  test("answers only with the bearer token; the token file is made once, mode 600; /info lists the service logs", async () => {
    const home = mkdtempSync(join(tmpdir(), "giftavo-ctl-"));
    const token = controlToken(home);
    expect(controlToken(home)).toBe(token);
    expect(statSync(join(home, "control-token")).mode & 0o777).toBe(0o600);
    const logDir = mkdtempSync(join(tmpdir(), "giftavo-logs-"));
    for (const f of ["api.log", "keeper-b.log", "notes.txt"]) writeFileSync(join(logDir, f), "x");
    const r = fake();
    await new RedisMockEmail(r, "g:").send({ to: "a@example.org", subject: "s", text: "t", kind: "claimed" });
    const app = controlApp({ redis: r, kp: "g:", network: "testnet", chainId: 46630, token, logDir });
    const get = (p: string, auth?: string) => app(new Request(`http://x${p}`, auth ? { headers: { authorization: auth } } : {}));
    expect((await get("/mailbox")).status).toBe(401);
    expect((await get("/mailbox", "Bearer wrong")).status).toBe(401);
    expect((await (await get("/mailbox", `Bearer ${token}`)).json())[0].kind).toBe("claimed");
    const info = await (await get("/info", `Bearer ${token}`)).json();
    expect(info.logFiles.map((f: string) => f.split("/").pop()).sort()).toEqual(["api.log", "keeper-b.log"]);
    expect((await get("/nope", `Bearer ${token}`)).status).toBe(404);
  });
});
