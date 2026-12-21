/** Gift rows from the chain: shared by the indexer and by the API (a gift is indexed on demand if not seen yet). */
import { getAddress, type Address } from "viem";
import { escrowAbi } from "../../packages/abi/generated.ts";
import { b, hex, addr } from "../db/db.ts";
import type { Ctx } from "../lib/ctx.ts";

export const GIFT_STATE = ["NONE", "PENDING_BUY", "OPEN", "CLAIMED", "CANCELLED", "REFUNDED"] as const;
export const GIFT_SOURCE = ["DIRECT", "POT", "PLAN"] as const;

export type GiftRow = {
  id: bigint;
  chainGiftId: bigint;
  source: string;
  sender: Address;
  claimKey: Address;
  state: string;
  notBefore: number;
  expiry: number;
  guarded: boolean;
  format: string;
  usdAtSend: bigint | null;
};

export async function readGiftOnChain(ctx: Ctx, giftId: bigint) {
  const e = { address: ctx.d.escrow, abi: escrowAbi } as const;
  const [g, legs] = await Promise.all([
    ctx.chain.pub.readContract({ ...e, functionName: "gift", args: [giftId] }),
    ctx.chain.pub.readContract({ ...e, functionName: "giftLegs", args: [giftId] }),
  ]);
  return { g, legs };
}

/** Inserts or refreshes a gift and its legs from chain state. Gives the database id. */
export async function ensureGift(ctx: Ctx, giftId: bigint, extra: { tx?: `0x${string}`; usd?: bigint | null; feeUsdg?: bigint; spreadUsdg?: bigint } = {}): Promise<bigint | null> {
  const { g, legs } = await readGiftOnChain(ctx, giftId);
  if (Number(g.state) === 0) return null;
  const state = GIFT_STATE[Number(g.state)]!;
  const source = GIFT_SOURCE[Number(g.source)]!;
  const format = source === "POT" ? "pot" : source === "PLAN" ? "plan" : legs.length > 1 ? "bundle" : "single";
  const guarded = g.guard !== "0x0000000000000000000000000000000000000000";
  const rows = await ctx.db`
    insert into gifts(chain_gift_id, source, sender_addr, claim_key, state, not_before, expiry, guarded, format, usd_at_send, fee_usdg, spread_usdg, created_tx, created_at)
    values (${giftId.toString()}, ${source}, ${b(g.sender)}, ${b(g.claimKey)}, ${state}, to_timestamp(${Number(g.notBefore)}), to_timestamp(${Number(g.expiry)}),
            ${guarded}, ${format}, ${extra.usd?.toString() ?? null}, ${extra.feeUsdg?.toString() ?? null}, ${extra.spreadUsdg?.toString() ?? null},
            ${extra.tx ? b(extra.tx) : null}, to_timestamp(${Number(g.createdAt)}))
    on conflict (chain_gift_id) do update set state = excluded.state, expiry = excluded.expiry,
      usd_at_send = coalesce(gifts.usd_at_send, excluded.usd_at_send), fee_usdg = coalesce(gifts.fee_usdg, excluded.fee_usdg),
      spread_usdg = coalesce(gifts.spread_usdg, excluded.spread_usdg), created_tx = coalesce(gifts.created_tx, excluded.created_tx)
    returning id`;
  const id = BigInt(rows[0].id);
  for (let i = 0; i < legs.length; i++) {
    await ctx.db`insert into gift_legs(gift_id, idx, token, raw) values (${id.toString()}, ${i}, ${b(legs[i]!.token)}, ${legs[i]!.raw.toString()})
      on conflict (gift_id, idx) do update set token = excluded.token, raw = excluded.raw`;
  }
  return id;
}

export async function giftByChainId(ctx: Ctx, giftId: bigint): Promise<GiftRow | null> {
  const r = await ctx.db`select * from gifts where chain_gift_id = ${giftId.toString()}`;
  const x = r[0];
  if (!x) return null;
  return {
    id: BigInt(x.id),
    chainGiftId: BigInt(x.chain_gift_id),
    source: x.source,
    sender: addr(x.sender_addr)!,
    claimKey: addr(x.claim_key)!,
    state: x.state,
    notBefore: Math.floor(new Date(x.not_before).getTime() / 1000),
    expiry: Math.floor(new Date(x.expiry).getTime() / 1000),
    guarded: x.guarded,
    format: x.format,
    usdAtSend: x.usd_at_send === null ? null : BigInt(x.usd_at_send),
  };
}

/** The gift's row id, indexing it from the chain first if needed. */
export async function giftRowId(ctx: Ctx, giftId: bigint): Promise<bigint | null> {
  const g = await giftByChainId(ctx, giftId);
  if (g) return g.id;
  return await ensureGift(ctx, giftId);
}

export const sameAddr = (a: string | null | undefined, c: string | null | undefined) => !!a && !!c && getAddress(a) === getAddress(c);
export { hex };
