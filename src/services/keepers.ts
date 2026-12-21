/**
 * keepers (Backend 5; B4): expiry refunds, pending buys, pot finalisation, plan runs, fee distribution, burns, and the
 * card leg's own permissionless calls (an order refund after its timeout; a queued conversion after releaseAt, with a
 * fresh OrderPermit, F12). Every one of them can be called by anyone; the keepers only pay the gas. A plan run and a
 * queued conversion also need a fresh permit, which the keeper asks policy-svc / card-order-svc for.
 *
 * Two independent instances with separate keys (keeper-a here, keeper-b on the server later). They read the chain
 * directly (not the indexer), so one host's database or indexer going down does not stop the other. Both run the same
 * jobs on the same schedule: whichever comes second finds the work done, its simulation fails and nothing is sent; if
 * both send at the same moment, the second transaction reverts (a little gas, no other effect). Every attempt is
 * written to keeper_runs.
 *
 * Alerts: each keeper writes a heartbeat; a heartbeat older than 10 minutes pages (MONITORING.keeperHeartbeatMissS).
 * Gas of the keepers and relayers, the paymaster deposit and the supplier float alert at 30% and 10% of target.
 */
import { getAddress, type Address, type Hex } from "viem";
import { escrowAbi, groupAbi, recurringAbi, redeemerAbi, splitterAbi, burnerAbi, routerAbi, registryAbi } from "../../packages/abi/generated.ts";
import { MONITORING } from "../../packages/config/limits.ts";
import { entryPointAbi } from "../lib/aa.ts";
import { chainNow, txShort, type Sender } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import type { EntryPermit, OrderPermit } from "../lib/eip712.ts";
import type { Ctx } from "../lib/ctx.ts";

export type PermitSource = {
  planRun: (p: { sender: Address; planId: bigint; period: bigint; usdgPerPeriod: bigint; guardRequired: boolean }) => Promise<{ permit: EntryPermit }>;
  queued: (queueId: bigint) => Promise<OrderPermit>;
};

export type BalanceTarget = { name: string; address?: Address; target: bigint; kind: "gas" | "paymaster" | "float"; read?: () => Promise<bigint> };

export const JOBS = ["expiry-refund", "pending-buy", "pot-finalize", "plan-run", "fee-distribute", "burn", "card-refund", "queued-execute"] as const;
export type Job = (typeof JOBS)[number];

const ERC20_BALANCE = [{ type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] }] as const;
/** from, from+1, …, to-1 (ids to read in one go). */
const range = (from: bigint, to: bigint): bigint[] => { const out: bigint[] = []; for (let i = from; i < to; i++) out.push(i); return out; };
const MULTICALL3_BALANCE = [{ type: "function", name: "getEthBalance", stateMutability: "view", inputs: [{ name: "addr", type: "address" }], outputs: [{ name: "balance", type: "uint256" }] }] as const;

export class Keeper {
  readonly log;
  constructor(
    readonly ctx: Ctx,
    readonly name: "keeper-a" | "keeper-b",
    readonly sender: Sender,
    readonly permits: PermitSource | null,
    readonly opts: { minDistributeUsdg: bigint; balances: BalanceTarget[] } = { minDistributeUsdg: 1_000_000n, balances: [] },
  ) {
    this.log = logger(name);
  }

