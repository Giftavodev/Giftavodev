/**
 * Card supplier adapter (Backend 5 card-order-svc, "Card rail pattern"): one interface, so the supplier can be replaced
 * without touching anything else. The supplier's name appears only in environment configuration (CARD_SUPPLIER).
 * Card number, security code and expiry never reach Giftavo: the supplier emails them to the recipient; Giftavo keeps
 * the supplier's reference, the status and the amount. Webhooks are authenticated (HMAC over timestamp and body) and
 * refused on replay (timestamp window here; event hash stored once in supplier_events by card-order-svc).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type Product = {
  productId: string;
  region: string;
  minUsdg: bigint; // 6 decimals
  maxUsdg: bigint;
  /** the supplier's per-person spending window: at most windowUsdg per windowDays (UNVERIFIED until T10) */
  windowUsdg: bigint;
  windowDays: number;
  rulesText: string;
};

export type IssueRequest = { orderRef: string; productId: string; cardUsdg: bigint; email: string; name: string };
export type IssueResult = { supplierRef: string; status: "issued" | "pending" };
export type SupplierStatus = "issued" | "pending" | "failed" | "cancelled";
export type WebhookEvent = { id: string; kind: "card.issued" | "card.failed"; orderRef: string; supplierRef: string; ts: number };

export interface SupplierAdapter {
  readonly name: string;
  catalog(region: string): Promise<Product[]>;
  quote(productId: string, cardUsdg: bigint): Promise<{ ok: boolean; reason?: string; product?: Product }>;
  issue(r: IssueRequest): Promise<IssueResult>;
  status(supplierRef: string): Promise<SupplierStatus>;
  resend(supplierRef: string): Promise<void>;
  cancel(supplierRef: string): Promise<void>;
  /** the prepaid supplier balance (inventory-first), in USDG units */
  float(): Promise<bigint>;
  verifyWebhook(body: string, headers: Headers): WebhookEvent;
}

export class WebhookRejected extends Error {}

export const WEBHOOK_MAX_SKEW_S = 300;

export function signWebhook(secret: string, ts: number, body: string): string {
  return `t=${ts},v1=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`;
}

export function checkWebhook(secret: string, body: string, header: string | null, nowS: number): WebhookEvent {
  if (!header) throw new WebhookRejected("unsigned webhook");
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);
  if (!m) throw new WebhookRejected("malformed signature");
  const ts = Number(m[1]);
  if (Math.abs(nowS - ts) > WEBHOOK_MAX_SKEW_S) throw new WebhookRejected("webhook outside the time window");
  const want = createHmac("sha256", secret).update(`${ts}.${body}`).digest();
  const got = Buffer.from(m[2]!, "hex");
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new WebhookRejected("bad webhook signature");
  const e = JSON.parse(body) as WebhookEvent;
  if (!e.id || !e.kind || !e.orderRef) throw new WebhookRejected("webhook without an event id");
  return e;
}

/** A supplier reached over HTTP. The mock supplier (src/card/mock-supplier.ts) speaks this API. */
export class HttpSupplier implements SupplierAdapter {
  constructor(
    readonly name: string,
    readonly baseUrl: string,
    readonly apiKey: string,
    readonly webhookSecret: string,
    readonly timeoutMs = 10_000,
  ) {}

  async #call<T>(path: string, body?: unknown): Promise<T> {
    const r = await fetch(`${this.baseUrl}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: body === undefined ? undefined : JSON.stringify(body, (_, v) => (typeof v === "bigint" ? v.toString() : v)),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!r.ok) throw new Error(`supplier ${path}: HTTP ${r.status}`);
    return (await r.json()) as T;
  }

  async catalog(region: string) {
    const raw = await this.#call<Array<Record<string, string | number>>>(`/v1/catalog?region=${encodeURIComponent(region)}`);
    return raw.map((p) => ({
      productId: String(p.productId),
      region: String(p.region),
      minUsdg: BigInt(p.minUsdg!),
      maxUsdg: BigInt(p.maxUsdg!),
      windowUsdg: BigInt(p.windowUsdg!),
      windowDays: Number(p.windowDays),
      rulesText: String(p.rulesText),
    }));
  }

  async quote(productId: string, cardUsdg: bigint) {
    const q = await this.#call<{ ok: boolean; reason?: string }>(`/v1/quote`, { productId, amount: cardUsdg });
    return q;
  }

  async issue(r: IssueRequest) {
    return await this.#call<IssueResult>(`/v1/orders`, { ref: r.orderRef, productId: r.productId, amount: r.cardUsdg, email: r.email, name: r.name });
  }

  async status(ref: string) {
    return (await this.#call<{ status: SupplierStatus }>(`/v1/orders/${encodeURIComponent(ref)}`)).status;
  }

  async resend(ref: string) {
    await this.#call(`/v1/orders/${encodeURIComponent(ref)}/resend`, {});
  }

  async cancel(ref: string) {
    await this.#call(`/v1/orders/${encodeURIComponent(ref)}/cancel`, {});
  }

  async float() {
    return BigInt((await this.#call<{ balance: string }>(`/v1/balance`)).balance);
  }

  verifyWebhook(body: string, headers: Headers) {
    return checkWebhook(this.webhookSecret, body, headers.get("x-supplier-signature"), Math.floor(Date.now() / 1000));
  }
}

export function supplierAdapter(name: string): SupplierAdapter {
  if (name === "mock") {
    const url = process.env.CARD_SUPPLIER_URL || "http://127.0.0.1:0";
    return new HttpSupplier("mock", url, "mock", process.env.CARD_SUPPLIER_WEBHOOK_SECRET || "mock-webhook-secret");
  }
  throw new Error(`card supplier "${name}" is not built yet (SPEC_NOTES N-003; D2 waits for the boss)`);
}
