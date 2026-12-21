/**
 * Email adapter (Backend 5 notifier). Providers (owner decision N-021): Resend or Postmark on mainnet, the mock on
 * testnet. Emails never carry card data. Only a "send it for me" email carries a link secret (Backend 9, phishing
 * clones), and no adapter ever logs a body, an address or the API key.
 *   EMAIL_PROVIDER     mock | resend | postmark
 *   EMAIL_API_KEY_FILE the provider's API key, alone in a file of mode 600 (typed at a hidden prompt on the server)
 *   RESEND_API_KEY     on the Mac: the Resend key in the repo's .env (mode 600, typed at a hidden prompt:
 *                      scripts/email/save-resend-key.sh); used only when EMAIL_PROVIDER=resend and no key file is set
 *   EMAIL_FROM         the sender, for example "Giftavo <gifts@example.com>" (defaults from GIFTAVO_DOMAIN)
 */
import { readFileSync, statSync } from "node:fs";
import { keccak256, toHex } from "viem";
import { logger } from "./log.ts";

export type Email = { to: string; subject: string; text: string; kind: string };
export type EmailAdapter = { name: string; send: (e: Email) => Promise<{ id: string }> };

/** The mock provider: keeps sent mail in memory (tests read it) and logs only the kind and a hash. */
export class MockEmail implements EmailAdapter {
  readonly name = "mock";
  readonly outbox: Email[] = [];
  readonly log = logger("email-mock");
  failNext = 0;
  async send(e: Email) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("mock email provider: temporary failure");
    }
    this.outbox.push(e);
    const id = keccak256(toHex(`${e.to}|${e.subject}|${this.outbox.length}`)).slice(0, 18);
    this.log.info("email accepted", { kind: e.kind, id });
    return { id };
  }
}

export class EmailFailed extends Error {}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** Reads an API key from its own file, refusing a file others can read. The key is never logged. */
export function readKeyFile(file: string): string {
  const st = statSync(file);
  if ((st.mode & 0o077) !== 0) throw new Error(`${file} must be readable by its owner only (chmod 600)`);
  const k = readFileSync(file, "utf8").trim();
  if (k.length < 8 || /\s/.test(k)) throw new Error(`${file} does not hold one API key`);
  return k;
}

/** Shared by both providers: one POST with a time limit; on failure only the HTTP status and the provider's short
 *  error code go into the error (never the key, the address or the body). */
abstract class HttpEmail implements EmailAdapter {
  abstract readonly name: string;
  readonly log = logger("email");
  constructor(
    readonly key: string,
    readonly from: string,
    readonly fetchFn: Fetch = fetch,
    readonly timeoutMs = 15_000,
  ) {
    if (!/^[^<>\n]*<?[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}>?$/.test(from)) throw new Error("EMAIL_FROM must be an address, optionally with a name");
  }
  abstract request(e: Email): { url: string; headers: Record<string, string>; body: unknown };
  abstract idOf(json: Record<string, unknown>): string | undefined;
  abstract errorCode(json: Record<string, unknown>): string;

  async send(e: Email) {
    const { url, headers, body } = this.request(e);
    let r: Response;
    try {
      r = await this.fetchFn(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (x) {
      throw new EmailFailed(`${this.name}: not reachable (${(x as Error).name})`);
    }
    const json = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    const id = this.idOf(json);
    if (!r.ok || !id) throw new EmailFailed(`${this.name}: refused, HTTP ${r.status} ${this.errorCode(json)}`.trim());
    this.log.info("email accepted", { kind: e.kind, provider: this.name, id: id.slice(0, 18) });
    return { id };
  }
}

/** Resend: POST https://api.resend.com/emails, bearer key; answers { id }. */
export class ResendEmail extends HttpEmail {
  readonly name = "resend";
  request(e: Email) {
    return { url: "https://api.resend.com/emails", headers: { authorization: `Bearer ${this.key}` }, body: { from: this.from, to: [e.to], subject: e.subject, text: e.text } };
  }
  idOf(j: Record<string, unknown>) {
    return typeof j.id === "string" ? j.id : undefined;
  }
  errorCode(j: Record<string, unknown>) {
    return typeof j.name === "string" ? j.name.replace(/[^\w-]/g, "").slice(0, 40) : "";
  }
}

/** Postmark: POST https://api.postmarkapp.com/email, server token header; answers { MessageID, ErrorCode }. */
export class PostmarkEmail extends HttpEmail {
  readonly name = "postmark";
  request(e: Email) {
    return { url: "https://api.postmarkapp.com/email", headers: { "x-postmark-server-token": this.key }, body: { From: this.from, To: e.to, Subject: e.subject, TextBody: e.text, MessageStream: "outbound" } };
  }
  idOf(j: Record<string, unknown>) {
    return typeof j.MessageID === "string" && Number(j.ErrorCode ?? 0) === 0 ? j.MessageID : undefined;
  }
  errorCode(j: Record<string, unknown>) {
    return j.ErrorCode !== undefined ? `code ${Number(j.ErrorCode)}` : "";
  }
}

export type EmailSettings = { from?: string; keyFile?: string; key?: string; fetchFn?: Fetch };

export function emailAdapter(name: string, o: EmailSettings = {}): EmailAdapter {
  if (name === "mock") return new MockEmail();
  if (name !== "resend" && name !== "postmark") throw new Error(`EMAIL_PROVIDER must be mock, resend or postmark (got ${name})`);
  const envKey = name === "resend" && !o.keyFile ? o.key?.trim() : undefined;
  if (!o.keyFile && !envKey) throw new Error(`EMAIL_PROVIDER=${name} needs EMAIL_API_KEY_FILE (the API key alone in a 600 file)${name === "resend" ? " or RESEND_API_KEY in .env" : ""}`);
  if (!o.from) throw new Error(`EMAIL_PROVIDER=${name} needs EMAIL_FROM or GIFTAVO_DOMAIN`);
  const key = envKey ?? readKeyFile(o.keyFile!);
  return name === "resend" ? new ResendEmail(key, o.from, o.fetchFn) : new PostmarkEmail(key, o.from, o.fetchFn);
}
