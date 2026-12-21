/**
 * indexer (Backend 5): chain events into Postgres; watches UIMultiplierUpdated, pause flags and feed age, and asks the
 * guardian to tighten when needed. It holds the guardian key, which can only tighten (BUY_PAUSED; never unpause).
 * Tightens on: a scheduled multiplier change and a raised pause flag (F11), and the price-svc sentinel. Feed age pages
 * on call but does not tighten (SPEC_NOTES S-022). Progress is kept in Redis DB 7 (Backend 6 has no cursor table).
 */
import { decodeFunctionData, getAddress, parseEventLogs, toFunctionSelector, getAbiItem, type AbiFunction, type Address, type Hex, type Log } from "viem";
import { escrowAbi, redeemerAbi, groupAbi, recurringAbi, splitterAbi, registryAbi, mockStockTokenAbi, feesAbi } from "../../packages/abi/generated.ts";
import { b } from "../db/db.ts";
import { Sender, chainNow, txShort } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { ensureGift, giftRowId, GIFT_STATE } from "./gifts.ts";
import { movePotContact } from "./link-svc.ts";
import { PriceService, requestTighten, type TokenView } from "./price-svc.ts";
import type { Ctx } from "../lib/ctx.ts";

const ALL = [...escrowAbi, ...redeemerAbi, ...groupAbi, ...recurringAbi, ...splitterAbi, ...registryAbi, ...mockStockTokenAbi] as const;
const transferAbi = [{ type: "event", name: "Transfer", inputs: [{ name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "value", type: "uint256", indexed: false }] }] as const;
const CHUNK = 2_000n;

export class Indexer {
  readonly log = logger("indexer");
  readonly price: PriceService;

  constructor(
    readonly ctx: Ctx,
    readonly guardian: Sender | null,
  ) {
    this.price = new PriceService(ctx);
  }

  get cursorKey() {
    return `${this.ctx.kp}indexer:cursor`;
  }

  /** Indexes every block up to the head. Gives the last block indexed. */
  async sync(): Promise<bigint> {
    const head = await this.ctx.chain.pub.getBlockNumber({ cacheTime: 0 }); // viem caches the head about 4 s by default
    let from = BigInt((await this.ctx.redis.get(this.cursorKey)) ?? this.ctx.d.indexFromBlock);
    const addresses = [this.ctx.d.escrow, this.ctx.d.redeemer, this.ctx.d.group, this.ctx.d.recurring, this.ctx.d.splitter, this.ctx.d.registry, ...this.ctx.d.tokens] as Address[];
    while (from <= head) {
      const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
      const raw = await this.ctx.chain.pub.getLogs({ address: addresses, fromBlock: from, toBlock: to });
      const logs = parseEventLogs({ abi: ALL, logs: raw, strict: false });
      for (const l of logs) await this.#handle(l as unknown as Ev);
      await this.ctx.redis.set(this.cursorKey, (to + 1n).toString());
      from = to + 1n;
    }
    await this.ctx.redis.set(`${this.ctx.kp}hb:indexer`, String(Date.now()), "EX", 3600);
    await this.ctx.redis.set(`${this.ctx.kp}indexer:head`, head.toString());
    return head;
  }

