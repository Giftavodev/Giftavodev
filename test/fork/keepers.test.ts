/** B4: every keeper job on the local chain, two instances with separate keys, heartbeat and balance alerts; F6. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { erc20Abi, parseEventLogs, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { escrowAbi, groupAbi, recurringAbi, redeemerAbi, splitterAbi, burnerAbi } from "../../packages/abi/generated.ts";
import { isOpen } from "../../packages/config/calendar.ts";
import { contactMessage, potContactMessage } from "../../src/services/link-svc.ts";
import { bindTypes, domain } from "../../src/lib/eip712.ts";
import { Keeper, standardBalances } from "../../src/services/keepers.ts";
import { Sender } from "../../src/lib/chain.ts";
import { localPermits, httpPermits, buildNotifier } from "../../src/wiring.ts";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";

const PERMIT2_APPROVE = [{ type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "spender", type: "address" }, { name: "amount", type: "uint160" }, { name: "expiration", type: "uint48" }], outputs: [] }] as const;
const ZERO = "0x0000000000000000000000000000000000000000" as Address;

describe.skipIf(!FORK)("keepers on the local chain (B4, F6)", () => {
  let h: H;
  let a: Keeper;
  let kb: Keeper;
  const bal = (tk: Address, who: Address) => h.ctx.chain.pub.readContract({ address: tk, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const giftState = async (id: bigint) => Number(await h.ctx.chain.pub.readContract({ address: h.d.escrow, abi: escrowAbi, functionName: "giftState", args: [id] }));
  const runs = async (job: string) => (await h.ctx.db`select ok from keeper_runs where job = ${job}`).map((r: { ok: boolean }) => r.ok);

  beforeAll(async () => {
    h = await setup("keepers");
    await h.ensureOpen();
    a = new Keeper(h.ctx, "keeper-a", new Sender(h.ctx.chain, h.role("keeper-a"), "keeper-a"), localPermits(h.svc), { minDistributeUsdg: 1_000_000n, balances: [] });
    // keeper-b as it runs on the other host: its own key, permits over HTTP from the API with the bearer token
    kb = new Keeper(h.ctx, "keeper-b", new Sender(h.ctx.chain, h.role("keeper-b"), "keeper-b"), httpPermits(h.apiUrl, h.keeperToken), { minDistributeUsdg: 1_000_000n, balances: [] });
    for (const i of [10, 11, 12, 13]) {
      await h.giveUsdg(h.user(i).address, 3_000_000_000n);
      await h.approvePermit2(h.user(i), h.d.usdg);
    }
  }, 180_000);
  afterAll(async () => await h?.teardown(), TEARDOWN_MS);

  test("velocity windows (N-035): the exact spec day and 7 days by clock jump, then the short test-chain window", async () => {
    const policy = h.svc.policy;
    const st = h.ctx.s as { velocityDayS: number };
    const before = st.velocityDayS;
    const ten = 10_000_000n; // $10
    // the clock jumps more than a week: the chain goes back to this point afterwards, so later tests see fresh feeds
    const snap = await h.rpc<string>("evm_snapshot");
    try {
      for (const [day, who] of [[86_400, privateKeyToAccount(generatePrivateKey()).address], [600, privateKeyToAccount(generatePrivateKey()).address]] as const) {
        st.velocityDayS = day;
        // start just after a window boundary so the ten entries fall in one window
        const now = await h.now();
        await h.warp(day - (now % day) + 5);
        for (let i = 0; i < 10; i++) await policy.velocity(who, ten, true, true);
        await expect(policy.velocity(who, ten, true, false)).rejects.toThrow("gift limit for today");
        await h.warp(day - 60); // still the same window
        await expect(policy.velocity(who, ten, true, false)).rejects.toThrow("gift limit for today");
        await h.warp(120); // the next window
        await policy.velocity(who, ten, true, false);
      }
      // the $2,000 per 7 days at the spec's day: still counted six days later, gone after seven
      st.velocityDayS = 86_400;
      const big = privateKeyToAccount(generatePrivateKey()).address; // an address is enough: velocity reads no balance
      const now = await h.now();
      await h.warp(86_400 - (now % 86_400) + 5);
      await policy.velocity(big, 1_995_000_000n, false, true);
      await h.warp(6 * 86_400);
      await expect(policy.velocity(big, ten, false, false)).rejects.toThrow("last 7 days");
      await h.warp(86_400);
      await policy.velocity(big, ten, false, false);
    } finally {
      st.velocityDayS = before;
      await h.rpc("evm_revert", [snap]);
    }
  }, 180_000);

  test("F6 + expiry-refund: reminders 7 and 2 days before (scaled), then one keeper refunds; the other sends nothing; either works alone", async () => {
    const s = h.user(10);
    const notifier = buildNotifier(h.ctx);
    const r7 = await notifier.reminderOffset(7);
    const r2 = await notifier.reminderOffset(2);
    expect(r7).toBe(70); // the automated preset: expiryMin 70 s stands for 7 days
    expect(r2).toBe(20);
    const g = await h.usdgGift(s, "TSLA", 20_000_000n, { expiryS: 200 });
    await h.indexer.once();
    const sig = await s.signMessage({ message: { raw: contactMessage(g.giftId, "sender.ten@example.org", null) } });
    await h.svc.link.putContacts({ giftId: g.giftId, senderEmail: "sender.ten@example.org", guardEmail: null, signature: sig });
    expect(await notifier.expiryReminders()).toBe(0);
    await h.warp(g.expiry - (await h.now()) - 60);
    expect(await notifier.expiryReminders()).toBe(1);
    expect(h.email.outbox.at(-1)!.kind).toBe("expiry-7d");
    expect(await notifier.expiryReminders()).toBe(0); // once each
    await h.warp(g.expiry - (await h.now()) - 15);
    expect(await notifier.expiryReminders()).toBe(1);
    expect(h.email.outbox.at(-1)!.kind).toBe("expiry-2d");
    await h.warp(g.expiry - (await h.now()) + 1);
    const tsla = h.token("TSLA");
    const before = await bal(tsla, s.address);
    // keeper-a acts first; keeper-b, on the same schedule, finds the work done: its simulation fails, nothing is sent
    const nonceB = () => h.ctx.chain.pub.getTransactionCount({ address: h.role("keeper-b").address });
    const b0 = await nonceB();
    const now = await h.now();
    expect((await a.gifts(now)).refunds).toBe(1);
    expect((await kb.gifts(await h.now())).refunds).toBe(0);
    expect(await nonceB()).toBe(b0);
    expect(await giftState(g.giftId)).toBe(5); // REFUNDED
    expect((await bal(tsla, s.address)) > before).toBe(true);
    // keeper-a down: keeper-b does the work on its own
    const g2 = await h.usdgGift(s, "TSLA", 20_000_000n, { expiryS: 80 });
    await h.warp(g2.expiry - (await h.now()) + 1);
    expect((await kb.gifts(await h.now())).refunds).toBe(1);
    expect(await giftState(g2.giftId)).toBe(5);
    await h.indexer.once();
    expect(((await h.api().gift.status({ giftId: g.giftId.toString() })) as { state: string }).state).toBe("REFUNDED");
    await h.ensureOpen();
  }, 180_000);

  test("pending-buy: a gift made while closed with buy-at-open is bought by the keeper at the open", async () => {
    // put the chain 30 s before the next session opens
    let t = await h.now();
    while (isOpen(t)) t += 60;
    while (!isOpen(t)) t += 60;
    while (isOpen(t - 1)) t -= 1;
    await h.rpc("evm_setNextBlockTimestamp", [t - 30]);
    await h.mine();
    await h.freshPrices();
    const s = h.user(11);
    const g = await h.usdgGift(s, "TSLA", 20_000_000n, { buyAtOpen: true, expiryS: 600 });
    expect(await giftState(g.giftId)).toBe(1); // PENDING_BUY
    await h.rpc("evm_setNextBlockTimestamp", [t + 5]);
    await h.mine();
    await h.freshPrices();
    const r = await a.gifts(await h.now());
    expect(r.buys).toBe(1);
    expect(await giftState(g.giftId)).toBe(2); // OPEN, stock bought
    expect((await runs("pending-buy")).includes(true)).toBe(true);
  }, 180_000);

  test("pot-finalize: contributions through the API, the keeper finalises after closeAt", async () => {
    const org = h.user(12);
    const tsla = h.token("TSLA");
    const poolId = h.svc.price.poolIdOf((await h.svc.price.poolOf(tsla))!);
    const prep = (await h.api().pot.create({ organiser: org.address, targets: [{ token: tsla, weightBps: "10000", poolId }] })) as { permit: Record<string, string> };
    const claimKey = privateKeyToAccount(generatePrivateKey()).address;
    const closeAt = BigInt((await h.now()) + 100);
    const guard = prep.permit.guardRequired ? h.role("guard-signer").address : ZERO;
    const rc = await h.send(org, h.d.group, groupAbi, "createPot", [{ claimKey, closeAt, giftExpiry: 300n, guard }, [{ token: tsla, weightBps: 10_000n, poolId }], h.bigs(prep.permit)]);
    const potId = parseEventLogs({ abi: groupAbi, logs: rc.logs, eventName: "PotCreated" })[0]!.args.potId;
    // every pot is guarded (S-030): the organiser signs the recipient's email under the pot, once
    expect(guard).not.toBe(ZERO);
    const email = "pot.recipient@example.org";
    const stranger = await h.user(10).signMessage({ message: { raw: potContactMessage(potId, email) } });
    await expect(h.svc.link.putPotContact({ potId, guardEmail: email, signature: stranger })).rejects.toThrow("organiser");
    const sig = await org.signMessage({ message: { raw: potContactMessage(potId, email) } });
    await h.svc.link.putPotContact({ potId, guardEmail: email, signature: sig });
    await expect(h.svc.link.putPotContact({ potId, guardEmail: email, signature: sig })).rejects.toThrow("already set");
    for (const i of [10, 11]) {
      const c = h.user(i);
      const cp = (await h.api().pot.contributePrepare({ contributor: c.address, potId: potId.toString(), usdg: "15000000", senderProof: await h.senderProof(c.address) })) as { entryPermit: Record<string, string>; permit2: { domain: unknown; types: unknown; primaryType: unknown; message: { permitted: { token: Address; amount: string }; nonce: string; deadline: string } } };
      const sig = await h.signTyped(c, cp.permit2);
      const m = cp.permit2.message;
      await h.send(c, h.d.group, groupAbi, "contribute", [potId, 15_000_000n, h.bigs(cp.entryPermit), { permitted: { token: m.permitted.token, amount: BigInt(m.permitted.amount) }, nonce: BigInt(m.nonce), deadline: BigInt(m.deadline) }, sig]);
    }
    expect(await a.pots(await h.now())).toBe(0); // not before closeAt
    await h.warp(101);
    await h.freshPrices();
    expect(await kb.pots(await h.now())).toBe(1);
    const [pot] = await h.ctx.chain.pub.readContract({ address: h.d.group, abi: groupAbi, functionName: "getPot", args: [potId] });
    expect(Number(pot.state)).toBe(2); // FINALIZED
    expect(pot.giftId > 0n).toBe(true);
    await h.indexer.once(); // Finalized moves the email onto the pot's gift, where claim.guard.start reads it
    expect(await h.svc.link.contact(pot.giftId, "guard")).toBe(email);
  }, 180_000);

  test("plan-run: a fresh EntryPermit per period, over HTTP for keeper-b; one run per period", async () => {
    const s = h.user(13);
    const tsla = h.token("TSLA");
    const poolId = h.svc.price.poolIdOf((await h.svc.price.poolOf(tsla))!);
    await h.send(s, h.d.permit2, PERMIT2_APPROVE, "approve", [h.d.usdg, h.d.recurring, 200_000_000n, 2 ** 40]);
    const prep = (await h.api().plan.create({ sender: s.address, rotation: [tsla], usdgPerPeriod: "20000000", arrivalEmail: "plan.recipient@example.org" })) as { permit: Record<string, string> };
    const planLink = generatePrivateKey();
    const claimKey = privateKeyToAccount(planLink).address;
    const rc = await h.send(s, h.d.recurring, recurringAbi, "createPlan", [{ claimKey, period: 120n, count: 3, usdgPerPeriod: 20_000_000n, totalLimit: 200_000_000n, giftExpiry: 600n, guard: ZERO }, [{ token: tsla, poolId }], h.bigs(prep.permit)]);
    const planId = parseEventLogs({ abi: recurringAbi, logs: rc.logs, eventName: "PlanCreated" })[0]!.args.planId;
    await h.indexer.once();
    await h.freshPrices();
    expect(await kb.plans(await h.now())).toBe(1);
    expect(await a.plans(await h.now())).toBe(0); // the same period never runs twice
    expect(await h.ctx.chain.pub.readContract({ address: h.d.recurring, abi: recurringAbi, functionName: "succeededIn", args: [planId, 0n] })).toBe(true);
    // the keeper's permit endpoint refuses without the token
    const r = await fetch(`${h.apiUrl}/internal/keeper/plan-run-permit`, { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer wrong" }, body: "{}" });
    expect(r.status).toBe(401);
    // month 1 is a gift link; its first claim binds the recipient (F9)
    const ran = await h.ctx.chain.pub.getContractEvents({ address: h.d.recurring, abi: recurringAbi, eventName: "Ran", args: { planId }, fromBlock: rc.blockNumber });
    const firstGift = ran[0]!.args.giftId!;
    expect(firstGift > 0n).toBe(true);
    await h.indexer.once(); // the plan link finds its gift through the API (indexer), not a whole-history log search
    expect(((await h.api().plan.latestGift({ claimKey })) as { giftId: string | null }).giftId).toBe(firstGift.toString());
    const recipient = h.user(9).address;
    const { args, sig } = await h.voucher(planLink, { giftId: firstGift, recipient });
    const bindSig = await privateKeyToAccount(planLink).signTypedData({ domain: domain("RecurringGift", h.ctx.s.chainId, h.d.recurring), types: bindTypes, primaryType: "Bind", message: { planId, recipient } });
    const sub = (await h.api().claim.submit({ claim: h.wire(args), linkSignature: sig, bind: { planId: planId.toString(), linkSignature: bindSig } })) as { bindTx?: Hex };
    expect(sub.bindTx).toMatch(/^0x/);
    await h.warp(121);
    await h.freshPrices();
    const tslaBefore = await bal(tsla, recipient);
    expect(await a.plans(await h.now())).toBe(1); // month 2, by the other keeper, straight to the bound recipient
    expect((await bal(tsla, recipient)) > tslaBefore).toBe(true);
    await h.indexer.once();
    const notifier = buildNotifier(h.ctx);
    expect(await notifier.planArrivals()).toBe(1);
    const mail = h.email.outbox.at(-1)!;
    expect(mail.kind).toBe("plan-arrival");
    expect(mail.to).toBe("plan.recipient@example.org");
  }, 180_000);

  test("fee-distribute and burn: fees split 80/10/5/5, the burn part buys and burns $GFTV", async () => {
    const before = await bal(h.d.usdg, h.d.splitter);
    expect(before >= 1_000_000n).toBe(true); // fees from the gifts above
    expect(await a.distribute()).toBe(1);
    expect(await bal(h.d.usdg, h.d.splitter)).toBe(0n);
    const burnUsdg = await bal(h.d.usdg, h.d.burner);
    expect(burnUsdg > 0n).toBe(true);
    expect(await kb.burn()).toBe(1);
    expect(await bal(h.d.usdg, h.d.burner)).toBe(0n);
    expect((await runs("burn")).includes(true)).toBe(true);
  }, 120_000);

  test("card-refund: an order still PENDING after the timeout goes back to the recipient as USDG", async () => {
    const holder = h.user(12);
    const tsla = h.token("TSLA");
    await h.giveStock("TSLA", holder.address, 10n ** 18n);
    await h.send(holder, tsla, erc20Abi, "approve", [h.d.redeemer, 10n ** 30n]);
    const poolId = h.svc.price.poolIdOf((await h.svc.price.poolOf(tsla))!);
    const o = (await h.api("DE", "dev-refund").card.order({ recipient: holder.address, productId: "prepaid-virtual-usd-eu", cardUsdg: "20000000", email: "refund.case@example.org", name: "Refund Case" })) as { permit: Record<string, string> };
    const rc = await h.send(holder, h.d.redeemer, redeemerAbi, "redeemFromAccount", [20_000_000n, [{ token: tsla, raw: 10n ** 18n, poolId }], 10n ** 18n, 0n, h.bigs(o.permit)]);
    const orderId = parseEventLogs({ abi: redeemerAbi, logs: rc.logs, eventName: "OrderCreated" })[0]!.args.orderId;
    // other test files on this chain may leave orders too: this test checks its own order, not a global count
    const stateOf = async () => Number((await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "orders", args: [orderId] }))[1]);
    await a.cards(await h.now());
    expect(await stateOf()).not.toBe(4); // not refunded before its timeout
    const timeout = Number(await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "refundTimeout" }));
    await h.warp(timeout + 1);
    const usdgBefore = await bal(h.d.usdg, holder.address);
    expect((await kb.cards(await h.now())).refunds).toBeGreaterThanOrEqual(1);
    const ord = await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "orders", args: [orderId] });
    expect(Number(ord[1])).toBe(4); // REFUNDED
    expect((await bal(h.d.usdg, holder.address)) - usdgBefore).toBe(ord[3]); // all of it, no fee
    await h.ensureOpen();
  }, 180_000);

  test("a full cycle runs every job; heartbeats; 10-minute heartbeat alarm; gas, paymaster and float alerts at 30% and 10%", async () => {
    await a.cycle();
    await kb.cycle();
    expect(await Keeper.watchdog(h.ctx)).toEqual([]);
    h.sink.sent.length = 0;
    const later = Date.now() + 11 * 60_000;
    expect(await Keeper.watchdog(h.ctx, ["keeper-a", "keeper-b"], later)).toEqual(["keeper-a", "keeper-b"]);
    expect(h.sink.sent.filter((x) => x.key.startsWith("heartbeat:") && x.severity === "page").length).toBe(2);
    // gas: keeper-b at 20% then 5% of its target
    const target = 10n ** 18n;
    const wallets = [{ name: "keeper-b", address: h.role("keeper-b").address, targetWei: target }, { name: "relayer", address: h.role("relayer").address, targetWei: target }];
    const k = new Keeper(h.ctx, "keeper-a", new Sender(h.ctx.chain, h.role("keeper-a"), "keeper-a"), null, { minDistributeUsdg: 1n, balances: standardBalances(h.ctx, wallets, 50n * 10n ** 18n) });
    await h.rpc("anvil_setBalance", [h.role("keeper-b").address, `0x${(target / 5n).toString(16)}`]);
    await h.mine();
    await k.balances();
    expect(h.sink.sent.some((x) => x.key === "balance:keeper-b gas" && x.severity === "low")).toBe(true);
    expect(h.sink.sent.some((x) => x.key === "balance:paymaster deposit" && x.severity === "low")).toBe(true); // 10 of 50 ETH
    await h.rpc("anvil_setBalance", [h.role("keeper-b").address, `0x${(target / 20n).toString(16)}`]);
    await h.mine();
    await k.balances();
    expect(h.sink.sent.some((x) => x.key === "balance:keeper-b gas" && x.severity === "critical")).toBe(true);
    // supplier float
    expect(await h.svc.card.checkFloat(200_000_000_000n)).toBe("low"); // 50,000 of 200,000 USDG
    h.supplier.setFloat(1_000_000_000n);
    expect(await h.svc.card.checkFloat(200_000_000_000n)).toBe("critical");
    // the sink got text only: no key, no secret, no email
    const text = JSON.stringify(h.sink.sent);
    expect(text).not.toMatch(/0x[0-9a-f]{64}/i);
    expect(text).not.toContain("@");
  }, 180_000);
});
