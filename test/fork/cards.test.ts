/** F4, F5, F12 and the D1 / D3 acceptance tests on the local fork, against the recorded mock supplier. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { erc20Abi, parseEventLogs, type Address, type Hex } from "viem";
import { redeemerAbi } from "../../packages/abi/generated.ts";
import { signWebhook } from "../../src/card/supplier.ts";
import { SPEND_ALL } from "../../src/lib/eip712.ts";
import { Keeper } from "../../src/services/keepers.ts";
import { localPermits } from "../../src/wiring.ts";
import { Sender } from "../../src/lib/chain.ts";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";

const EU = "prepaid-virtual-usd-eu";
type Permit = { orderHash: Hex; recipient: Address; cardUsdg: string; validUntil: string; signature: Hex };
type Ordered = { orderId: string; orderHash: Hex; permit: Permit };

describe.skipIf(!FORK)("cards on the local fork (D1, D3, F4, F5, F12)", () => {
  let h: H;
  const bal = (tk: Address, who: Address) => h.ctx.chain.pub.readContract({ address: tk, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const chainOrder = async (id: string) => Number((await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "orders", args: [BigInt(id)] }))[1]);
  const rowOf = async (orderId: string) => (await h.ctx.db`select state, chain_order_id, supplier_ref, email_ct from card_orders where id = ${orderId}`)[0]!;

  /** F4 / F5 up to the claim: a USDG gift, a counterfactual passkey account, card.order, the voucher and claim.submit. */
  async function cardClaim(userIdx: number, usdg: bigint, card: bigint | "all", email: string, pk: string) {
    const s = h.user(userIdx);
    await h.giveUsdg(s.address, 2_000_000_000n);
    await h.approvePermit2(s, h.d.usdg);
    const g = await h.usdgGift(s, "TSLA", usdg);
    const acct = (await h.api().account.prepare({ x: `0x${pk.repeat(32)}`, y: `0x${"77".repeat(32)}`, credentialId: `cred-${pk}` })) as { address: Address };
    const prev = (await h.api("DE").claim.preview({ giftId: g.giftId.toString() })) as { valueUsdg: string; spendAvailable: boolean };
    expect(prev.spendAvailable).toBe(true);
    const ord = (await h.api("DE", `dev-${pk}`).card.order({ recipient: acct.address, productId: EU, cardUsdg: card === "all" ? "all" : card.toString(), estimateUsdg: prev.valueUsdg, email, name: "Ana Example" })) as Ordered;
    const tk = h.token("TSLA");
    const legs = await h.ctx.chain.pub.readContract({ address: h.d.escrow, abi: (await import("../../packages/abi/generated.ts")).escrowAbi, functionName: "giftLegs", args: [g.giftId] });
    const { args, sig } = await h.voucher(g.link, {
      giftId: g.giftId,
      recipient: acct.address,
      cardUsdg: card === "all" ? SPEND_ALL : card,
      orderHash: ord.orderHash,
      sellOrder: [0n],
      sellPools: [h.svc.price.poolIdOf((await h.svc.price.poolOf(tk))!)],
      sellLimit: card === "all" ? 0n : legs[0]!.raw,
      fallbackKeep: true,
    });
    const r = (await h.api("DE").claim.submit({ claim: h.wire(args), linkSignature: sig, orderPermit: ord.permit as never })) as { tx: Hex };
    await h.indexer.once();
    return { g, acct: acct.address, ord, tx: r.tx, tk };
  }

  beforeAll(async () => {
    h = await setup("cards");
    await h.ensureOpen();
  }, 120_000);
  afterAll(async () => await h?.teardown(), TEARDOWN_MS);

  test("F4 spend everything: order PENDING, supplier issues, fulfil releases USDG; no card data or email in logs", async () => {
    const emailed = h.supplier.cardsEmailed();
    const { ord, acct } = await cardClaim(0, 60_000_000n, "all", "ana.f4@example.org", "a1");
    let row = await rowOf(ord.orderId);
    expect(row.state).toBe("PENDING");
    const before = await bal(h.d.usdg, h.d.settlement);
    const out = await h.svc.card.processPending();
    expect(out.issued).toBe(1);
    expect(h.supplier.cardsEmailed()).toBe(emailed + 1);
    expect(await chainOrder(row.chain_order_id)).toBe(2); // FULFILLED
    expect((await bal(h.d.usdg, h.d.settlement)) > before).toBe(true);
    expect(await bal(h.token("TSLA"), acct)).toBe(0n); // everything was sold
    await h.indexer.once();
    row = await rowOf(ord.orderId);
    expect(row.state).toBe("FULFILLED");
    // the webhook that follows the issue is noted, not acted on twice
    await Bun.sleep(300);
    const ev = await h.ctx.db`select kind from supplier_events where order_id = ${ord.orderId}`;
    expect(ev.some((e: { kind: string }) => String(e.kind).startsWith("webhook:"))).toBe(true);
    const all = h.logs.join("\n");
    expect(all).not.toContain("ana.f4@example.org");
    expect(all).not.toContain("Ana Example");
    expect(all).not.toMatch(/\b\d{13,19}\b/);
  }, 180_000);

  test("F5 split: a fixed card amount; the unsold stock lands in the account in the same transaction", async () => {
    const { ord, acct, tk, tx } = await cardClaim(1, 60_000_000n, 20_000_000n, "ben.f5@example.org", "b2");
    const row = await rowOf(ord.orderId);
    expect(row.state).toBe("PENDING");
    expect((await bal(tk, acct)) > 0n).toBe(true);
    const rc = await h.ctx.chain.pub.getTransactionReceipt({ hash: tx });
    const created = parseEventLogs({ abi: redeemerAbi, logs: rc.logs, eventName: "OrderCreated" })[0]!;
    expect(created.args.usdgHeld - created.args.fee).toBe(20_000_000n);
    expect((await h.svc.card.processPending()).issued).toBe(1);
  }, 180_000);

  test("D1 supplier timeout: no card twice; the later webhook fulfils", async () => {
    const emailed = h.supplier.cardsEmailed();
    const { ord } = await cardClaim(2, 40_000_000n, "all", "cy.timeout@example.org", "c3");
    h.supplier.setNext("timeout");
    const out = await h.svc.card.processPending();
    expect(out.issued).toBe(0);
    expect(out.waiting).toBe(1);
    // a retry with the same order ref answers with the card already made (the ref is the idempotency key)
    await h.svc.card.processPending();
    await Bun.sleep(2_600); // the delayed webhook arrives
    await h.indexer.once();
    const row = await rowOf(ord.orderId);
    expect(row.state).toBe("FULFILLED");
    expect(h.supplier.cardsEmailed()).toBe(emailed + 1);
  }, 180_000);

  test("D1 forged and duplicate webhooks are refused", async () => {
    const { ord } = await cardClaim(3, 30_000_000n, "all", "di.hooks@example.org", "d4");
    h.supplier.setNext("pending");
    await h.svc.card.processPending();
    const row = await rowOf(ord.orderId);
    const body = JSON.stringify({ id: "evt_1", kind: "card.issued", orderRef: ord.orderId, supplierRef: row.supplier_ref, ts: Math.floor(Date.now() / 1000) });
    const post = (sig: string, b = body) => fetch(`${h.apiUrl}/webhooks/supplier`, { method: "POST", headers: { "content-type": "application/json", "x-supplier-signature": sig }, body: b });
    // forged: signed with another secret; tampered: right signature, changed body; stale: outside the time window
    expect((await post(signWebhook("f".repeat(64), Math.floor(Date.now() / 1000), body))).status).toBe(401);
    expect((await post(signWebhook(h.supplier.secret, Math.floor(Date.now() / 1000), body), body.replace("card.issued", "card.failed"))).status).toBe(401);
    expect((await post(signWebhook(h.supplier.secret, Math.floor(Date.now() / 1000) - 3_600, body))).status).toBe(401);
    expect(await chainOrder(row.chain_order_id)).toBe(1); // still PENDING
    const good = signWebhook(h.supplier.secret, Math.floor(Date.now() / 1000), body);
    expect((await post(good)).status).toBe(200);
    expect(await chainOrder(row.chain_order_id)).toBe(2);
    expect((await post(good)).status).toBe(409); // the same payload again
  }, 180_000);

  test("F4 failure: the supplier refuses; inside the no-issue window the order is rejected and USDG goes back", async () => {
    const { ord, acct } = await cardClaim(4, 30_000_000n, "all", "eve.reject@example.org", "e5");
    h.supplier.setNext("fail");
    expect((await h.svc.card.processPending()).waiting).toBe(1);
    const row = await rowOf(ord.orderId);
    const timeout = Number(await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "refundTimeout" }));
    await h.warp(timeout - (await h.svc.card.noIssueWindow()) + 1);
    const before = await bal(h.d.usdg, acct);
    expect((await h.svc.card.processPending()).rejected).toBe(1);
    expect(await chainOrder(row.chain_order_id)).toBe(3); // REJECTED
    expect((await bal(h.d.usdg, acct)) > before).toBe(true);
    await h.ensureOpen();
  }, 180_000);

  test("D3: blocked region refused; one pending order per account; per-email and per-device caps in the supplier window", async () => {
    const r = h.user(0).address;
    await expect(h.api("US").card.order({ recipient: r, productId: EU, cardUsdg: "50000000", email: "x@example.org", name: "X Y" })).rejects.toThrow(/region|not available/i);
    await expect(h.api("RU").card.catalog()).rejects.toThrow();
    const a = (await h.api("DE", "dev-cap").card.order({ recipient: h.role("tester").address, productId: EU, cardUsdg: "600000000", email: "cap@example.org", name: "Cap Test" })) as Ordered;
    expect(a.orderId).toBeTruthy();
    await expect(h.api("DE", "dev-other").card.order({ recipient: h.role("tester").address, productId: EU, cardUsdg: "20000000", email: "other@example.org", name: "Cap Test" })).rejects.toThrow(/in progress/);
    await expect(h.api("DE", "dev-other2").card.order({ recipient: h.role("admin-3").address, productId: EU, cardUsdg: "600000000", email: "CAP@example.org", name: "Cap Test" })).rejects.toThrow(/limited to/);
    await expect(h.api("DE", "dev-cap").card.order({ recipient: h.role("admin-2").address, productId: EU, cardUsdg: "600000000", email: "new@example.org", name: "Cap Test" })).rejects.toThrow(/limited to/);
    await expect(h.api("DE").card.order({ recipient: h.role("admin-1").address, productId: EU, cardUsdg: "1000001", email: "low@example.org", name: "Low" })).rejects.toThrow(/takes/);
  }, 60_000);

  test("audit: an order whose permit expired unused no longer blocks the account; orders sent at once pass one at a time", async () => {
    const r = h.user(7).address;
    const order = (email: string, dev: string) => h.api("DE", dev).card.order({ recipient: r, productId: EU, cardUsdg: "20000000", email, name: "Seven Test" });
    // two requests at the same moment: exactly one order is made
    const both = await Promise.allSettled([order("seven.a@example.org", "dev-7a"), order("seven.b@example.org", "dev-7b")]);
    expect(both.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect(String((both.find((x) => x.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/in progress/);
    await expect(order("seven.c@example.org", "dev-7c")).rejects.toThrow(/in progress/);
    // the permit (30 minutes) runs out unused: the account may order again
    await h.ctx.db`update card_orders set created_at = created_at - interval '31 minutes' where recipient = ${Buffer.from(r.slice(2), "hex")} and state = 'CREATED'`;
    expect(((await order("seven.c@example.org", "dev-7c")) as Ordered).orderId).toBeTruthy();
  }, 60_000);

  test("D3 support tool: lookup by order id plus email, no card data; wrong email answers nothing; resend", async () => {
    const row = (await h.ctx.db`select id from card_orders where state = 'FULFILLED' limit 1`)[0]!;
    const id = String(row.id);
    const email = h.ctx.vault.openText((await rowOf(id)).email_ct, `card_orders.email_ct:${id}`);
    const found = await h.svc.support.lookup(id, email.toUpperCase());
    expect(found?.state).toBe("FULFILLED");
    const text = JSON.stringify(found);
    expect(text).not.toContain("@");
    expect(text).not.toMatch(/\b\d{13,19}\b/);
    expect(text).not.toMatch(/cvv|cvc|security code|pan/i);
    expect(await h.svc.support.lookup(id, "someone@example.org")).toBeNull();
    const n = h.supplier.cardsEmailed();
    expect((await h.svc.support.resend(id, email)).ok).toBe(true);
    expect(h.supplier.cardsEmailed()).toBe(n + 1);
  }, 60_000);

  test("F12: above the immediate-conversion cap the stock is QUEUED; a keeper executes after release with a fresh OrderPermit; cancel works before", async () => {
    const holder = h.user(5);
    const tk = h.token("TSLA");
    const start = await bal(h.token("TSLA"), holder.address);
    await h.giveStock("TSLA", holder.address, 5n * 10n ** 18n);
    await h.send(holder, tk, erc20Abi, "approve", [h.d.redeemer, 10n ** 30n]);
    const poolId = h.svc.price.poolIdOf((await h.svc.price.poolOf(tk))!);
    const redeem = async (email: string) => {
      const o = (await h.api("DE", `dev-${email}`).card.order({ recipient: holder.address, productId: EU, cardUsdg: "300000000", email, name: "Holder One" })) as Ordered;
      const p = { orderHash: o.permit.orderHash, recipient: o.permit.recipient, cardUsdg: BigInt(o.permit.cardUsdg), validUntil: BigInt(o.permit.validUntil), signature: o.permit.signature };
      const rc = await h.send(holder, h.d.redeemer, redeemerAbi, "redeemFromAccount", [300_000_000n, [{ token: tk, raw: 5n * 10n ** 18n, poolId }], 5n * 10n ** 18n, 0n, p]);
      await h.indexer.once();
      return { o, q: parseEventLogs({ abi: redeemerAbi, logs: rc.logs, eventName: "Queue" })[0]!.args.queueId };
    };
    // cancel before release: the stock comes straight back (no permit, no service)
    const first = await redeem("holder.one@example.org");
    expect((await rowOf(first.o.orderId)).state).toBe("QUEUED");
    const cancel = await h.api().card.cancelQueued({ queueId: first.q.toString() });
    expect(cancel.to).toBe(h.d.redeemer);
    await h.send(holder, h.d.redeemer, redeemerAbi, "cancelQueued", [first.q]);
    expect(await bal(tk, holder.address)).toBe(start + 5n * 10n ** 18n);
    await h.indexer.once();
    expect((await rowOf(first.o.orderId)).state).toBe("CANCELLED");
    // the 7-day caps count both attempts: a second address on another email
    const second = await redeem("holder.two@example.org");
    const delay = Number(await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "queueDelay" }));
    await h.warp(delay + 1);
    await h.ensureOpen();
    const k = new Keeper(h.ctx, "keeper-a", new Sender(h.ctx.chain, h.role("keeper-a"), "keeper-a"), localPermits(h.svc));
    const out = await k.cards(await h.now());
    expect(out.executed).toBe(1);
    await h.indexer.once();
    const row = await rowOf(second.o.orderId);
    expect(row.state).toBe("PENDING");
    expect((await h.svc.card.processPending()).issued).toBe(1);
  }, 240_000);
});