  async #receipt(tx: Hex) {
    return await this.ctx.chain.pub.getTransactionReceipt({ hash: tx });
  }

  async #handle(l: Ev) {
    const a = l.args ?? {};
    const tx = l.transactionHash as Hex;
    const db = this.ctx.db;
    const src = getAddress(l.address);
    const d = this.ctx.d;
    switch (src === getAddress(d.escrow) ? l.eventName : src === getAddress(d.redeemer) ? `card.${l.eventName}` : src === getAddress(d.group) ? `pot.${l.eventName}` : src === getAddress(d.recurring) ? `plan.${l.eventName}` : src === getAddress(d.splitter) ? `split.${l.eventName}` : src === getAddress(d.registry) ? `reg.${l.eventName}` : `token.${l.eventName}`) {
      case "GiftCreated": {
        const fees = await this.#feesIn(tx);
        const id = await ensureGift(this.ctx, a.giftId as bigint, { tx, ...fees, usd: await this.#usdOfGift(a.giftId as bigint) });
        this.log.info("gift created", { gift: String(a.giftId), row: String(id) });
        break;
      }
      case "GiftPendingBuy":
      case "BuyExecuted":
      case "GiftCancelled":
      case "GiftRefunded":
      case "GiftExtended":
        await ensureGift(this.ctx, a.giftId as bigint);
        if (l.eventName === "BuyExecuted") await db`update gifts set usd_at_send = coalesce(usd_at_send, ${(await this.#usdOfGift(a.giftId as bigint))?.toString() ?? null}) where chain_gift_id = ${String(a.giftId)}`;
        break;
      case "GiftClaimed":
        await this.#claimed(a.giftId as bigint, a.recipient as Address, a.cardLegSucceeded as boolean, tx);
        break;
      case "card.OrderCreated": {
        await db`update card_orders set chain_order_id = ${String(a.orderId)}, state = 'PENDING', fee_usdg = ${String(a.fee)},
          card_usdg = ${String((a.usdgHeld as bigint) - (a.fee as bigint))} where order_hash = ${b(a.orderHash as Hex)}`;
        await this.#feeLedger("card_fee_held", 0n, tx);
        break;
      }
      case "card.Queue": {
        // the contract stores the order hash of the permit that queued the conversion
        let orderHash: Hex | null = await this.ctx.chain.pub
          .readContract({ address: this.ctx.d.redeemer, abi: redeemerAbi, functionName: "queuedOrderHash", args: [a.queueId as bigint] })
          .catch(() => null);
        if (!orderHash || orderHash === `0x${"00".repeat(32)}`) orderHash = await this.#orderHashOfTx(tx);
        if (!orderHash) {
          const m = await db`select order_hash from card_orders where recipient = ${b(a.recipient as Address)} and card_usdg = ${String(a.cardUsdg)}
            and state = 'CREATED' order by created_at desc limit 1`;
          orderHash = m[0] ? (`0x${Buffer.from(m[0].order_hash).toString("hex")}` as Hex) : null;
        }
        if (orderHash) {
          await db`update card_orders set state = 'QUEUED', release_at = to_timestamp(${Number(a.releaseAt)}) where order_hash = ${b(orderHash)}`;
          await this.ctx.redis.hset(`${this.ctx.kp}card:queue`, String(a.queueId), orderHash);
        }
        break;
      }
      case "card.QueueCancelled": {
        const h = await this.ctx.redis.hget(`${this.ctx.kp}card:queue`, String(a.queueId));
        if (h) await db`update card_orders set state = 'CANCELLED', closed_at = now() where order_hash = ${b(h as Hex)}`;
        break;
      }
      case "card.Fulfilled":
      case "card.Rejected":
      case "card.Refunded": {
        const st = l.eventName === "Fulfilled" ? "FULFILLED" : l.eventName === "Rejected" ? "REJECTED" : "REFUNDED";
        await db`update card_orders set state = ${st}, closed_at = now() where chain_order_id = ${String(a.orderId)}`;
        if (st === "FULFILLED") {
          const o = await this.ctx.chain.pub.readContract({ address: d.redeemer, abi: redeemerAbi, functionName: "orders", args: [a.orderId as bigint] });
          await this.#feeLedger("card_fee", o[4], tx);
        }
        break;
      }
      case "pot.PotCreated": {
        const [p] = await this.ctx.chain.pub.readContract({ address: d.group, abi: groupAbi, functionName: "getPot", args: [a.potId as bigint] });
        await db`insert into pots(chain_pot_id, organiser, close_at, state) values (${String(a.potId)}, ${b(p.organiser)}, to_timestamp(${Number(p.closeAt)}), 'OPEN')`;
        break;
      }
      case "pot.Contributed":
        await db`insert into contributions(pot_id, contributor, usdg, withdrawn, tx, ts)
          select id, ${b(a.contributor as Address)}, ${String(a.usdg)}, false, ${b(tx)}, now() from pots where chain_pot_id = ${String(a.potId)}`;
        break;
      case "pot.Withdrawn":
        await db`update contributions set withdrawn = true where contributor = ${b(a.contributor as Address)}
          and pot_id = (select id from pots where chain_pot_id = ${String(a.potId)})`;
        break;
      case "pot.Finalized": {
        const gid = (a.giftId as bigint) > 0n ? await giftRowId(this.ctx, a.giftId as bigint) : null;
        await db`update pots set state = ${gid ? "FINALIZED" : "VOID"}, gift_id = ${gid?.toString() ?? null} where chain_pot_id = ${String(a.potId)}`;
        if (gid) {
          const g = await this.ctx.chain.pub.readContract({ address: d.escrow, abi: escrowAbi, functionName: "gift", args: [a.giftId as bigint] });
          await movePotContact(this.ctx, a.potId as bigint, a.giftId as bigint, Number(g.expiry));
        }
        break;
      }
      case "plan.PlanCreated": {
        const [p, rot] = await this.ctx.chain.pub.readContract({ address: d.recurring, abi: recurringAbi, functionName: "getPlan", args: [a.planId as bigint] });
        await db`insert into plans(chain_plan_id, sender, period_s, count, usdg_per_period, rotation, next_run_at, state)
          values (${String(a.planId)}, ${b(p.sender)}, ${Number(p.period)}, ${p.count}, ${p.usdgPerPeriod.toString()},
          ${JSON.stringify(rot.map((r) => r.token))}, to_timestamp(${Number(p.start)}), 'ACTIVE')`;
        const pk = `${this.ctx.kp}contact:plan-pending:${getAddress(p.sender)}`;
        const pending = await this.ctx.redis.get(pk);
        if (pending) {
          const email = this.ctx.vault.openText(Buffer.from(pending, "base64"), `contact:plan-pending:${getAddress(p.sender)}`);
          await this.ctx.redis.set(`${this.ctx.kp}contact:plan:${a.planId}`, this.ctx.vault.seal(email, `contact:plan:${a.planId}`).toString("base64"));
          await this.ctx.redis.del(pk);
        }
        break;
      }
      case "plan.Ran":
      case "plan.PullFailed": {
        const ok = l.eventName === "Ran";
        await db`insert into plan_runs(plan_id, n, token, raw, status, tx, ts)
          select id, ${Number(a.period)}, ${ok ? b(a.token as Address) : null}, ${ok ? String(a.raw) : null}, ${ok ? "ok" : "pull_failed"}, ${b(tx)}, now()
          from plans where chain_plan_id = ${String(a.planId)}`;
        const next = await this.ctx.chain.pub.readContract({ address: d.recurring, abi: recurringAbi, functionName: "nextRunAt", args: [a.planId as bigint] }).catch(() => null);
        if (next !== null) await db`update plans set next_run_at = to_timestamp(${Number(next)}) where chain_plan_id = ${String(a.planId)}`;
        if (ok && (a.giftId as bigint) === 0n) await this.ctx.redis.rpush(`${this.ctx.kp}notify:plan-arrival`, JSON.stringify({ planId: String(a.planId), period: String(a.period) }));
        break;
      }
      case "plan.PlanEnded":
        await db`update plans set state = 'ENDED' where chain_plan_id = ${String(a.planId)}`;
        break;
      case "plan.Bound":
        await db`update plans set bound_recipient = ${b(a.recipient as Address)} where chain_plan_id = ${String(a.planId)}`;
        break;
      case "split.Distributed":
        await this.#feeLedger("distribute", a.total as bigint, tx);
        break;
      case "reg.StatusChanged": {
        const st = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"][Number(a.status)];
        await db`update tokens set status = ${st} where token = ${b(a.token as Address)}`;
        this.log.info("token status changed", { token: a.token, status: st });
        break;
      }
      case "token.UIMultiplierUpdated": {
        const now = Number(await chainNow(this.ctx.chain));
        if (Number(a.effectiveAt) > now) {
          await this.ctx.alerts.raise({ key: `multiplier:${src}`, severity: "page", text: `scheduled multiplier change on ${this.price.tickerOf(src)} at ${new Date(Number(a.effectiveAt) * 1000).toISOString()}: asking the guardian to set BUY_PAUSED`, data: { token: src } });
          await requestTighten(this.ctx, src, "scheduled multiplier change");
        }
        break;
      }
      default:
        break;
    }
  }

  /** USDG into the FeeSplitter in this transaction (flat fee and spread), split with the fee schedule's spread. */
  async #feesIn(tx: Hex): Promise<{ feeUsdg: bigint; spreadUsdg: bigint }> {
    const r = await this.#receipt(tx);
    const t = parseEventLogs({ abi: transferAbi, logs: r.logs as Log[] }).filter((l) => getAddress(l.address) === getAddress(this.ctx.d.usdg) && getAddress(l.args.to) === getAddress(this.ctx.d.splitter));
    const amounts = t.map((l) => l.args.value);
    const feeUsdg = amounts[0] ?? 0n;
    const spreadUsdg = amounts.slice(1).reduce((x, y) => x + y, 0n);
    if (feeUsdg > 0n) await this.#feeLedger("gift_fee", feeUsdg, tx);
    if (spreadUsdg > 0n) await this.#feeLedger("spread", spreadUsdg, tx);
    return { feeUsdg, spreadUsdg };
  }

  async #feeLedger(kind: string, usdg: bigint, tx: Hex) {
    if (usdg === 0n) return;
    await this.ctx.db`insert into fee_ledger(kind, usdg, tx, ts) values (${kind}, ${usdg.toString()}, ${b(tx)}, now())`;
  }

  async #usdOfGift(giftId: bigint): Promise<bigint | null> {
    const legs = await this.ctx.chain.pub.readContract({ address: this.ctx.d.escrow, abi: escrowAbi, functionName: "giftLegs", args: [giftId] });
    let usd = 0n;
    for (const l of legs) {
      const v = await this.price.view(l.token).catch(() => null);
      if (!v?.refPrice) return null;
      usd += PriceService.usdOf(l.raw, v.refPrice);
    }
    return legs.length ? usd : null;
  }

  async #orderHashOfTx(tx: Hex): Promise<Hex | null> {
    const t = await this.ctx.chain.pub.getTransaction({ hash: tx });
    for (const abi of [redeemerAbi, escrowAbi] as const) {
      try {
        const f = decodeFunctionData({ abi, data: t.input });
        if (f.functionName === "redeemFromAccount") return (f.args[4] as { orderHash: Hex }).orderHash;
        if (f.functionName === "claim") return (f.args[0] as { orderHash: Hex }).orderHash;
      } catch {
        /* not this contract, or a call through an account: try the logs below */
      }
    }
    // a call made through a smart account: find the permit in the CardRedeemer's own OrderCreated/Queue sibling
    const r = await this.#receipt(tx);
    const m = parseEventLogs({ abi: redeemerAbi, logs: r.logs as Log[], eventName: "OrderCreated" });
    return (m[0]?.args.orderHash as Hex) ?? (await this.#orderHashFromAccountCall(t.input));
  }

  /** Decodes redeemFromAccount nested in a smart account execute(target, value, data) call. */
  async #orderHashFromAccountCall(input: Hex): Promise<Hex | null> {
    const idx = input.toLowerCase().indexOf(redeemFromAccountSelector.slice(2));
    if (idx < 0) return null;
    for (let end = input.length; end > idx; end -= 2) {
      try {
        const f = decodeFunctionData({ abi: redeemerAbi, data: `0x${input.slice(idx, end)}` as Hex });
        if (f.functionName === "redeemFromAccount") return (f.args[4] as { orderHash: Hex }).orderHash;
      } catch {
        /* keep trimming */
      }
    }
    return null;
  }

  async #claimed(giftId: bigint, recipient: Address, cardLegSucceeded: boolean, tx: Hex) {
    const id = await ensureGift(this.ctx, giftId);
    if (!id) return;
    const t = await this.ctx.chain.pub.getTransaction({ hash: tx });
    const r = await this.#receipt(tx);
    let cardUsdg = 0n;
    try {
      const f = decodeFunctionData({ abi: escrowAbi, data: t.input });
      if (f.functionName === "claim") cardUsdg = (f.args[0] as { cardUsdg: bigint }).cardUsdg;
    } catch {
      /* submitted through a contract: card amount read from the order below */
    }
    const legs = await this.ctx.chain.pub.readContract({ address: this.ctx.d.escrow, abi: escrowAbi, functionName: "giftLegs", args: [giftId] });
    const keep: Record<string, string> = {};
    const transfers = parseEventLogs({ abi: transferAbi, logs: r.logs as Log[] });
    for (const l of legs) {
      const got = transfers.filter((x) => getAddress(x.address) === getAddress(l.token) && getAddress(x.args.from) === getAddress(this.ctx.d.escrow) && getAddress(x.args.to) === getAddress(recipient)).reduce((s, x) => s + x.args.value, 0n);
      keep[l.token] = got.toString();
    }
    const orders = parseEventLogs({ abi: redeemerAbi, logs: r.logs as Log[], eventName: "OrderCreated" });
    const queued = parseEventLogs({ abi: redeemerAbi, logs: r.logs as Log[], eventName: "Queue" });
    const card = orders[0] ? orders[0].args.usdgHeld - orders[0].args.fee : queued[0] ? queued[0].args.cardUsdg : 0n;
    const fellBack = cardUsdg > 0n && !cardLegSucceeded;
    await this.ctx.db`insert into claims(gift_id, recipient, keep_raw, card_usdg, fell_back, relayer, tx, claimed_at)
      values (${id.toString()}, ${b(recipient)}, ${JSON.stringify(keep)}, ${card.toString()}, ${fellBack}, ${b(t.from)}, ${b(tx)}, now())
      on conflict (gift_id) do nothing`;
    const code = await this.ctx.chain.pub.getCode({ address: recipient });
    const known = await this.ctx.db`select addr from accounts where addr = ${b(recipient)}`;
    if (known.length === 0) {
      await this.ctx.db`insert into accounts(addr, kind, backup_owner, first_gift_id, created_at)
        values (${b(recipient)}, ${code && code !== "0x" ? "contract" : "eoa"}, false, ${id.toString()}, now()) on conflict (addr) do nothing`;
    } else {
      await this.ctx.db`update accounts set first_gift_id = coalesce(first_gift_id, ${id.toString()}) where addr = ${b(recipient)}`;
    }
    await this.ctx.redis.rpush(`${this.ctx.kp}notify:claimed`, giftId.toString());
    this.log.info("gift claimed", { gift: giftId.toString(), fellBack, tx: txShort(tx) });
  }

  /** Watches pause flags and feed age on every token; raises tighten requests for flags. */
  async watch(views?: TokenView[]) {
    const byToken = new Map((views ?? []).map((v) => [v.token, v] as const));
    for (const t of this.price.tokens) {
      // the flag as the price pass just read it from the registry's pause flag source (no second read)
      const v = byToken.get(t) ?? (await this.price.view(t).catch(() => null));
      if (!v) continue;
      const flag = v.pauseFlag;
      // Backend 5 / F11: a raised flag tightens. A flag this service could not read (an RPC failure) pages a person but
      // does not tighten: swaps already revert on chain whenever the flag cannot be read there (Backend 2, rule 3)
      if (flag === true) {
        await this.ctx.alerts.raise({ key: `pauseflag:${t}`, severity: "page", text: `${v.ticker}: the issuer's price pause flag is up: asking the guardian to set BUY_PAUSED`, data: { token: t } });
        await requestTighten(this.ctx, t, "pause flag raised");
      } else if (flag === null) {
        await this.ctx.alerts.raise({ key: `pauseflag-unread:${t}`, severity: "page", text: `${v.ticker}: the issuer's price pause flag could not be read by the indexer (RPC); not tightened, swaps check it on chain`, data: { token: t } });
      }
      if (v.open && v.age !== null && v.age > v.liveMaxAge) {
        await this.ctx.alerts.raise({ key: `feedage:${t}`, severity: "page", text: `${v.ticker}: the feed is ${v.age} s old during the session (live limit ${v.liveMaxAge} s)`, data: { token: t, age: v.age } });
      }
    }
  }

  /** Executes queued tighten requests with the guardian key: BUY_PAUSED only, never the reverse. */
  async tighten(): Promise<Address[]> {
    const done: Address[] = [];
    for (;;) {
      const item = await this.ctx.redis.lpop(`${this.ctx.kp}tighten:queue`);
      if (!item) break;
      const { token, why } = JSON.parse(item) as { token: Address; why: string };
      const status = await this.ctx.chain.pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "status", args: [token] });
      if (Number(status) !== 1) continue; // already tightened or not active
      if (!this.guardian) {
        await this.ctx.alerts.raise({ key: `tighten:${token}`, severity: "page", text: `tighten needed for ${this.price.tickerOf(token)} (${why}) but this indexer has no guardian key` });
        continue;
      }
      const r = await this.guardian.send({ to: this.ctx.d.registry, abi: registryAbi, functionName: "buyPause", args: [token] });
      await this.ctx.alerts.raise({ key: `tightened:${token}`, severity: "page", text: `guardian set BUY_PAUSED on ${this.price.tickerOf(token)} (${why})`, tx: r.transactionHash, data: { tx: txShort(r.transactionHash) } });
      done.push(token);
    }
    return done;
  }

  /** Marks EntryPermits used once their nonce is used on chain (any of the three entry contracts). */
  async markPermits() {
    const rows = await this.ctx.db`select nonce from entry_permits where used = false limit 200`;
    for (const r of rows) {
      const n = BigInt(r.nonce);
      // the three entry contracts read together (one Multicall3 call on the Robinhood chains; this runs every 3 s)
      const used = await Promise.all(
        ([[this.ctx.d.escrow, escrowAbi], [this.ctx.d.group, groupAbi], [this.ctx.d.recurring, recurringAbi]] as const).map(([address, abi]) =>
          this.ctx.chain.pub.readContract({ address, abi: abi as typeof escrowAbi, functionName: "entryNonceUsed", args: [n] }),
        ),
      );
      if (used.some(Boolean)) await this.ctx.db`update entry_permits set used = true where nonce = ${r.nonce}`;
    }
  }

  /**
   * Fast pass: new events into the database, used permits marked. Slow pass: prices (one tick, reused by the watch),
   * pause flags and feed age, then any tighten. Run as two loops so a slow RPC never holds events back behind prices.
   */
  async fast() {
    await this.sync();
    await this.markPermits();
  }
  async slow() {
    const views = await this.price.tick();
    await this.watch(views);
    await this.tighten();
  }
  async once() {
    await this.fast();
    await this.slow();
  }
}

const redeemFromAccountSelector = toFunctionSelector(getAbiItem({ abi: redeemerAbi, name: "redeemFromAccount" }) as AbiFunction);
type Ev = { eventName: string; args: Record<string, unknown>; address: Address; transactionHash: Hex };
export { GIFT_STATE, feesAbi };
