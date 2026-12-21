/**
 * notifier (Backend 5, B5): emails for a scheduled gift ("remind me" to the sender; "send it for me" carries the
 * link to the recipient, then the stored secret is deleted), "your gift was claimed", expiry reminders 7 and 2 days
 * before, and Monthly Stock arrivals. Never card data. Bodies are never logged. If it is down: delays only.
 * Time decisions use the chain's clock. Jobs run on BullMQ (prefix giftavo, Redis DB 7) with retries; job data holds
 * gift ids only, never an address or a secret.
 */
import { escrowAbi } from "../../packages/abi/generated.ts";
import { Queue, Worker, type Job } from "bullmq";
import { getAddress } from "viem";
import { MONITORING } from "../../packages/config/limits.ts";
import { chainNow } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { LinkService } from "./link-svc.ts";
import type { Ctx } from "../lib/ctx.ts";

export const FOOTER =
  "\n\nGiftavo never asks you to paste a link anywhere else, and a real claim never asks for a wallet approval or a payment.\nNot affiliated with Robinhood, Visa, Mastercard, Chainlink or Uniswap.";

export class Notifier {
  readonly log = logger("notifier");
  readonly link: LinkService;
  queue: Queue | null = null;
  worker: Worker | null = null;

  constructor(readonly ctx: Ctx) {
    this.link = new LinkService(ctx);
  }

  get origin() {
    return this.ctx.s.publicOrigin;
  }

  /** Scheduled sends due by chain time. A "send it for me" email carries the link; its secret is then deleted. */
  async sendDue(): Promise<number> {
    const now = Number(await chainNow(this.ctx.chain));
    const due = await this.ctx.db`select s.gift_id, s.mode, s.recipient_email_ct, s.link_secret_ct, g.chain_gift_id, g.state
      from scheduled_sends s join gifts g on g.id = s.gift_id where s.sent_at is null and s.send_at <= to_timestamp(${now})`;
    let n = 0;
    for (const r of due) {
      const rowId = String(r.gift_id);
      const giftId = String(r.chain_gift_id);
      const aad = (f: string) => `scheduled_sends.${f}:${rowId}`;
      if (r.state !== "OPEN" && r.state !== "PENDING_BUY") {
        // cancelled or refunded before the day: nothing to deliver; the secret is deleted unsent
        await this.ctx.db`update scheduled_sends set link_secret_ct = null, sent_at = now() where gift_id = ${rowId}`;
        this.log.info("scheduled delivery dropped: the gift is no longer open", { gift: giftId });
        continue;
      }
      const to = this.ctx.vault.openText(r.recipient_email_ct, aad("recipient_email_ct"));
      if (r.mode === "send") {
        const secret = this.ctx.vault.open(r.link_secret_ct, aad("link_secret_ct"));
        const url = `${this.origin}/g/${giftId}#${secret.toString("hex")}`;
        secret.fill(0);
        await this.ctx.email.send({
          kind: "scheduled-send",
          to,
          subject: "Someone sent you a gift on Giftavo",
          text: `You have a gift waiting. Open it here:\n${url}\n\nThis link is the gift: whoever opens it first can claim it. Keep it to yourself.${FOOTER}`,
        });
        await this.ctx.db`update scheduled_sends set link_secret_ct = null, sent_at = now() where gift_id = ${rowId}`;
        this.log.info("scheduled link sent; stored secret deleted", { gift: giftId });
      } else {
        await this.ctx.email.send({
          kind: "remind-me",
          to,
          subject: "Today is the day to send your Giftavo gift",
          text: `You asked us to remind you: gift ${giftId} can be claimed from today. Forward the link you saved when you made it.${FOOTER}`,
        });
        await this.ctx.db`update scheduled_sends set sent_at = now() where gift_id = ${rowId}`;
      }
      n++;
    }
    return n;
  }

