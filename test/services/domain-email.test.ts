/** One domain setting (origin, passkey id, CORS, email sender), the Resend and Postmark adapters (N-021), and what a
 *  mainnet service refuses to start without. Nothing here reaches the network: fetch is replaced. */
import { phaseSetting } from "../../packages/config/phases.ts";
import { describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Deployment, domainSetting, mainnetStartProblems, settings } from "../../src/lib/config.ts";
import { EmailFailed, emailAdapter, MockEmail, PostmarkEmail, readKeyFile, ResendEmail } from "../../src/lib/email.ts";
import { createApp } from "../../src/api/server.ts";
import type { Services } from "../../src/api/router.ts";

const KEY = "test-only-" + "k".repeat(24); // a placeholder, not a key (built here so no scanner mistakes it for one)
const keyFile = (mode = 0o600, text = KEY) => {
  const f = join(mkdtempSync(join(tmpdir(), "giftavo-key-")), "email.key");
  writeFileSync(f, `${text}\n`);
  chmodSync(f, mode);
  return f;
};
type Call = { url: string; init: RequestInit };
const fakeFetch = (status: number, json: unknown, calls: Call[] = []) =>
  Object.assign(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(json), { status });
  }, { calls });
const FAKE_DEPLOYMENT = { chainId: 4663, registry: "0x0000000000000000000000000000000000000001" } as unknown as Deployment;
const mail = { to: "friend@example.com", subject: "Someone sent you a gift on Giftavo", text: "secret link body", kind: "scheduled-send" };

describe("GIFTAVO_DOMAIN", () => {
  test("a bare host name, lower-cased; anything with a scheme, path or port is refused", () => {
    expect(domainSetting("Giftavo.Example")).toBe("giftavo.example");
    expect(domainSetting("")).toBeNull();
    for (const bad of ["https://giftavo.example", "giftavo.example/x", "giftavo.example:443", "localhost", "a b.example"]) expect(() => domainSetting(bad)).toThrow("bare host name");
  });
});

describe("mainnet start checks", () => {
  const ok = { network: "mainnet" as const, domain: "giftavo.org", emailProvider: "postmark", cardSpend: false, cardSupplier: "mock" };
  test("ready: a domain, a real email provider, Spend off (the mock supplier is then unused)", () => {
    expect(mainnetStartProblems(ok)).toEqual([]);
  });
  test("no domain, the mock email, or Spend on with the mock supplier: each named", () => {
    const p = mainnetStartProblems({ ...ok, domain: null, emailProvider: "mock", cardSpend: true });
    expect(p.length).toBe(3);
    expect(p.join(" ")).toContain("GIFTAVO_DOMAIN");
    expect(p.join(" ")).toContain("EMAIL_PROVIDER is mock");
    expect(p.join(" ")).toContain("CARD_SPEND is on");
  });
  test("a domain other than giftavo.org is refused on mainnet (N-022: the passkey domain never changes)", () => {
    expect(mainnetStartProblems({ ...ok, domain: "giftavo.example" }).join(" ")).toContain("the mainnet domain is giftavo.org");
  });
  test("mainnet settings default to giftavo.org for the passkey id, claim links, CORS and the sender; testnet keeps no domain", () => {
    const keep = { ...process.env };
    try {
      delete process.env.GIFTAVO_DOMAIN; delete process.env.PUBLIC_ORIGIN; delete process.env.EMAIL_FROM;
      process.env.GIFTAVO_NETWORK = "mainnet"; process.env.CONFIRM_MAINNET = "4663";
      const m = settings({ deployment: FAKE_DEPLOYMENT, aa: null });
      expect([m.domain, m.passkeyRpId, m.publicOrigin, m.corsOrigins, m.emailFrom]).toEqual(["giftavo.org", "giftavo.org", "https://giftavo.org", ["https://giftavo.org"], "Giftavo <gifts@giftavo.org>"]);
      process.env.GIFTAVO_NETWORK = "testnet";
      const t = settings({ deployment: FAKE_DEPLOYMENT, aa: null });
      expect([t.domain, t.publicOrigin, t.passkeyRpId]).toEqual([null, "http://127.0.0.1:5186", "127.0.0.1"]);
    } finally {
      for (const k of ["GIFTAVO_NETWORK", "CONFIRM_MAINNET"]) delete process.env[k];
      Object.assign(process.env, keep);
    }
  });
  test("test chains are never held back", () => {
    expect(mainnetStartProblems({ ...ok, network: "testnet", domain: null, emailProvider: "mock" })).toEqual([]);
  });
});

