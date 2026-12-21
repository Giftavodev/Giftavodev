/**
 * card-order-svc (Backend 5; D1, D3): the supplier adapter, OrderPermits, fulfilment against the supplier's answer,
 * reconciliation and refunds; per-email, per-device and per-account card caps inside the supplier's window; one
 * pending order per account. Inventory-first: a prepaid supplier balance so the supplier can issue at once.
 *   - the order hash commits to the off-chain order (product id, email commitment, salt) without publishing it
 *   - no supplier issue in the last part of the refund window (Backend 3.4: the last 30 minutes of 2 hours, so a
 *     quarter of the timeout on every chain, N-009 line 1): the order is rejected instead and USDG goes back
 *   - recipient email and cardholder name are envelope-encrypted and deleted 30 days after the order closes
 * Card number, security code and expiry never reach Giftavo; the supplier emails them to the recipient.
 * D2 (live supplier, operator runbook, the T10 orders) waits for the boss (N-003): this runs against the mock only.
 */
import { randomBytes, randomUUID } from "node:crypto";
import { encodeAbiParameters, encodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { redeemerAbi, feesAbi } from "../../packages/abi/generated.ts";
import { CARD } from "../../packages/config/limits.ts";
import { domain, orderPermitTypes, SPEND_ALL, type OrderPermit } from "../lib/eip712.ts";
import { chainNow, txShort, type Sender } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { WebhookRejected, type Product } from "../card/supplier.ts";
import { PolicyService } from "./policy-svc.ts";
import { b, hex, type Db } from "../db/db.ts";
import type { Ctx } from "../lib/ctx.ts";

export class CardRefused extends Error {
  constructor(
    readonly code: "off" | "region" | "product" | "limits" | "velocity" | "pending" | "state" | "email",
    msg: string,
  ) {
    super(msg);
  }
}

export const PERMIT_VALID_S = 30 * 60;
const OPEN_STATES = ["CREATED", "QUEUED", "PENDING"];
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[A-Za-z]{2,}$/;

export function emailCommitment(email: string, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "string" }, { type: "string" }, { type: "bytes32" }], ["giftavo email", email.trim().toLowerCase(), salt]));
}
export function orderHashOf(productId: string, emailC: Hex, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: "string" }, { type: "bytes32" }, { type: "bytes32" }], [productId, emailC, salt]));
}

export class CardOrderService {
  readonly log = logger("card-order-svc");
  readonly policy: PolicyService | null;

  constructor(
    readonly ctx: Ctx,
    readonly orderSigner: PrivateKeyAccount,
    readonly operator: Sender | null,
    policy?: PolicyService,
  ) {
    this.policy = policy ?? null;
  }

