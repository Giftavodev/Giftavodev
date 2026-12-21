/**
 * Sender proof (audit 2026-12-21, F2). gift.prepare and pot.contributePrepare count against the sender's gift limits
 * (velocity) when the entry permit is signed. Without proof that the caller controls that wallet, anyone could name a
 * stranger as sender and use up the stranger's daily and 7-day limits. The wallet signs one short message, good for
 * 24 hours; every prepare call carries it. A smart-contract wallet is checked on chain (ERC-1271 / ERC-6492), as
 * link-svc does for contacts. The limits themselves are unchanged.
 */
import { encodePacked, getAddress, keccak256, verifyMessage, type Address, type Hex } from "viem";
import { chainNow } from "../lib/chain.ts";
import type { Ctx } from "../lib/ctx.ts";

export const SENDER_PROOF_S = 24 * 3600;
export type SenderProof = { validUntil: bigint; signature: Hex };

/** What the wallet signs (the site signs the same bytes: giftlink.js senderProofMessage). */
export const senderProofMessage = (sender: Address, chainId: number, validUntil: bigint): Hex =>
  keccak256(encodePacked(["string", "address", "uint256", "uint64"], ["giftavo sender", getAddress(sender), BigInt(chainId), validUntil]));

/** The proof's time window: still valid, and not longer than one day (plus an hour of clock slack). */
export const proofWindowOk = (validUntil: bigint, now: bigint) => validUntil > now && validUntil <= now + BigInt(SENDER_PROOF_S + 3600);

/** True when `proof` is the sender's own signature, still valid and at most a day long. */
export async function senderProofOk(ctx: Ctx, sender: Address, proof: SenderProof | undefined): Promise<boolean> {
  if (!proof) return false;
  if (!proofWindowOk(proof.validUntil, await chainNow(ctx.chain))) return false;
  const key = `${ctx.kp}sender-proof:${keccak256(encodePacked(["address", "uint64", "bytes"], [getAddress(sender), proof.validUntil, proof.signature]))}`;
  if (await ctx.redis.get(key)) return true;
  const raw = senderProofMessage(sender, ctx.s.chainId, proof.validUntil);
  const ok =
    (await verifyMessage({ address: sender, message: { raw }, signature: proof.signature }).catch(() => false)) ||
    (await ctx.chain.pub.verifyMessage({ address: sender, message: { raw }, signature: proof.signature }).catch(() => false));
  if (ok) await ctx.redis.set(key, "1", "EX", SENDER_PROOF_S + 3600);
  return ok;
}
