/**
 * The mock card supplier (D1 "supplier adapter against a recorded mock"): a local HTTP server that answers with the
 * recorded responses in mock-supplier.recording.json and sends signed webhooks. Test hooks choose the next issue's
 * behaviour: ok, pending (issued later by webhook), timeout (no answer within the adapter's timeout), fail.
 * It keeps no card data either: the "card email" goes only into its own sent counter.
 */
import { randomUUID, randomBytes } from "node:crypto";
import recording from "./mock-supplier.recording.json" with { type: "json" };
import { signWebhook } from "./supplier.ts";

export type IssueMode = "ok" | "pending" | "timeout" | "fail";

export type MockSupplier = {
  url: string;
  secret: string;
  setNext: (m: IssueMode) => void;
  setWebhookUrl: (u: string) => void;
  orders: Map<string, { ref: string; orderRef: string; status: string; amount: bigint }>;
  cardsEmailed: (orderRef?: string) => number;
  /** sends the webhook for an order (pending orders), as the supplier would */
  completePending: (orderRef: string, ok?: boolean) => Promise<Response>;
  setFloat: (v: bigint) => void;
  stop: () => void;
};

export function startMockSupplier(o: { webhookUrl?: string; timeoutHoldMs?: number; port?: number } = {}): MockSupplier {
  const secret = randomBytes(32).toString("hex");
  const orders = new Map<string, { ref: string; orderRef: string; status: string; amount: bigint }>();
  const queue: IssueMode[] = [];
  let webhookUrl = o.webhookUrl ?? "";
  let emailed = 0;
  const emailedByOrder = new Map<string, number>(); // per order ref, for tests that run several orders at once
  const sent = (orderRef: string) => {
    emailed++;
    emailedByOrder.set(orderRef, (emailedByOrder.get(orderRef) ?? 0) + 1);
  };
  let float = BigInt(recording.float);

  const webhook = async (orderRef: string, ref: string, ok: boolean) => {
    const body = JSON.stringify({ id: randomUUID(), kind: ok ? recording.responses["webhook.issued"].kind : recording.responses["webhook.failed"].kind, orderRef, supplierRef: ref, ts: Math.floor(Date.now() / 1000) });
    return await fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json", "x-supplier-signature": signWebhook(secret, Math.floor(Date.now() / 1000), body) }, body });
  };

  const json = (v: unknown, status = 200) => Response.json(v, { status });
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: o.port ?? 0,
    async fetch(req) {
      const u = new URL(req.url);
      if (req.headers.get("authorization") !== "Bearer mock") return json({ error: "unauthorised" }, 401);
      if (u.pathname === "/v1/catalog") {
        const region = (u.searchParams.get("region") ?? "").toUpperCase();
        return json(recording.catalog.filter((p) => p.regions.includes(region)).map(({ regions: _, ...p }) => ({ ...p, region })));
      }
      if (u.pathname === "/v1/balance") return json({ balance: float.toString() });
      if (u.pathname === "/v1/quote") {
        const b = (await req.json()) as { productId: string; amount: string };
        const p = recording.catalog.find((x) => x.productId === b.productId);
        if (!p) return json(recording.responses["quote.unknown"]);
        if (BigInt(b.amount) < BigInt(p.minUsdg)) return json(recording.responses["quote.below"]);
        if (BigInt(b.amount) > BigInt(p.maxUsdg)) return json(recording.responses["quote.above"]);
        return json(recording.responses["quote.ok"]);
      }
      if (u.pathname === "/v1/orders" && req.method === "POST") {
        const b = (await req.json()) as { ref: string; productId: string; amount: string; email: string; name: string };
        const again = orders.get(b.ref);
        if (again) return json({ supplierRef: again.ref, status: again.status }); // the order ref is an idempotency key
        const mode = queue.shift() ?? "ok";
        if (mode === "fail") return json({ error: "issue refused" }, 422);
        const ref = `sup_${randomUUID()}`;
        const amount = BigInt(b.amount);
        if (amount > float) return json({ error: "float too low" }, 422);
        float -= amount;
        const status = mode === "pending" ? "pending" : "issued";
        orders.set(b.ref, { ref, orderRef: b.ref, status, amount });
        if (status === "issued") {
          sent(b.ref);
          if (webhookUrl) setTimeout(() => void webhook(b.ref, ref, true).catch(() => {}), mode === "timeout" ? (o.timeoutHoldMs ?? 3_000) + 200 : 50);
        }
        if (mode === "timeout") {
          // as a real gateway timeout: the card was made, but the answer never reaches the caller in time
          await Bun.sleep(o.timeoutHoldMs ?? 3_000);
          return json({ error: "gateway timeout" }, 504);
        }
        return json({ supplierRef: ref, ...(mode === "pending" ? recording.responses["issue.pending"] : recording.responses["issue.ok"]) });
      }
      const m = /^\/v1\/orders\/([^/]+)(\/(resend|cancel))?$/.exec(u.pathname);
      if (m) {
        const ord = [...orders.values()].find((x) => x.ref === decodeURIComponent(m[1]!));
        if (!ord) return json({ status: "failed" });
        if (m[3] === "resend") {
          sent(ord.orderRef);
          return json({ ok: true });
        }
        if (m[3] === "cancel") {
          ord.status = "cancelled";
          return json({ ok: true });
        }
        return json({ status: ord.status });
      }
      return json({ error: "not found" }, 404);
    },
  });

  return {
    url: `http://127.0.0.1:${server.port}`,
    secret,
    orders,
    setNext: (m) => void queue.push(m),
    setWebhookUrl: (u) => void (webhookUrl = u),
    cardsEmailed: (orderRef?: string) => (orderRef === undefined ? emailed : (emailedByOrder.get(orderRef) ?? 0)),
    setFloat: (v) => void (float = v),
    completePending: async (orderRef, ok = true) => {
      const ord = orders.get(orderRef);
      if (!ord) throw new Error("no such pending order");
      ord.status = ok ? "issued" : "failed";
      if (ok) sent(orderRef);
      return await webhook(orderRef, ord.ref, ok);
    },
    stop: () => server.stop(true),
  };
}