  async #refundTimeout(): Promise<number> {
    return Number(await this.ctx.chain.pub.readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "refundTimeout" }));
  }

  /** The no-issue window: the last quarter of the refund timeout (30 min of 2 h on mainnet). */
  async noIssueWindow(): Promise<number> {
    return Math.floor((await this.#refundTimeout()) / 4);
  }

  /** Spend switched off (N-019): no card is offered, and quotes and orders are refused in plain words. */
  #spendOff() {
    if (!this.ctx.s.cardSpend) throw new CardRefused("off", "This option is not available. The gift can be kept as stock.");
  }

  async catalog(region: string): Promise<Product[]> {
    if (!this.ctx.s.cardSpend) return [];
    return await this.ctx.supplier.catalog(region.toUpperCase());
  }

  /** card.quote: card amount, fee, limits and the rules text. For "spend everything" the fee is on the USDG raised. */
  async quote(region: string, productId: string, cardUsdg: bigint) {
    this.#spendOff();
    const p = (await this.catalog(region)).find((x) => x.productId === productId);
    if (!p) throw new CardRefused("product", "No card is offered for this region.");
    const gross = await this.ctx.chain.pub.readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "grossFor", args: [cardUsdg] });
    const feeBps = await this.ctx.chain.pub.readContract({ address: this.ctx.d.fees, abi: feesAbi, functionName: "cardFeeBps", args: [gross] });
    const s = await this.ctx.supplier.quote(productId, cardUsdg);
    const instantCap = await this.ctx.chain.pub.readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "instantCapUsdg" });
    return { product: p, ok: s.ok, reason: s.reason ?? null, cardUsdg, raisedUsdg: gross, feeUsdg: gross - cardUsdg, feeBps: Number(feeBps), queued: cardUsdg > instantCap, rulesText: p.rulesText };
  }

  static subject(kind: "email" | "device" | "account", v: string): Hex {
    return keccak256(encodeAbiParameters([{ type: "string" }, { type: "string" }], [`card ${kind}`, v.trim().toLowerCase()]));
  }

  async #windowSum(db: Db, subject: Hex, days: number, now: number): Promise<bigint> {
    const ws = Array.from({ length: days }, (_, i) => `card:${new Date((now - i * 86_400) * 1000).toISOString().slice(0, 10)}`);
    const r = await db`select coalesce(sum(usd), 0)::text as s from velocity where subject_hash = ${b(subject)} and "window" in ${this.ctx.db(ws)}`;
    return BigInt(r[0].s);
  }

  async #record(db: Db, subject: Hex, usd: bigint, now: number) {
    const w = `card:${new Date(now * 1000).toISOString().slice(0, 10)}`;
    await db`insert into velocity(subject_hash, "window", usd, count) values (${b(subject)}, ${w}, ${usd.toString()}, 1)
      on conflict (subject_hash, "window") do update set usd = velocity.usd + excluded.usd, count = velocity.count + 1`;
  }

  /**
   * card.order (F4 step 4): region, supplier limits and velocity, then the off-chain order and its OrderPermit.
   * `cardUsdg` is the card amount, or SPEND_ALL with `estimateUsdg` (the gift's value) for the caps.
   */
  async order(p: { recipient: Address; country: string | null; productId: string; cardUsdg: bigint; estimateUsdg?: bigint; email: string; name: string; device: string | null }) {
    this.#spendOff();
    const region = this.policy ? this.policy.geofence(p.country) : (p.country ?? "").toUpperCase();
    if (!EMAIL.test(p.email) || p.name.trim().length < 2) throw new CardRefused("email", "An email address and the cardholder's name are needed.");
    const product = (await this.catalog(region)).find((x) => x.productId === p.productId);
    if (!product) throw new CardRefused("region", "No card is offered for this region. Keep it as stock instead.");
    const amount = p.cardUsdg === SPEND_ALL ? (p.estimateUsdg ?? 0n) : p.cardUsdg;
    if (amount < product.minUsdg || amount > product.maxUsdg) throw new CardRefused("limits", `This card takes $${Number(product.minUsdg) / 1e6} to $${Number(product.maxUsdg) / 1e6}.`);
    if (p.cardUsdg !== SPEND_ALL) {
      const q = await this.ctx.supplier.quote(p.productId, p.cardUsdg);
      if (!q.ok) throw new CardRefused("limits", `The card supplier cannot issue this card (${q.reason}).`);
    }
    if (this.policy) await this.policy.screen(p.recipient);
    const now = Number(await chainNow(this.ctx.chain));
    const subjects = [CardOrderService.subject("email", p.email), CardOrderService.subject("account", p.recipient), ...(p.device ? [CardOrderService.subject("device", p.device)] : [])];
    const id = randomUUID();
    const salt = toHex(randomBytes(32));
    const orderHash = orderHashOf(p.productId, emailCommitment(p.email, toHex(randomBytes(32))), salt);
    const emailCt = this.ctx.vault.seal(p.email.trim().toLowerCase(), `card_orders.email_ct:${id}`);
    const nameCt = this.ctx.vault.seal(p.name.trim(), `card_orders.name_ct:${id}`);
    // check and insert in one transaction under a lock per account and per subject, so two requests at once cannot
    // both pass the one-open-order rule or the velocity window
    await this.ctx.db.begin(async (tx) => {
      for (const k of [`card account ${p.recipient.toLowerCase()}`, ...subjects].sort()) await tx`select pg_advisory_xact_lock(hashtextextended(${k}, 0))`;
      // an order whose permit expired unused (still CREATED) no longer counts as in progress
      const open = await tx`select 1 from card_orders where recipient = ${b(p.recipient)} and state in ${tx(OPEN_STATES)}
        and not (state = 'CREATED' and created_at < to_timestamp(${now - PERMIT_VALID_S})) limit 1`;
      if (open.length && CARD.onePendingOrderPerAccount) throw new CardRefused("pending", "This account already has a card order in progress.");
      for (const s of subjects) {
        if ((await this.#windowSum(tx, s, product.windowDays, now)) + amount > product.windowUsdg) {
          throw new CardRefused("velocity", `This card is limited to $${Number(product.windowUsdg) / 1e6} per ${product.windowDays} days for each person.`);
        }
      }
      await tx`insert into card_orders(id, recipient, order_hash, product_id, card_usdg, state, email_ct, name_ct, region, created_at)
        values (${id}, ${b(p.recipient)}, ${b(orderHash)}, ${p.productId}, ${p.cardUsdg === SPEND_ALL ? null : p.cardUsdg.toString()}, 'CREATED', ${emailCt}, ${nameCt}, ${region}, to_timestamp(${now}))`;
      for (const s of subjects) await this.#record(tx, s, amount, now);
    });
    const permit = await this.#permit(orderHash, p.recipient, p.cardUsdg, now);
    this.log.info("card order created", { order: id, region });
    return { orderId: id, orderHash, permit };
  }

  async #permit(orderHash: Hex, recipient: Address, cardUsdg: bigint, now: number): Promise<OrderPermit> {
    const validUntil = BigInt(now + PERMIT_VALID_S);
    const message = { orderHash, recipient: getAddress(recipient), cardUsdg, validUntil };
    const signature = await this.orderSigner.signTypedData({ domain: domain("CardRedeemer", this.ctx.s.chainId, this.ctx.d.redeemer), types: orderPermitTypes, primaryType: "OrderPermit", message });
    return { ...message, signature };
  }

  /** F12: a fresh OrderPermit for a queued conversion after releaseAt; screening runs again (Backend 9). */
  async freshPermitForQueue(queueId: bigint) {
    const [q] = await this.ctx.chain.pub.readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "queued", args: [queueId] });
    if (Number(q.state) !== 1) throw new CardRefused("state", "This conversion is not queued.");
    if (this.policy) await this.policy.screen(q.recipient);
    // the contract only takes a permit for executeOrderHash(queueId), derived from the order that queued it: the card
    // goes to that order's email and no other
    const c = { address: this.ctx.d.redeemer, abi: redeemerAbi } as const;
    const h = await this.ctx.chain.pub.readContract({ ...c, functionName: "queuedOrderHash", args: [queueId] });
    const orderHash = await this.ctx.chain.pub.readContract({ ...c, functionName: "executeOrderHash", args: [queueId] });
    const now = Number(await chainNow(this.ctx.chain));
    await this.ctx.db`update card_orders set order_hash = ${b(orderHash)} where order_hash = ${b(h)}`;
    return await this.#permit(orderHash, q.recipient, q.cardUsdg, now);
  }

  /** card.cancelQueued: the call the recipient sends (never gated by any service, Backend 0). */
  cancelQueuedPayload(queueId: bigint) {
    return { to: this.ctx.d.redeemer, data: encodeFunctionData({ abi: redeemerAbi, functionName: "cancelQueued", args: [queueId] }) };
  }

  async status(orderId: string) {
    const r = await this.ctx.db`select id, state, card_usdg, fee_usdg, release_at, chain_order_id, created_at, closed_at from card_orders where id = ${orderId}`;
    return r[0] ?? null;
  }

  // ----------------------------------------------------------------- fulfilment (operator key)

  async #event(orderId: string, kind: string, payloadHash: Hex) {
    await this.ctx.db`insert into supplier_events(order_id, kind, payload_hash, ts) values (${orderId}, ${kind}, ${b(payloadHash)}, now())`;
  }

  async #chainOrder(chainOrderId: bigint) {
    const o = await this.ctx.chain.pub.readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "orders", args: [chainOrderId] });
    return { recipient: o[0], state: Number(o[1]), createdAt: Number(o[2]), usdgHeld: o[3], fee: o[4] };
  }

  async #fulfil(id: string, chainOrderId: bigint, supplierRef: string) {
    if (!this.operator) throw new Error("no fulfilment operator key");
    const o = await this.#chainOrder(chainOrderId);
    if (o.state !== 1) return;
    let r;
    try {
      r = await this.operator.send({ to: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "fulfil", args: [chainOrderId, keccak256(toHex(supplierRef))] });
    } catch (e) {
      // the webhook and the issue answer can race: if the order already closed, that is the outcome
      if ((await this.#chainOrder(chainOrderId)).state !== 1) return;
      throw e;
    }
    await this.ctx.db`update card_orders set state = 'FULFILLED', closed_at = now() where id = ${id}`;
    this.log.info("order fulfilled", { order: id, tx: txShort(r.transactionHash) });
  }

  async #reject(id: string, chainOrderId: bigint, why: string) {
    if (!this.operator) throw new Error("no fulfilment operator key");
    const o = await this.#chainOrder(chainOrderId);
    if (o.state !== 1) return;
    let r;
    try {
      r = await this.operator.send({ to: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "reject", args: [chainOrderId] });
    } catch (e) {
      if ((await this.#chainOrder(chainOrderId)).state !== 1) return;
      throw e;
    }
    await this.ctx.db`update card_orders set state = 'REJECTED', closed_at = now() where id = ${id}`;
    this.log.warn("order rejected; USDG goes back to the recipient", { order: id, why, tx: txShort(r.transactionHash) });
  }

  /** F4 step 7: for each new PENDING order, ask the supplier to issue, unless inside the no-issue window. */
  async processPending(): Promise<{ issued: number; rejected: number; waiting: number }> {
    const out = { issued: 0, rejected: 0, waiting: 0 };
    const rows = await this.ctx.db`select id, chain_order_id, product_id, card_usdg, email_ct, name_ct, supplier_ref from card_orders where state = 'PENDING'`;
    // no pending order, nothing to read: this runs every 5 s (three chain reads a pass, unused, when Spend is off)
    if (!rows.length) return out;
    const [now, timeout] = await Promise.all([chainNow(this.ctx.chain).then(Number), this.#refundTimeout()]);
    const noIssue = Math.floor(timeout / 4); // noIssueWindow(), from the same read
    for (const r of rows) {
      const id = String(r.id);
      const chainOrderId = BigInt(r.chain_order_id);
      const o = await this.#chainOrder(chainOrderId);
      if (o.state !== 1) continue;
      if (r.supplier_ref) {
        out.waiting++;
        continue;
      }
      if (now >= o.createdAt + timeout - noIssue) {
        await this.#reject(id, chainOrderId, "inside the no-issue window");
        out.rejected++;
        continue;
      }
      const card = o.usdgHeld - o.fee;
      try {
        const res = await this.ctx.supplier.issue({
          orderRef: id,
          productId: r.product_id,
          cardUsdg: card,
          email: this.ctx.vault.openText(r.email_ct, `card_orders.email_ct:${id}`),
          name: this.ctx.vault.openText(r.name_ct, `card_orders.name_ct:${id}`),
        });
        await this.ctx.db`update card_orders set supplier_ref = ${res.supplierRef} where id = ${id}`;
        await this.#event(id, `issue:${res.status}`, keccak256(toHex(`issue:${id}:${res.supplierRef}`)));
        if (res.status === "issued") {
          await this.#fulfil(id, chainOrderId, res.supplierRef);
          out.issued++;
        } else out.waiting++;
      } catch (e) {
        // a timeout or an error: nothing is fulfilled; the next pass asks again (the supplier's order ref is ours, so a
        // repeat cannot make a second card) until the no-issue window, then the order is rejected
        await this.#event(id, "issue:error", keccak256(toHex(`issue-error:${id}:${now}`)));
        this.log.warn("supplier issue failed; will retry or reject", { order: id, err: e });
        out.waiting++;
      }
    }
    return out;
  }

  /** Supplier webhook: authenticated, refused on replay (the event's hash is stored once), then acted on. */
  async webhook(body: string, headers: Headers): Promise<{ status: number; result: string }> {
    let e;
    try {
      e = this.ctx.supplier.verifyWebhook(body, headers);
    } catch (err) {
      this.log.warn("webhook refused", { why: (err as Error).message });
      return { status: 401, result: err instanceof WebhookRejected ? err.message : "bad webhook" };
    }
    const payloadHash = keccak256(toHex(body));
    const seen = await this.ctx.db`select 1 from supplier_events where payload_hash = ${b(payloadHash)} or kind = ${`webhook:${e.id}`} limit 1`;
    if (seen.length) return { status: 409, result: "duplicate webhook" };
    const r = await this.ctx.db`select id, chain_order_id, state from card_orders where id = ${e.orderRef}`;
    const ord = r[0];
    if (!ord) return { status: 404, result: "unknown order" };
    await this.#event(String(ord.id), `webhook:${e.id}`, payloadHash);
    if (ord.state !== "PENDING" || !ord.chain_order_id) return { status: 200, result: "noted" };
    await this.ctx.db`update card_orders set supplier_ref = coalesce(supplier_ref, ${e.supplierRef}) where id = ${ord.id}`;
    if (e.kind === "card.issued") await this.#fulfil(String(ord.id), BigInt(ord.chain_order_id), e.supplierRef);
    else await this.#reject(String(ord.id), BigInt(ord.chain_order_id), "supplier reported a failure");
    return { status: 200, result: e.kind };
  }

  /** Reconciliation: pending orders against the supplier, and the database against the chain. */
  async reconcile(): Promise<{ fixed: number; mismatches: number }> {
    let fixed = 0;
    let mismatches = 0;
    const rows = await this.ctx.db`select id, chain_order_id, state, supplier_ref from card_orders where chain_order_id is not null and state in ('PENDING', 'FULFILLED', 'REJECTED', 'REFUNDED')`;
    const names = ["NONE", "PENDING", "FULFILLED", "REJECTED", "REFUNDED"];
    for (const r of rows) {
      const o = await this.#chainOrder(BigInt(r.chain_order_id));
      const chainState = names[o.state]!;
      if (r.state === "PENDING" && o.state === 1 && r.supplier_ref) {
        const s = await this.ctx.supplier.status(r.supplier_ref).catch(() => null);
        if (s === "issued") {
          await this.#fulfil(String(r.id), BigInt(r.chain_order_id), r.supplier_ref);
          fixed++;
        } else if (s === "failed" || s === "cancelled") {
          await this.#reject(String(r.id), BigInt(r.chain_order_id), `supplier status ${s}`);
          fixed++;
        }
      } else if (chainState !== r.state) {
        await this.ctx.db`update card_orders set state = ${chainState}, closed_at = coalesce(closed_at, now()) where id = ${r.id}`;
        mismatches++;
      }
    }
    if (mismatches) await this.ctx.alerts.raise({ key: "card:reconcile", severity: "low", text: `card reconciliation corrected ${mismatches} order state(s) from the chain` });
    return { fixed, mismatches };
  }

  /** Backend 2: recipient email and cardholder name deleted 30 days after an order closes. */
  async deleteOldPii(): Promise<number> {
    const r = await this.ctx.db`update card_orders set email_ct = null, name_ct = null
      where closed_at is not null and closed_at < now() - make_interval(days => ${CARD.piiDeleteDaysAfterClose}) and (email_ct is not null or name_ct is not null) returning id`;
    return r.length;
  }

  /** Supplier float alert at 30% and 10% of its target (Backend 5). */
  async checkFloat(target: bigint) {
    return await this.ctx.alerts.balance("supplier float", await this.ctx.supplier.float(), target, "USDG");
  }
}

/** support-tool (D3): order lookup by order id plus email, and resend through the supplier. Never card data. */
export class SupportTool {
  readonly log = logger("support-tool");
  constructor(readonly ctx: Ctx) {}

  async #find(orderId: string, email: string) {
    if (!/^[0-9a-f-]{36}$/i.test(orderId)) return null;
    const r = await this.ctx.db`select id, state, card_usdg, fee_usdg, product_id, region, supplier_ref, email_ct, created_at, closed_at, release_at from card_orders where id = ${orderId}`;
    const o = r[0];
    if (!o || !o.email_ct) return null;
    const stored = this.ctx.vault.openText(o.email_ct, `card_orders.email_ct:${o.id}`);
    if (stored !== email.trim().toLowerCase()) return null;
    return o;
  }

  async lookup(orderId: string, email: string) {
    const o = await this.#find(orderId, email);
    if (!o) return null; // same answer for a wrong id and a wrong email
    const supplier = o.supplier_ref ? await this.ctx.supplier.status(o.supplier_ref).catch(() => "unknown") : "not issued";
    return { orderId: String(o.id), state: o.state as string, cardUsdg: o.card_usdg as string | null, feeUsdg: o.fee_usdg as string | null, product: o.product_id as string, region: o.region as string, createdAt: o.created_at, closedAt: o.closed_at, releaseAt: o.release_at, supplierStatus: supplier };
  }

  async resend(orderId: string, email: string) {
    const o = await this.#find(orderId, email);
    if (!o || !o.supplier_ref || o.state !== "FULFILLED") return { ok: false };
    await this.ctx.supplier.resend(o.supplier_ref);
    this.log.info("card email resent through the supplier", { order: orderId });
    return { ok: true };
  }
}

export { hex };
