/**
 * link-svc (Backend 5): gift metadata (encrypted note, design, sender label), unwrap page data, and the vault for
 * "send it for me". At rest it holds ciphertext only: notes and labels are encrypted in the browser with a key from
 * the link secret; scheduled link secrets and email addresses are envelope-encrypted here and the link secret is
 * deleted when the email is sent (F10). If link-svc is down, links still claim through the static claim page.
 *
 * Who may write: the note, design and label need a signature by the gift's claimKey (the link key); the sender's
 * notice email and the guard email need the on-chain sender's signature and are set once (a link thief cannot move a
 * guard code to their own inbox). Backend 6 has no column for those two emails: they are kept envelope-encrypted in
 * Redis DB 7 until the gift closes (SPEC_NOTES S-024).
 */
import { getAddress, keccak256, encodePacked, recoverMessageAddress, verifyMessage, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { groupAbi } from "../../packages/abi/generated.ts";
import { GIFT } from "../../packages/config/limits.ts";
import { looksLikeCiphertext } from "../lib/notes.ts";
import { chainNow } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { b, hex } from "../db/db.ts";
import { giftByChainId, giftRowId, sameAddr } from "./gifts.ts";
import type { Ctx } from "../lib/ctx.ts";

/** The gift wrap styles of the boss's frontend (apps/web/src/dashboard/lib/ledger.js `styles`; the spec stores the design
 *  as text and names none, so the frontend's own ids are the list, SPEC_NOTES N-033). */
export const DESIGNS = ["wrap", "note", "link", "keep", "zero", "split", "group", "monthly"] as const;
const USDG = 1_000_000n;

export class LinkError extends Error {}

export const metaMessage = (giftId: bigint, noteCt: Hex | null, design: string, labelCt: Hex | null) =>
  keccak256(encodePacked(["string", "uint256", "bytes32", "string", "bytes32"], ["giftavo meta", giftId, keccak256(noteCt ?? "0x"), design, keccak256(labelCt ?? "0x")]));

export const contactMessage = (giftId: bigint, senderEmail: string | null, guardEmail: string | null) =>
  keccak256(encodePacked(["string", "uint256", "string", "string"], ["giftavo contacts", giftId, (senderEmail ?? "").toLowerCase(), (guardEmail ?? "").toLowerCase()]));

/** A chip-in pot's guard email (Backend 3.3, S-030): signed by the organiser, set once while the pot is open. */
export const potContactMessage = (potId: bigint, guardEmail: string) =>
  keccak256(encodePacked(["string", "uint256", "string"], ["giftavo pot contact", potId, guardEmail.toLowerCase()]));

/**
 * A pot asks for the email-code guard at creation (S-030), but its gift id exists only when the pot is finalized:
 * the guard email waits under the pot and the indexer moves it onto the gift at Finalized (the same sealed field
 * putContacts writes, so claim.guard.start finds it).
 */
export async function movePotContact(ctx: Ctx, potId: bigint, giftId: bigint, expiry: number) {
  const pk = `${ctx.kp}contact:pot:${potId}`;
  const sealed = await ctx.redis.get(pk);
  if (!sealed) return false;
  const email = ctx.vault.openText(Buffer.from(sealed, "base64"), `contact:pot:${potId}`);
  const k = `${ctx.kp}contact:${giftId}`;
  await ctx.redis.hsetnx(k, "guard", ctx.vault.seal(email, `contact:guard:${giftId}`).toString("base64"));
  await ctx.redis.expire(k, Math.max(60, expiry - Number(await chainNow(ctx.chain)) + 30 * 86_400));
  await ctx.redis.del(pk);
  return true;
}

export const scheduleMessage = (giftId: bigint, mode: string, sendAt: bigint, emailHash: Hex) =>
  keccak256(encodePacked(["string", "uint256", "string", "uint256", "bytes32"], ["giftavo schedule", giftId, mode, sendAt, emailHash]));

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,255}\.[A-Za-z]{2,}$/;

export class LinkService {
  readonly log = logger("link-svc");
  constructor(readonly ctx: Ctx) {}