describe("email adapters", () => {
  test("the mock stays the default", () => {
    expect(emailAdapter("mock")).toBeInstanceOf(MockEmail);
  });
  test("Resend: bearer key, from, to, subject, text; the id comes back", async () => {
    const f = fakeFetch(200, { id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" });
    const r = await new ResendEmail(KEY, "Giftavo <gifts@giftavo.example>", f).send(mail);
    expect(r.id).toBe("4ef9a417-02e9-4d39-ad75-9611e0fcc33c");
    const c = f.calls[0]!;
    expect(c.url).toBe("https://api.resend.com/emails");
    expect((c.init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(String(c.init.body))).toEqual({ from: "Giftavo <gifts@giftavo.example>", to: ["friend@example.com"], subject: mail.subject, text: mail.text });
  });
  test("Postmark: server token header, outbound stream; ErrorCode 0 and a MessageID mean sent", async () => {
    const f = fakeFetch(200, { MessageID: "b7bc2f4a-e38e-4336-af7d-e6c392c2f817", ErrorCode: 0 });
    const r = await new PostmarkEmail(KEY, "gifts@giftavo.example", f).send(mail);
    expect(r.id).toBe("b7bc2f4a-e38e-4336-af7d-e6c392c2f817");
    const c = f.calls[0]!;
    expect(c.url).toBe("https://api.postmarkapp.com/email");
    expect((c.init.headers as Record<string, string>)["x-postmark-server-token"]).toBe(KEY);
    expect(JSON.parse(String(c.init.body))).toEqual({ From: "gifts@giftavo.example", To: "friend@example.com", Subject: mail.subject, TextBody: mail.text, MessageStream: "outbound" });
  });
  test("a refusal throws with the status and a short code only: no key, address or body", async () => {
    for (const a of [new ResendEmail(KEY, "gifts@giftavo.example", fakeFetch(403, { name: "validation_error", message: `bad ${mail.to}` })), new PostmarkEmail(KEY, "gifts@giftavo.example", fakeFetch(422, { ErrorCode: 300, Message: `bad ${mail.to}` }))]) {
      const e = await a.send(mail).then(() => null, (x) => x as Error);
      expect(e).toBeInstanceOf(EmailFailed);
      for (const secret of [KEY, mail.to, mail.text]) expect(e!.message).not.toContain(secret);
      expect(e!.message).toMatch(/HTTP 4\d\d/);
    }
  });
  test("Postmark answering 200 with a non-zero ErrorCode is a failure, not a send", async () => {
    const e = await new PostmarkEmail(KEY, "gifts@giftavo.example", fakeFetch(200, { MessageID: "x", ErrorCode: 406 })).send(mail).then(() => null, (x) => x as Error);
    expect(e).toBeInstanceOf(EmailFailed);
  });
  test("the key file must be mode 600 and hold one key; a provider needs a key file and a sender", () => {
    expect(readKeyFile(keyFile())).toBe(KEY);
    expect(() => readKeyFile(keyFile(0o644))).toThrow("chmod 600");
    expect(() => readKeyFile(keyFile(0o600, "two words"))).toThrow("one API key");
    expect(() => emailAdapter("resend", { from: "gifts@giftavo.example" })).toThrow("EMAIL_API_KEY_FILE");
    // the Resend key from .env (RESEND_API_KEY) is used only for Resend and only without a key file
    expect(emailAdapter("resend", { key: KEY, from: "gifts@giftavo.org" })).toBeInstanceOf(ResendEmail);
    expect(() => emailAdapter("postmark", { key: KEY, from: "gifts@giftavo.org" })).toThrow("EMAIL_API_KEY_FILE");
    expect(emailAdapter("mock", { key: KEY })).toBeInstanceOf(MockEmail);
    expect(() => emailAdapter("postmark", { keyFile: keyFile() })).toThrow("EMAIL_FROM");
    expect(() => emailAdapter("sendgrid", {})).toThrow("mock, resend or postmark");
    expect(emailAdapter("postmark", { keyFile: keyFile(), from: "gifts@giftavo.example" })).toBeInstanceOf(PostmarkEmail);
  });
});

describe("the API's config route and CORS", () => {
  const s = { network: "mainnet", chainId: 4663, publicOrigin: "https://giftavo.example", passkeyRpId: "giftavo.example", corsOrigins: ["https://giftavo.example"], cardSpend: false, geoHeader: "cf-ipcountry", rpc: "https://private.example/k", phase: phaseSetting("mainnet", undefined), aa: null, deployment: { escrow: "0x01", usdg: "0x02", permit2: "0x03", registry: "0x04", group: "0x05", recurring: "0x06", redeemer: "0x07", fees: "0x08", router: "0x09", tokens: [], tickers: [], indexFromBlock: 0 } };
  const app = createApp({ ctx: { s } } as unknown as Services);
  test("/config gives the origin, the passkey domain and Spend off", async () => {
    const r = await app.request("/config");
    const c = await r.json();
    expect({ network: c.network, chainId: c.chainId, origin: c.origin, passkeyRpId: c.passkeyRpId, spend: c.spend }).toEqual({ network: "mainnet", chainId: 4663, origin: "https://giftavo.example", passkeyRpId: "giftavo.example", spend: false });
    // mainnet unset: phase 1, the public RPC only
    expect([c.phase.name, c.phase.formats.bundle, c.phase.giftMaxCents, c.rpc]).toEqual(["1", false, 10_000, "https://rpc.mainnet.chain.robinhood.com"]);
  });
  test("only the public origin gets CORS headers", async () => {
    const good = await app.request("/trpc/catalog.tokens", { method: "OPTIONS", headers: { origin: "https://giftavo.example", "access-control-request-method": "POST" } });
    expect(good.headers.get("access-control-allow-origin")).toBe("https://giftavo.example");
    const bad = await app.request("/trpc/catalog.tokens", { method: "OPTIONS", headers: { origin: "https://giftavo-claim.example", "access-control-request-method": "POST" } });
    expect(bad.headers.get("access-control-allow-origin")).toBeNull();
  });
});