  /**
   * Seconds before expiry for a reminder of `days` days. On mainnet the escrow's minimum expiry is 7 days, so this is
   * exactly `days` days. Test chains shrink it in the same proportion as their minimum expiry (N-009 line 1): 7 and 2
   * days become 70 s and 20 s with the automated preset, 7 and 2 minutes with the manual one.
   */
  #expiryMin: number | null = null; // immutable in GiftEscrow: read once
  async reminderOffset(days: number): Promise<number> {
    this.#expiryMin ??= Number(await this.ctx.chain.pub.readContract({ address: this.ctx.d.escrow, abi: escrowAbi, functionName: "expiryMin" }));
    return Math.floor((days * this.#expiryMin) / 7);
  }

  /** Expiry reminders to the sender 7 and 2 days before (F6), once each. */
  async expiryReminders(): Promise<number> {
    const now = Number(await chainNow(this.ctx.chain));
    let n = 0;
    for (const days of MONITORING.reminderDaysBeforeExpiry) {
      const before = await this.reminderOffset(days);
      const rows = await this.ctx.db`select chain_gift_id, expiry from gifts where state = 'OPEN'
        and expiry > to_timestamp(${now}) and expiry <= to_timestamp(${now + before})`;
      for (const r of rows) {
        const giftId = BigInt(r.chain_gift_id);
        const mark = `${this.ctx.kp}reminded:${days}:${giftId}`;
        if (!(await this.ctx.redis.set(mark, "1", "EX", 100 * 86_400, "NX"))) continue;
        const to = await this.link.contact(giftId, "sender");
        if (!to) continue;
        await this.ctx.email.send({
          kind: `expiry-${days}d`,
          to,
          subject: `Your Giftavo gift has not been claimed yet`,
          text: `Gift ${giftId} has not been claimed. If nobody claims it, it comes back to your wallet when it expires on ${new Date(r.expiry).toUTCString()}. You can also cancel it at any time before a claim.${FOOTER}`,
        });
        n++;
      }
    }
    return n;
  }

  /** "Your gift was claimed" to the sender, from the indexer's list. */
  async claimedNotices(): Promise<number> {
    let n = 0;
    for (;;) {
      const id = await this.ctx.redis.lpop(`${this.ctx.kp}notify:claimed`);
      if (!id) break;
      const to = await this.link.contact(BigInt(id), "sender");
      if (!to) continue;
      await this.ctx.email.send({ kind: "claimed", to, subject: "Your Giftavo gift was claimed", text: `Gift ${id} was claimed.${FOOTER}` });
      n++;
    }
    return n;
  }

  /** Monthly Stock arrivals to a bound recipient (plan contact set at plan.create). */
  async planArrivals(): Promise<number> {
    let n = 0;
    for (;;) {
      const item = await this.ctx.redis.lpop(`${this.ctx.kp}notify:plan-arrival`);
      if (!item) break;
      const { planId, period } = JSON.parse(item) as { planId: string; period: string };
      const sealed = await this.ctx.redis.get(`${this.ctx.kp}contact:plan:${planId}`);
      if (!sealed) continue;
      const to = this.ctx.vault.openText(Buffer.from(sealed, "base64"), `contact:plan:${planId}`);
      await this.ctx.email.send({ kind: "plan-arrival", to, subject: "This month's Monthly Stock has arrived", text: `Month ${Number(period) + 1} of plan ${planId} has arrived in your wallet.${FOOTER}` });
      n++;
    }
    return n;
  }

  async sweep() {
    const out = { scheduled: await this.sendDue(), reminders: await this.expiryReminders(), claimed: await this.claimedNotices(), plans: await this.planArrivals() };
    await this.ctx.redis.set(`${this.ctx.kp}hb:notifier`, String(Date.now()), "EX", 3600);
    return out;
  }

  /** BullMQ: one repeatable sweep job; each run retries on its own if the email provider fails. */
  async start(everyMs = 60_000) {
    const name = `notifier${this.ctx.queueSuffix}`;
    const connection = this.ctx.redis.duplicate();
    this.queue = new Queue(name, { connection, prefix: this.ctx.queuePrefix });
    await this.queue.upsertJobScheduler("sweep", { every: everyMs }, { name: "sweep", opts: { attempts: 5, backoff: { type: "exponential", delay: 2_000 } } });
    this.worker = new Worker(name, async (_job: Job) => await this.sweep(), { connection: this.ctx.redis.duplicate(), prefix: this.ctx.queuePrefix });
    this.worker.on("failed", (_j, e) => this.log.error("sweep failed; will retry", { err: e }));
  }

  async stop() {
    await this.worker?.close();
    await this.queue?.close();
  }
}

export { getAddress };