  async #gift(giftId: bigint) {
    const id = await giftRowId(this.ctx, giftId);
    const g = id ? await giftByChainId(this.ctx, giftId) : null;
    if (!g) throw new LinkError("unknown gift");
    return g;
  }

  async putMeta(p: { giftId: bigint; noteCt: Hex | null; design: string; senderLabelCt: Hex | null; signature: Hex }) {
    const g = await this.#gift(p.giftId);
    if (!(DESIGNS as readonly string[]).includes(p.design)) throw new LinkError("unknown design");
    for (const ct of [p.noteCt, p.senderLabelCt]) if (ct && !looksLikeCiphertext(ct)) throw new LinkError("notes and labels are stored encrypted only");
    const signer = await recoverMessageAddress({ message: { raw: metaMessage(p.giftId, p.noteCt, p.design, p.senderLabelCt) }, signature: p.signature });
    if (!sameAddr(signer, g.claimKey)) throw new LinkError("not signed by this gift's link");
    await this.ctx.db`insert into gift_meta(gift_id, note_ct, design, sender_label_ct) values (${g.id.toString()}, ${p.noteCt ? b(p.noteCt) : null}, ${p.design}, ${p.senderLabelCt ? b(p.senderLabelCt) : null})
      on conflict (gift_id) do update set note_ct = excluded.note_ct, design = excluded.design, sender_label_ct = excluded.sender_label_ct`;
    this.log.info("gift meta stored", { gift: p.giftId.toString(), design: p.design });
  }

  /** A pot's guard email, set once by its organiser while the pot is open (moved onto the gift at Finalized). */
  async putPotContact(p: { potId: bigint; guardEmail: string; signature: Hex }) {
    if (!EMAIL.test(p.guardEmail)) throw new LinkError("not an email address");
    const [pot] = await this.ctx.chain.pub.readContract({ address: this.ctx.d.group, abi: groupAbi, functionName: "getPot", args: [p.potId] });
    if (Number(pot.state) !== 1) throw new LinkError("this pot is closed");
    if (getAddress(pot.guard) === "0x0000000000000000000000000000000000000000") throw new LinkError("this pot has no guard");
    const raw = potContactMessage(p.potId, p.guardEmail);
    const ok =
      (await verifyMessage({ address: pot.organiser, message: { raw }, signature: p.signature }).catch(() => false)) ||
      (await this.ctx.chain.pub.verifyMessage({ address: pot.organiser, message: { raw }, signature: p.signature }).catch(() => false));
    if (!ok) throw new LinkError("not signed by this pot's organiser");
    const k = `${this.ctx.kp}contact:pot:${p.potId}`;
    const set = await this.ctx.redis.set(k, this.ctx.vault.seal(p.guardEmail.toLowerCase(), `contact:pot:${p.potId}`).toString("base64"), "EX", 400 * 86_400, "NX");
    if (!set) throw new LinkError("the guard email is already set for this pot");
  }

  /** The sender's notice email and the guard email (set once, signed by the gift's sender). */
  async putContacts(p: { giftId: bigint; senderEmail: string | null; guardEmail: string | null; signature: Hex }) {
    const g = await this.#gift(p.giftId);
    for (const e of [p.senderEmail, p.guardEmail]) if (e !== null && !EMAIL.test(e)) throw new LinkError("not an email address");
    if (p.guardEmail && !g.guarded) throw new LinkError("this gift has no guard");
    const ok = await verifyMessage({ address: g.sender, message: { raw: contactMessage(p.giftId, p.senderEmail, p.guardEmail) }, signature: p.signature }).catch(() => false);
    const okOnChain = ok || (await this.ctx.chain.pub.verifyMessage({ address: g.sender, message: { raw: contactMessage(p.giftId, p.senderEmail, p.guardEmail) }, signature: p.signature }).catch(() => false));
    if (!okOnChain) throw new LinkError("not signed by this gift's sender");
    const k = `${this.ctx.kp}contact:${p.giftId}`;
    const ttl = Math.max(60, g.expiry - Number(await chainNow(this.ctx.chain)) + 30 * 86_400);
    for (const [field, v] of [["sender", p.senderEmail], ["guard", p.guardEmail]] as const) {
      if (!v) continue;
      const sealed = this.ctx.vault.seal(v.toLowerCase(), `contact:${field}:${p.giftId}`).toString("base64");
      const set = await this.ctx.redis.hsetnx(k, field, sealed);
      if (!set) throw new LinkError(`the ${field} email is already set for this gift`);
    }
    await this.ctx.redis.expire(k, ttl);
  }

  async contact(giftId: bigint, field: "sender" | "guard"): Promise<string | null> {
    const v = await this.ctx.redis.hget(`${this.ctx.kp}contact:${giftId}`, field);
    return v ? this.ctx.vault.openText(Buffer.from(v, "base64"), `contact:${field}:${giftId}`) : null;
  }

  /**
   * gift.schedule. "remind": the sender's own email, the secret never leaves their device; signed by the link key.
   * "send": the link secret itself is handed over (it proves the link), sealed in the vault with the recipient's
   * email, at most $250 (Overview 6.1 step 5), and only for a gift whose notBefore is set on-chain (F10).
   */
  async schedule(p: { giftId: bigint; mode: "remind" | "send"; sendAt: bigint; email: string; linkSecret?: Hex; signature?: Hex }) {
    const g = await this.#gift(p.giftId);
    if (!EMAIL.test(p.email)) throw new LinkError("not an email address");
    if (g.state !== "OPEN" && g.state !== "PENDING_BUY") throw new LinkError("this gift is no longer open");
    const now = Number(await chainNow(this.ctx.chain));
    if (p.mode === "send") {
      if (!p.linkSecret) throw new LinkError("send it for me needs the link");
      if (!sameAddr(privateKeyToAccount(p.linkSecret).address, g.claimKey)) throw new LinkError("that link does not open this gift");
      if (g.usdAtSend === null) throw new LinkError("this gift is still being recorded; try again in a few seconds");
      if (g.usdAtSend > (BigInt(GIFT.sendItForMeCapCents) * USDG) / 100n) throw new LinkError('"send it for me" gifts hold at most $250');
      if (g.notBefore <= now) throw new LinkError("set a delivery date on the gift first (it is set on-chain when the gift is made)");
    } else {
      const sig = p.signature ?? "0x";
      const signer = await recoverMessageAddress({ message: { raw: scheduleMessage(p.giftId, p.mode, p.sendAt, keccak256(encodePacked(["string"], [p.email.toLowerCase()]))) }, signature: sig }).catch(() => null);
      if (!sameAddr(signer, g.claimKey)) throw new LinkError("not signed by this gift's link");
    }
    const sendAt = p.mode === "send" ? Math.max(Number(p.sendAt), g.notBefore) : Number(p.sendAt);
    if (sendAt >= g.expiry) throw new LinkError("the date is after the gift expires");
    const aad = (f: string) => `scheduled_sends.${f}:${g.id}`;
    const emailCt = this.ctx.vault.seal(p.email.toLowerCase(), aad("recipient_email_ct"));
    const secretCt = p.mode === "send" ? this.ctx.vault.seal(Buffer.from(p.linkSecret!.slice(2), "hex"), aad("link_secret_ct")) : null;
    await this.ctx.db`insert into scheduled_sends(gift_id, mode, send_at, recipient_email_ct, link_secret_ct, sent_at)
      values (${g.id.toString()}, ${p.mode}, to_timestamp(${sendAt}), ${emailCt}, ${secretCt}, null)
      on conflict (gift_id) do update set mode = excluded.mode, send_at = excluded.send_at, recipient_email_ct = excluded.recipient_email_ct,
        link_secret_ct = excluded.link_secret_ct, sent_at = null`;
    this.log.info("delivery scheduled", { gift: p.giftId.toString(), mode: p.mode, sendAt });
    return { sendAt };
  }

  /** Unwrap page data (public): design, ciphertexts (decrypted in the browser with the link), first-open time. */
  async meta(giftId: bigint) {
    const g = await giftByChainId(this.ctx, giftId);
    if (!g) return null;
    const r = await this.ctx.db`select note_ct, design, sender_label_ct, opened_at from gift_meta where gift_id = ${g.id.toString()}`;
    const m = r[0];
    if (m && !m.opened_at) await this.ctx.db`update gift_meta set opened_at = now() where gift_id = ${g.id.toString()}`;
    return m ? { noteCt: hex(m.note_ct), design: m.design as string, senderLabelCt: hex(m.sender_label_ct) } : null;
  }
}

export { getAddress, type Address };