  async #run(job: Job, target: string, call: () => Promise<{ gasUsed: bigint; effectiveGasPrice: bigint; transactionHash: Hex }>) {
    try {
      const r = await call();
      await this.ctx.db`insert into keeper_runs(job, target, ok, gas_wei, ts) values (${job}, ${target}, true, ${(r.gasUsed * r.effectiveGasPrice).toString()}, now())`;
      this.log.info(`${job} done`, { target, tx: txShort(r.transactionHash) });
      return true;
    } catch (e) {
      await this.ctx.db`insert into keeper_runs(job, target, ok, gas_wei, ts) values (${job}, ${target}, false, 0, now())`;
      this.log.warn(`${job} not sent`, { target, err: e });
      return false;
    }
  }

  async #cursor(kind: string): Promise<bigint> {
    return BigInt((await this.ctx.redis.get(`${this.ctx.kp}keeper:${this.name}:cursor:${kind}`)) ?? "1");
  }
  async #setCursor(kind: string, v: bigint) {
    await this.ctx.redis.set(`${this.ctx.kp}keeper:${this.name}:cursor:${kind}`, v.toString());
  }

  /** Expiry refunds and pending buys: one scan over the gifts not yet closed. */
  async gifts(now: number): Promise<{ refunds: number; buys: number }> {
    const e = { address: this.ctx.d.escrow, abi: escrowAbi } as const;
    const [next, limit] = await Promise.all([this.ctx.chain.pub.readContract({ ...e, functionName: "nextGiftId" }), this.ctx.chain.pub.readContract({ ...e, functionName: "executeBuyLimit" })]);
    const executeBuyLimit = Number(limit);
    let low = await this.#cursor("gift");
    let stillOpen: bigint | null = null;
    let refunds = 0;
    let buys = 0;
    // every gift from the cursor read together (a few Multicall3 calls, not one request per gift each cycle), then
    // handled in order as before
    const ids = range(low, next);
    const all = await Promise.all(ids.map((id) => this.ctx.chain.pub.readContract({ ...e, functionName: "gift", args: [id] })));
    for (const [i, id] of ids.entries()) {
      const g = all[i]!;
      const st = Number(g.state);
      if (st !== 1 && st !== 2) continue; // closed
      stillOpen ??= id;
      if (now >= Number(g.expiry)) {
        if (await this.#run("expiry-refund", `gift:${id}`, () => this.sender.send({ ...e, to: this.ctx.d.escrow, functionName: "refundExpired", args: [id] }))) refunds++;
        continue;
      }
      if (st === 1 && now <= Number(g.createdAt) + executeBuyLimit) {
        const legs = await this.ctx.chain.pub.readContract({ ...e, functionName: "pendingLegs", args: [id] });
        const live = await Promise.all(legs.map((l) => this.ctx.chain.pub.readContract({ address: this.ctx.d.router, abi: routerAbi, functionName: "regime", args: [l.token] }).then((r) => Number(r) === 0).catch(() => false)));
        if (live.every(Boolean) && (await this.#run("pending-buy", `gift:${id}`, () => this.sender.send({ ...e, to: this.ctx.d.escrow, functionName: "executeBuy", args: [id] })))) buys++;
      }
    }
    await this.#setCursor("gift", stillOpen ?? next);
    return { refunds, buys };
  }

  async pots(now: number): Promise<number> {
    const g = { address: this.ctx.d.group, abi: groupAbi } as const;
    const next = await this.ctx.chain.pub.readContract({ ...g, functionName: "nextPotId" });
    let n = 0;
    let stillOpen: bigint | null = null;
    const ids = range(await this.#cursor("pot"), next);
    const all = await Promise.all(ids.map((id) => Promise.all([this.ctx.chain.pub.readContract({ ...g, functionName: "getPot", args: [id] }), this.ctx.chain.pub.readContract({ ...g, functionName: "isVoid", args: [id] })])));
    for (const [i, id] of ids.entries()) {
      const [[p], isVoid] = all[i]!;
      if (Number(p.state) !== 1) continue;
      if (isVoid) continue; // contributors withdraw; nothing for a keeper to do
      stillOpen ??= id;
      if (now >= Number(p.closeAt) && p.total > 0n) {
        if (await this.#run("pot-finalize", `pot:${id}`, () => this.sender.send({ ...g, to: this.ctx.d.group, functionName: "finalize", args: [id] }))) n++;
      }
    }
    await this.#setCursor("pot", stillOpen ?? next);
    return n;
  }

  async plans(now: number): Promise<number> {
    if (!this.permits) return 0;
    const r = { address: this.ctx.d.recurring, abi: recurringAbi } as const;
    const next = await this.ctx.chain.pub.readContract({ ...r, functionName: "nextPlanId" });
    let n = 0;
    const ids = range(1n, next);
    const all = await Promise.all(ids.map((id) => this.ctx.chain.pub.readContract({ ...r, functionName: "getPlan", args: [id] })));
    for (const [i, id] of ids.entries()) {
      const [p] = all[i]!;
      if (Number(p.state) !== 1) continue;
      // a fresh chain time per plan: the cycle's time can be a period old after other sends on a slow chain, and the
      // permit names the period run() computes from block.timestamp
      now = Math.max(now, Number(await chainNow(this.ctx.chain)));
      const period = BigInt(Math.floor((now - Number(p.start)) / Number(p.period)));
      if (period >= BigInt(p.count)) continue;
      const [done, failed] = await Promise.all([this.ctx.chain.pub.readContract({ ...r, functionName: "succeededIn", args: [id, period] }), this.ctx.chain.pub.readContract({ ...r, functionName: "failedIn", args: [id, period] })]);
      const due = Number(p.start) + Number(period) * Number(p.period);
      if (done || failed || now < due) continue;
      const guardRequired = p.guard !== "0x0000000000000000000000000000000000000000" && p.usdgPerPeriod > 250_000_000n;
      if (
        await this.#run("plan-run", `plan:${id}:${period}`, async () => {
          const { permit } = await this.permits!.planRun({ sender: p.sender, planId: id, period, usdgPerPeriod: p.usdgPerPeriod, guardRequired });
          return await this.sender.send({ ...r, to: this.ctx.d.recurring, functionName: "run", args: [id, 0n, permit] });
        })
      )
        n++;
    }
    return n;
  }

  async distribute(): Promise<number> {
    const bal = await this.ctx.chain.pub.readContract({ address: this.ctx.d.usdg, abi: ERC20_BALANCE, functionName: "balanceOf", args: [this.ctx.d.splitter] });
    if (bal < this.opts.minDistributeUsdg) return 0;
    return (await this.#run("fee-distribute", "splitter", () => this.sender.send({ to: this.ctx.d.splitter, abi: splitterAbi, functionName: "distribute" }))) ? 1 : 0;
  }

  async burn(): Promise<number> {
    const bz = { address: this.ctx.d.burner, abi: burnerAbi } as const;
    const pool = await this.ctx.chain.pub.readContract({ ...bz, functionName: "pool" });
    if (pool === "0x0000000000000000000000000000000000000000") return 0; // no $GFTV pool yet: the burn portion waits
    const bal = await this.ctx.chain.pub.readContract({ address: this.ctx.d.usdg, abi: ERC20_BALANCE, functionName: "balanceOf", args: [this.ctx.d.burner] });
    if (bal === 0n) return 0;
    const cap = await this.ctx.chain.pub.readContract({ ...bz, functionName: "maxUsdgPerCall" });
    const amount = bal < cap ? bal : cap;
    return (await this.#run("burn", `usdg:${amount}`, () => this.sender.send({ ...bz, to: this.ctx.d.burner, functionName: "buyAndBurn", args: [amount] }))) ? 1 : 0;
  }

  /** Card orders still PENDING after the refund timeout go back to the recipient as USDG; queued conversions run. */
  async cards(now: number): Promise<{ refunds: number; executed: number }> {
    const c = { address: this.ctx.d.redeemer, abi: redeemerAbi } as const;
    // the three counters together (one Multicall3 call on the Robinhood chains)
    const [timeoutN, next, nq] = await Promise.all([
      this.ctx.chain.pub.readContract({ ...c, functionName: "refundTimeout" }),
      this.ctx.chain.pub.readContract({ ...c, functionName: "nextOrderId" }),
      this.ctx.chain.pub.readContract({ ...c, functionName: "nextQueueId" }),
    ]);
    const timeout = Number(timeoutN);
    let refunds = 0;
    let stillOpen: bigint | null = null;
    const oids = range(await this.#cursor("order"), next);
    const orders = await Promise.all(oids.map((id) => this.ctx.chain.pub.readContract({ ...c, functionName: "orders", args: [id] })));
    for (const [i, id] of oids.entries()) {
      const o = orders[i]!;
      if (Number(o[1]) !== 1) continue;
      stillOpen ??= id;
      if (now >= Number(o[2]) + timeout) {
        if (await this.#run("card-refund", `order:${id}`, () => this.sender.send({ ...c, to: this.ctx.d.redeemer, functionName: "refund", args: [id] }))) refunds++;
      }
    }
    await this.#setCursor("order", stillOpen ?? next);
    let executed = 0;
    if (this.permits) {
      const qids = range(1n, nq);
      const items = await Promise.all(qids.map((q) => this.ctx.chain.pub.readContract({ ...c, functionName: "queued", args: [q] })));
      for (const [i, q] of qids.entries()) {
        const [item] = items[i]!;
        if (Number(item.state) !== 1 || now < Number(item.releaseAt)) continue;
        if (
          await this.#run("queued-execute", `queue:${q}`, async () => {
            const permit = await this.permits!.queued(q);
            return await this.sender.send({ ...c, to: this.ctx.d.redeemer, functionName: "execute", args: [q, permit] });
          })
        )
          executed++;
      }
    }
    return { refunds, executed };
  }

  async heartbeat() {
    await this.ctx.redis.set(`${this.ctx.kp}hb:${this.name}`, String(Date.now()));
  }

  /** Pages when any keeper's heartbeat is older than 10 minutes (wall clock: a dead host stops writing it). */
  static async watchdog(ctx: Ctx, names: string[] = ["keeper-a", "keeper-b"], nowMs = Date.now()): Promise<string[]> {
    const missing: string[] = [];
    for (const n of names) {
      const v = await ctx.redis.get(`${ctx.kp}hb:${n}`);
      const age = v ? (nowMs - Number(v)) / 1000 : Number.POSITIVE_INFINITY;
      if (age > MONITORING.keeperHeartbeatMissS) {
        missing.push(n);
        await ctx.alerts.raise({ key: `heartbeat:${n}`, severity: "page", text: `${n} has sent no heartbeat for ${Number.isFinite(age) ? Math.round(age / 60) + " minutes" : "ever"} (limit 10 minutes)` });
      } else await ctx.alerts.clear(`heartbeat:${n}`);
    }
    return missing;
  }

  async balances() {
    // read together; on the Robinhood chains an ETH balance comes from Multicall3's getEthBalance (the same number as
    // eth_getBalance), so every balance of a cycle goes in one call instead of one request each
    const mc = this.ctx.chain.chain.contracts?.multicall3?.address;
    const values = await Promise.all(
      this.opts.balances.map((t) =>
        t.read ? t.read() : mc ? this.ctx.chain.pub.readContract({ address: mc, abi: MULTICALL3_BALANCE, functionName: "getEthBalance", args: [t.address!] }) : this.ctx.chain.pub.getBalance({ address: t.address! }),
      ),
    );
    for (const [i, t] of this.opts.balances.entries()) await this.ctx.alerts.balance(t.name, values[i]!, t.target, t.kind === "float" ? "USDG" : "wei");
  }

  /** One cycle of every job. */
  async cycle() {
    await this.heartbeat();
    const now = Number(await chainNow(this.ctx.chain));
    // plans first: a plan period is the shortest window a keeper must hit (Backend 3.6)
    const plans = await this.plans(now);
    const g = await this.gifts(now);
    const out = { ...g, pots: await this.pots(now), plans, distributed: await this.distribute(), burns: await this.burn(), ...(await this.cards(now)) };
    await this.balances();
    await Keeper.watchdog(this.ctx);
    await this.heartbeat();
    return out;
  }
}

/** Standard balance targets for a chain: keeper and relayer gas, and the paymaster deposit. */
export function standardBalances(ctx: Ctx, wallets: { name: string; address: Address; targetWei: bigint }[], paymasterTargetWei: bigint): BalanceTarget[] {
  const out: BalanceTarget[] = wallets.map((w) => ({ name: `${w.name} gas`, address: getAddress(w.address), target: w.targetWei, kind: "gas" }));
  const aa = ctx.s.aa;
  if (aa?.paymaster) {
    out.push({ name: "paymaster deposit", target: paymasterTargetWei, kind: "paymaster", read: () => ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster!] }) });
  }
  return out;
}

export { registryAbi };
