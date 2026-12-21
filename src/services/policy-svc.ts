/**
 * policy-svc (Backend 5, 9): geofence, sanctions screening, velocity and caps; signs EntryPermits (new gifts, pot
 * contributions, plan runs). Down means no new entries; exits never ask for a permit (Backend 0).
 *   geofence   network location (the edge's country header) against the issuer's list in packages/config/geofence.ts;
 *              a missing location is refused, like a listed one (SPEC_NOTES S-023)
 *   screening  the paying wallet against the public sanctions address list (packages/config/sanctions-eth.json); no
 *              on-chain sanctions oracle exists on 4663 or 46630 (chain-facts T8)
 *   velocity   working numbers (Backend 9): $2,000 of gifts per paying wallet per 7 days, 10 gifts per wallet per day,
 *              in the velocity table by UTC day of chain time
 *   caps       $10 minimum and the per-gift cap read from the registry; the guard is required above $250
 */
import { senderProofOk, type SenderProof } from "./sender-proof.ts";
import { randomBytes } from "node:crypto";
import { getAddress, keccak256, encodeAbiParameters, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { registryAbi, feesAbi } from "../../packages/abi/generated.ts";
import { BLOCKED_COUNTRIES } from "../../packages/config/geofence.ts";
import sanctions from "../../packages/config/sanctions-eth.json" with { type: "json" };
import { GIFT, VELOCITY } from "../../packages/config/limits.ts";
import { domain, entryPermitTypes, legsHash as hashLegs, type EntryPermit } from "../lib/eip712.ts";
import { chainNow } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { b } from "../db/db.ts";
import type { Ctx } from "../lib/ctx.ts";

const SANCTIONED = new Set(sanctions.addresses.map((a) => a.toLowerCase()));
export const PERMIT_VALID_S = 30 * 60;
const USDG = 1_000_000n; // 6 decimals
const centsToUsdg = (c: number) => (BigInt(c) * USDG) / 100n;

export class PolicyRefused extends Error {
  constructor(
    readonly code: "region" | "location_unknown" | "screening" | "velocity" | "amount" | "token" | "schedule_cap" | "sender_proof",
    msg: string,
  ) {
    super(msg);
  }
}

export type Target = "escrow" | "group" | "recurring";

export class PolicyService {
  readonly log = logger("policy-svc");
  constructor(
    readonly ctx: Ctx,
    readonly signer: PrivateKeyAccount,
  ) {}

  geofence(country: string | null | undefined): string {
    const c = (country ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(c) || c === "XX" || c === "T1") throw new PolicyRefused("location_unknown", "Your location could not be confirmed, so this is not available.");
    if (BLOCKED_COUNTRIES.has(c)) throw new PolicyRefused("region", "Giftavo is not available in your region.");
    return c;
  }

  async screen(addr: Address): Promise<string> {
    if (SANCTIONED.has(addr.toLowerCase())) {
      await this.ctx.db`insert into screening_hits(addr, list, ts) values (${b(addr)}, 'ofac-sdn-eth', now())`;
      this.log.warn("screening hit", { addr });
      throw new PolicyRefused("screening", "This wallet cannot send gifts.");
    }
    return `clear:ofac-sdn-eth@${sanctions.sourceUpdated.slice(0, 10)}`;
  }

  async requireGiftable(tokens: Address[]) {
    for (const t of tokens) {
      try {
        await this.ctx.chain.pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "requireGiftable", args: [t] });
      } catch {
        throw new PolicyRefused("token", "That token cannot be gifted.");
      }
    }
  }

  static subject(addr: Address): Hex {
    return keccak256(encodeAbiParameters([{ type: "string" }, { type: "address" }], ["wallet", getAddress(addr)]));
  }

  /** The last n velocity windows, newest first: UTC days on mainnet ("d:2026-12-21"); on the test chains windows of
   *  GIFTAVO_VELOCITY_DAY_S seconds (N-035), named by their start ("d:2026-12-21T01:10:00"). */
  async #days(now: number, n: number): Promise<string[]> {
    const day = this.ctx.s.velocityDayS;
    const start = Math.floor(now / day) * day;
    return Array.from({ length: n }, (_, i) => {
      const iso = new Date((start - i * day) * 1000).toISOString();
      return `d:${day === 86_400 ? iso.slice(0, 10) : iso.slice(0, 19)}`;
    });
  }

  /** Checks the velocity limits for one more entry of `usd`, and records it when `record`. */
  async velocity(addr: Address, usd: bigint, countsAsGift: boolean, record: boolean) {
    const now = Number(await chainNow(this.ctx.chain));
    const subj = b(PolicyService.subject(addr));
    const days = await this.#days(now, 7);
    const rows = await this.ctx.db`select "window", usd, count from velocity where subject_hash = ${subj} and "window" in ${this.ctx.db(days)}`;
    const usd7 = rows.reduce((s: bigint, r: { usd: string }) => s + BigInt(r.usd), 0n);
    const today = rows.find((r: { window: string }) => r.window === days[0]);
    if (usd7 + usd > centsToUsdg(VELOCITY.perWalletPer7DaysCents)) throw new PolicyRefused("velocity", "This wallet has reached its gift limit for the last 7 days.");
    if (countsAsGift && (today?.count ?? 0) + 1 > VELOCITY.giftsPerWalletPerDay) throw new PolicyRefused("velocity", "This wallet has reached its gift limit for today.");
    if (record) {
      await this.ctx.db`insert into velocity(subject_hash, "window", usd, count) values (${subj}, ${days[0]}, ${usd.toString()}, ${countsAsGift ? 1 : 0})
        on conflict (subject_hash, "window") do update set usd = velocity.usd + excluded.usd, count = velocity.count + excluded.count`;
    }
  }

  /**
   * Only the sender's own wallet may spend the sender's gift limits (audit 2026-12-21, F2): a 24-hour signed proof
   * (sender-proof.ts), checked after region, screening and caps, before the limits are counted.
   */
  async requireSenderProof(sender: Address, proof: SenderProof | undefined) {
    if (!(await senderProofOk(this.ctx, sender, proof))) throw new PolicyRefused("sender_proof", "Confirm with your wallet that it is yours, then try again.");
  }

  async amountCaps(usd: bigint) {
    const max = await this.ctx.chain.pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "giftUsdgMax" });
    const min = await this.ctx.chain.pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "giftUsdgMin" });
    if (usd < min) throw new PolicyRefused("amount", "Gifts start at $10.");
    if (usd > max) throw new PolicyRefused("amount", `The most one gift can hold is $${Number(max / USDG)}.`);
  }

  static guardRequired(usd: bigint) {
    return usd > centsToUsdg(GIFT.guardOptionalUpToCents);
  }

  async sign(target: Target, sender: Address, legs: Hex, usdCap: bigint, guardRequired: boolean, geo: string, screening: string): Promise<EntryPermit> {
    const now = Number(await chainNow(this.ctx.chain));
    const nonce = BigInt(`0x${randomBytes(31).toString("hex")}`);
    const validUntil = BigInt(now + PERMIT_VALID_S);
    const address = target === "escrow" ? this.ctx.d.escrow : target === "group" ? this.ctx.d.group : this.ctx.d.recurring;
    const name = target === "escrow" ? "GiftEscrow" : target === "group" ? "GroupGift" : "RecurringGift";
    const message = { sender: getAddress(sender), legsHash: legs, usdCap, guardRequired, validUntil, nonce };
    const signature = await this.signer.signTypedData({ domain: domain(name, this.ctx.s.chainId, address), types: entryPermitTypes, primaryType: "EntryPermit", message });
    await this.ctx.db`insert into entry_permits(nonce, sender, legs_hash, usd_cap, valid_until, geo, screening, used)
      values (${nonce.toString()}, ${b(sender)}, ${b(legs)}, ${usdCap.toString()}, to_timestamp(${Number(validUntil)}), ${geo}, ${screening}, false)`;
    return { ...message, signature };
  }

  /** gift.prepare: the checks, then an EntryPermit for GiftEscrow. `usd` is the gift's USD value (6 decimals). */
  async prepareGift(p: { sender: Address; country: string | null; tokens: Address[]; amounts: bigint[]; usd: bigint; scheduled?: "send" | null; senderProof?: SenderProof }) {
    const geo = this.geofence(p.country);
    await this.requireGiftable(p.tokens);
    const screening = await this.screen(p.sender);
    await this.amountCaps(p.usd);
    if (p.scheduled === "send" && p.usd > centsToUsdg(GIFT.sendItForMeCapCents)) throw new PolicyRefused("schedule_cap", "\"Send it for me\" gifts hold at most $250.");
    await this.requireSenderProof(p.sender, p.senderProof);
    await this.velocity(p.sender, p.usd, true, false);
    const guardRequired = PolicyService.guardRequired(p.usd);
    const permit = await this.sign("escrow", p.sender, hashLegs(p.tokens, p.amounts), p.usd, guardRequired, geo, screening);
    await this.velocity(p.sender, p.usd, true, true);
    this.log.info("entry permit signed", { target: "escrow", usd: p.usd.toString(), guardRequired });
    return { permit, guardRequired, geo };
  }

  async preparePot(p: { organiser: Address; country: string | null; tokens: Address[]; weights: bigint[] }) {
    const geo = this.geofence(p.country);
    await this.requireGiftable(p.tokens);
    const screening = await this.screen(p.organiser);
    const max = await this.ctx.chain.pub.readContract({ address: this.ctx.d.registry, abi: registryAbi, functionName: "giftUsdgMax" });
    return { permit: await this.sign("group", p.organiser, hashLegs(p.tokens, p.weights), max, PolicyService.guardRequired(max), geo, screening) };
  }

  async prepareContribution(p: { contributor: Address; country: string | null; potId: bigint; usdg: bigint; guardRequired: boolean; senderProof?: SenderProof }) {
    const geo = this.geofence(p.country);
    const screening = await this.screen(p.contributor);
    await this.requireSenderProof(p.contributor, p.senderProof);
    await this.velocity(p.contributor, p.usdg, false, false);
    const legs = keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [p.potId, p.usdg]));
    const permit = await this.sign("group", p.contributor, legs, p.usdg, p.guardRequired, geo, screening);
    await this.velocity(p.contributor, p.usdg, false, true);
    return { permit };
  }

  async preparePlan(p: { sender: Address; country: string | null; tokens: Address[]; usdgPerPeriod: bigint }) {
    const geo = this.geofence(p.country);
    await this.requireGiftable(p.tokens);
    const screening = await this.screen(p.sender);
    await this.amountCaps(p.usdgPerPeriod);
    const amounts = p.tokens.map(() => p.usdgPerPeriod);
    return { permit: await this.sign("recurring", p.sender, hashLegs(p.tokens, amounts), p.usdgPerPeriod, PolicyService.guardRequired(p.usdgPerPeriod), geo, screening) };
  }

  /** A plan run: every period is a new entry, so screening and caps run again (Backend 3.6). No location: the sender
   *  is not present at run time; the location was checked at plan creation. */
  async planRunPermit(p: { sender: Address; planId: bigint; period: bigint; usdgPerPeriod: bigint; guardRequired: boolean }) {
    const screening = await this.screen(p.sender);
    await this.velocity(p.sender, p.usdgPerPeriod, true, false);
    const legs = keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [p.planId, p.period]));
    const permit = await this.sign("recurring", p.sender, legs, p.usdgPerPeriod, p.guardRequired, "plan-run", screening);
    await this.velocity(p.sender, p.usdgPerPeriod, true, true);
    return { permit };
  }

  async fees(sender: Address, usd: bigint) {
    const f = { address: this.ctx.d.fees, abi: feesAbi } as const;
    const [flat, spread] = await Promise.all([
      this.ctx.chain.pub.readContract({ ...f, functionName: "flatFee", args: [sender, usd] }),
      this.ctx.chain.pub.readContract({ ...f, functionName: "spreadFee", args: [sender, usd] }),
    ]);
    return { flat, spread };
  }
}
