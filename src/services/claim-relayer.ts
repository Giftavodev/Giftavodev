/**
 * claim-relayer (Backend 5, B3): simulates and submits claims, and runs the email-code guard: it sends a one-time code
 * to the guard email the sender registered, and on the right code co-signs the exact Claim digest with the guard
 * signer key (so an approval cannot move to another recipient or gift). The relayer cannot claim alone: it has no
 * link secret. If it is down, anyone with ETH for gas in a wallet can send the same voucher (the static claim page).
 * A Monthly Stock gift's first claim also binds the plan (Backend 3.6): the page signs Bind(planId, recipient) with the
 * same link key, the guard co-signs it when the plan has a guard, and the relayer sends bind() after the claim.
 */
export type BindArgs = { planId: bigint; linkSignature: Hex; guardSignature?: Hex };
import { randomInt, createHash, timingSafeEqual } from "node:crypto";
import { encodePacked, getAddress, keccak256, recoverMessageAddress, recoverTypedDataAddress, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { escrowAbi, recurringAbi } from "../../packages/abi/generated.ts";
import { bindTypes, claimShapeOf, claimTyped, domain, NO_ORDER, type ClaimArgs, type ClaimShape, type OrderPermit } from "../lib/eip712.ts";
import { chainNow, txShort, type Sender } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { LinkService } from "./link-svc.ts";
import { giftByChainId, giftRowId } from "./gifts.ts";
import type { Ctx } from "../lib/ctx.ts";

/** What the gift link key signs to ask for a claim code (the site signs the same bytes: giftlink.js). */
export const guardStartMessage = (giftId: bigint): Hex => keccak256(encodePacked(["string", "uint256"], ["giftavo guard code", giftId]));
const NOT_THE_LINK = "open the gift link again on this device: this request is not signed by the gift link";
/** The code request is signed by the gift's link key. */
export const signedByLinkForCode = async (giftId: bigint, claimKey: string, signature: Hex): Promise<boolean> => {
  const signer = await recoverMessageAddress({ message: { raw: guardStartMessage(giftId) }, signature }).catch(() => null);
  return !!signer && getAddress(signer) === getAddress(claimKey);
};
/** The claim is signed by the gift's link key (the voucher the escrow will check). */
export const signedByLinkForClaim = async (chainId: number, escrow: `0x${string}`, args: ClaimArgs, claimKey: string, signature: Hex, shape: ClaimShape = "current"): Promise<boolean> => {
  const signer = await recoverTypedDataAddress({ domain: domain("GiftEscrow", chainId, escrow), ...claimTyped(shape, args), signature }).catch(() => null);
  return !!signer && getAddress(signer) === getAddress(claimKey);
};

export const CODE_TTL_S = 10 * 60;
export const CODE_ATTEMPTS = 5;
/** Codes per gift per 24 hours. With CODE_ATTEMPTS a link thief gets at most 25 guesses a day at a 6-digit code: under
 *  0.25% over the 90-day longest gift life, so a leaked link alone is not enough (Overview 6.1 step 6; SPEC_NOTES S-036). */
export const CODE_SENDS_PER_DAY = 5;

export class GuardError extends Error {}
export class RelayError extends Error {}

const hashCode = (giftId: bigint, code: string) => createHash("sha256").update(`${giftId}:${code}`).digest();

export class ClaimRelayer {
  #shape: ClaimShape | null = null;
  /** The voucher this deployment's escrow checks (escrows deployed before the final audit fix do not sign the pools). */
  async claimShape(): Promise<ClaimShape> {
    if (!this.#shape) this.#shape = claimShapeOf(await this.ctx.chain.pub.readContract({ address: this.ctx.d.escrow, abi: escrowAbi, functionName: "CLAIM_TYPEHASH" }));
    return this.#shape;
  }
  readonly log = logger("claim-relayer");
  readonly link: LinkService;

  constructor(
    readonly ctx: Ctx,
    readonly relayer: Sender,
    readonly guardSigner: PrivateKeyAccount,
  ) {
    this.link = new LinkService(ctx);
  }

  #k(giftId: bigint, what: string) {
    return `${this.ctx.kp}guard:${giftId}:${what}`;
  }

  async #guardedGift(giftId: bigint) {
    await giftRowId(this.ctx, giftId);
    const g = await this.ctx.chain.pub.readContract({ address: this.ctx.d.escrow, abi: escrowAbi, functionName: "gift", args: [giftId] });
    if (Number(g.state) !== 2) throw new GuardError("this gift is not open");
    if (getAddress(g.guard) !== getAddress(this.guardSigner.address)) throw new GuardError("this gift is not guarded by the Giftavo code service");
    return g;
  }

  /**
   * The regular heartbeat (every minute from the API process): the relayer is running and can read the chain. The
   * status page and the watchdog no longer show "late" just because no claim came in for a while.
   */
  async heartbeat(): Promise<void> {
    await this.ctx.chain.pub.getBlockNumber();
    await this.ctx.redis.set(`${this.ctx.kp}hb:claim-relayer`, String(Date.now()), "EX", 3600);
  }

  /**
   * claim.guard.start: emails a 6-digit code to the guard email. Only the holder of the gift link may ask: the request
   * is signed by the link key (audit 2026-12-21: anyone knowing a gift id could use up its 5 codes a day).
   */
  async guardStart(giftId: bigint, signature: Hex) {
    const g = await this.#guardedGift(giftId);
    if (!(await signedByLinkForCode(giftId, g.claimKey, signature))) throw new GuardError(NOT_THE_LINK);
    const to = await this.link.contact(giftId, "guard");
    if (!to) throw new GuardError("the sender has not set the recipient's email for this gift");
    const sends = await this.ctx.redis.incr(this.#k(giftId, "sends"));
    if (sends === 1) await this.ctx.redis.expire(this.#k(giftId, "sends"), 86_400);
    if (sends > CODE_SENDS_PER_DAY) throw new GuardError("too many codes asked for; try again tomorrow");
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    await this.ctx.redis.set(this.#k(giftId, "code"), hashCode(giftId, code).toString("hex"), "EX", CODE_TTL_S);
    await this.ctx.redis.del(this.#k(giftId, "tries"));
    await this.ctx.email.send({ kind: "guard-code", to, subject: "Your Giftavo claim code", text: `Your code is ${code}. It works for 10 minutes. Giftavo will never ask you for it by phone or chat.` });
    const at = to.indexOf("@");
    return { sentTo: `${to.slice(0, 1)}…${to.slice(at)}` };
  }

  /** claim.guard.verify: on the right code, the guard signature over this exact Claim. */
  async guardVerify(giftId: bigint, code: string, args: ClaimArgs, linkSignature: Hex): Promise<Hex> {
    if (args.giftId !== giftId) throw new GuardError("the claim is for another gift");
    const g = await this.#guardedGift(giftId);
    // the link's own signature over this exact claim, before any try is counted (audit 2026-12-21: a stranger could
    // burn the recipient's tries)
    const shape = await this.claimShape();
    if (!(await signedByLinkForClaim(this.ctx.s.chainId, this.ctx.d.escrow, args, g.claimKey, linkSignature, shape))) throw new GuardError(NOT_THE_LINK);
    const tries = await this.ctx.redis.incr(this.#k(giftId, "tries"));
    await this.ctx.redis.expire(this.#k(giftId, "tries"), CODE_TTL_S);
    const want = await this.ctx.redis.get(this.#k(giftId, "code"));
    if (!want) throw new GuardError("no code is waiting: ask for a new one");
    if (tries > CODE_ATTEMPTS) {
      await this.ctx.redis.del(this.#k(giftId, "code"));
      throw new GuardError("too many wrong codes: ask for a new one");
    }
    const ok = /^\d{6}$/.test(code) && timingSafeEqual(hashCode(giftId, code), Buffer.from(want, "hex"));
    if (!ok) throw new GuardError("that code is not right");
    await this.ctx.redis.del(this.#k(giftId, "code"));
    const sig = await this.guardSigner.signTypedData({ domain: domain("GiftEscrow", this.ctx.s.chainId, this.ctx.d.escrow), ...claimTyped(shape, args) });
    this.log.info("guard approved a claim", { gift: giftId.toString() });
    this.#approved.set(giftId.toString(), getAddress(args.recipient));
    return sig;
  }

  /** The guard's Bind signature for a Monthly Stock gift's plan, for the recipient whose claim the code approved. */
  #approved = new Map<string, string>();
  async guardBind(giftId: bigint, recipient: `0x${string}`): Promise<Hex> {
    if (this.#approved.get(giftId.toString()) !== getAddress(recipient)) throw new GuardError("verify the code first");
    const planId = await this.ctx.chain.pub.readContract({ address: this.ctx.d.recurring, abi: recurringAbi, functionName: "planOfGift", args: [giftId] });
    if (planId === 0n) throw new GuardError("this gift is not part of a Monthly Stock plan");
    return await this.guardSigner.signTypedData({ domain: domain("RecurringGift", this.ctx.s.chainId, this.ctx.d.recurring), types: bindTypes, primaryType: "Bind", message: { planId, recipient: getAddress(recipient) } });
  }

  /** claim.submit: simulate, relay, answer with the transaction hash. */
  async submit(args: ClaimArgs, linkSig: Hex, guardSig: Hex = "0x", order: OrderPermit = NO_ORDER, bind?: BindArgs): Promise<{ tx: Hex; block: bigint; bindTx?: Hex }> {
    if (!this.ctx.s.cardSpend && args.cardUsdg > 0n) throw new RelayError("this option is not available: the gift can be kept as stock");
    const now = await chainNow(this.ctx.chain);
    if (args.deadline < now) throw new RelayError("this claim's deadline has passed: sign it again");
    const g = await giftByChainId(this.ctx, args.giftId);
    if (g && g.state !== "OPEN") throw new RelayError(g.state === "CLAIMED" ? "already claimed" : "this gift is no longer open");
    try {
      const r = await this.relayer.send({ to: this.ctx.d.escrow, abi: escrowAbi, functionName: "claim", args: [args, linkSig, guardSig, order] });
      if (r.status !== "success") throw new RelayError("the claim transaction reverted");
      this.log.info("claim relayed", { gift: args.giftId.toString(), tx: txShort(r.transactionHash) });
      await this.ctx.redis.set(`${this.ctx.kp}hb:claim-relayer`, String(Date.now()), "EX", 3600);
      const bindTx = bind ? await this.#bind(bind, args) : undefined;
      return { tx: r.transactionHash, block: r.blockNumber, ...(bindTx ? { bindTx } : {}) };
    } catch (e) {
      if (e instanceof RelayError) throw e;
      const m = /reverted with the following reason:\s*(.*)|Error: (\w+)\(/.exec(String((e as Error).message));
      throw new RelayError(`the claim would fail: ${m?.[1] ?? m?.[2] ?? "simulation reverted"}`);
    }
  }

  /** bind() after a plan gift's first claim; an already bound plan is left as it is (the claim itself stands). */
  async #bind(bind: BindArgs, args: ClaimArgs): Promise<Hex | undefined> {
    const r = this.ctx.d.recurring;
    const planOfGift = await this.ctx.chain.pub.readContract({ address: r, abi: recurringAbi, functionName: "planOfGift", args: [args.giftId] });
    if (planOfGift !== bind.planId) throw new RelayError("this gift is not part of that plan");
    const [plan] = await this.ctx.chain.pub.readContract({ address: r, abi: recurringAbi, functionName: "getPlan", args: [bind.planId] });
    if (plan.recipient !== "0x0000000000000000000000000000000000000000") return undefined;
    try {
      const t = await this.relayer.send({ to: r, abi: recurringAbi, functionName: "bind", args: [bind.planId, args.recipient, bind.linkSignature, bind.guardSignature ?? "0x"] });
      this.log.info("plan bound", { plan: bind.planId.toString(), tx: txShort(t.transactionHash) });
      return t.transactionHash;
    } catch (e) {
      this.log.warn("bind not sent; the claim stands and later months keep arriving as links", { plan: bind.planId.toString(), err: e });
      return undefined;
    }
  }
}
