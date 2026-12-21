/**
 * Gift lists for the web app's overview, Inbox, Sent gifts, Activity and CSV (owner decision N-027, FRONTEND-GAPS G12).
 * Read only, from the indexer's tables, and only for an address that proves itself: the caller signs
 * historyMessage(address, ts) with that address (a wallet, or a passkey account through ERC-1271 / ERC-6492), at most
 * an hour old. On a gift the address sent, the recipient's choice (keep, card, who claimed) is never returned:
 * only the gift's state.
 */
import { getAddress, type Address, type Hex } from "viem";
import type { Ctx } from "../lib/ctx.ts";
import { chainNow } from "../lib/chain.ts";
import { b } from "../db/db.ts";

export const HISTORY_MAX_AGE_S = 3600n;
export const historyMessage = (address: Address, ts: bigint) => `Giftavo: show my gifts\naddress: ${getAddress(address)}\ntime: ${ts}`;

export class HistoryRefused extends Error {}

const hex = (x: Uint8Array | Buffer | null | undefined): Hex | null => (x ? (`0x${Buffer.from(x).toString("hex")}` as Hex) : null);
const addr = (x: Uint8Array | Buffer | null | undefined): Address | null => (x ? getAddress(hex(x)!) : null);
const secs = (t: Date | null | undefined) => (t ? Math.floor(t.getTime() / 1000) : null);

export async function verifyHistoryRequest(ctx: Ctx, address: Address, ts: bigint, signature: Hex): Promise<void> {
  const now = await chainNow(ctx.chain);
  const age = now > ts ? now - ts : ts - now;
  if (age > HISTORY_MAX_AGE_S) throw new HistoryRefused("this request is too old: sign again");
  const ok = await ctx.chain.pub.verifyMessage({ address, message: historyMessage(address, ts), signature }).catch(() => false);
  if (!ok) throw new HistoryRefused("the signature does not match this address");
}

export async function history(ctx: Ctx, address: Address) {
  const me = b(getAddress(address));
  const legsOf = async (ids: bigint[]) => {
    if (!ids.length) return new Map<string, { token: Address; raw: string }[]>();
    const rows = await ctx.db`select gift_id, idx, token, raw from gift_legs where gift_id in ${ctx.db(ids.map(String))} order by gift_id, idx`;
    const m = new Map<string, { token: Address; raw: string }[]>();
    for (const r of rows) {
      const k = String(r.gift_id);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push({ token: addr(r.token)!, raw: String(r.raw) });
    }
    return m;
  };
  // gifts this address sent: state only, never who claimed or how
  const sentRows = await ctx.db`select g.id, g.chain_gift_id, g.source, g.state, g.not_before, g.expiry, g.guarded, g.format,
      g.usd_at_send, g.fee_usdg, g.spread_usdg, g.created_at, c.claimed_at
    from gifts g left join claims c on c.gift_id = g.id
    where g.sender_addr = ${me} or g.id in (select gift_id from pots where organiser = ${me} and gift_id is not null) order by g.created_at desc limit 500`;
  // gifts this address received (claimed to it): its own choice is its own to see
  const gotRows = await ctx.db`select g.id, g.chain_gift_id, g.source, g.state, g.not_before, g.expiry, g.guarded, g.format,
      g.usd_at_send, g.created_at, g.sender_addr, c.keep_raw, c.card_usdg, c.fell_back, c.claimed_at, c.tx
    from claims c join gifts g on g.id = c.gift_id where c.recipient = ${me} order by c.claimed_at desc limit 500`;
  const legs = await legsOf([...sentRows, ...gotRows].map((r: Record<string, any>) => BigInt(r.id)));
  const gift = (r: Record<string, unknown>) => ({
    giftId: String(r.chain_gift_id),
    source: r.source as string,
    state: r.state as string,
    format: r.format as string,
    notBefore: secs(r.not_before as Date),
    expiry: secs(r.expiry as Date),
    guarded: !!r.guarded,
    usdAtSend: r.usd_at_send === null || r.usd_at_send === undefined ? null : String(r.usd_at_send),
    createdAt: secs(r.created_at as Date),
    legs: legs.get(String(r.id)) ?? [],
  });
  const sent = sentRows.map((r: Record<string, any>) => ({
    ...gift(r),
    feeUsdg: r.fee_usdg === null ? null : String(r.fee_usdg),
    spreadUsdg: r.spread_usdg === null ? null : String(r.spread_usdg),
    // when it closed (claim, cancel or refund all look alike here apart from the state)
    closedAt: secs(r.claimed_at as Date),
  }));
  const received = gotRows.map((r: Record<string, any>) => ({
    ...gift(r),
    from: addr(r.sender_addr as Buffer),
    keepRaw: r.keep_raw ?? null,
    cardUsdg: r.card_usdg === null ? null : String(r.card_usdg),
    fellBack: !!r.fell_back,
    claimedAt: secs(r.claimed_at as Date),
    tx: hex(r.tx as Buffer),
  }));
  const pots = (await ctx.db`select p.chain_pot_id, p.close_at, p.state, g.chain_gift_id,
      (select coalesce(sum(usdg), 0) from contributions c where c.pot_id = p.id and not c.withdrawn) as total,
      (select coalesce(sum(usdg), 0) from contributions c where c.pot_id = p.id and not c.withdrawn and c.contributor = ${me}) as mine,
      p.organiser = ${me} as organiser
    from pots p left join gifts g on g.id = p.gift_id
    where p.organiser = ${me} or exists (select 1 from contributions c where c.pot_id = p.id and c.contributor = ${me})
    order by p.id desc limit 200`).map((r: Record<string, any>) => ({
    potId: String(r.chain_pot_id),
    closeAt: secs(r.close_at as Date),
    state: r.state as string,
    giftId: r.chain_gift_id === null ? null : String(r.chain_gift_id),
    totalUsdg: String(r.total),
    mineUsdg: String(r.mine),
    organiser: !!r.organiser,
  }));
  const plans = (await ctx.db`select chain_plan_id, period_s, count, usdg_per_period, state, next_run_at,
      (select count(*) from plan_runs r where r.plan_id = plans.id and r.status = 'ok') as runs
    from plans where sender = ${me} order by id desc limit 200`).map((r: Record<string, any>) => ({
    planId: String(r.chain_plan_id),
    periodS: Number(r.period_s),
    count: Number(r.count),
    usdgPerPeriod: String(r.usdg_per_period),
    state: r.state as string,
    nextRunAt: secs(r.next_run_at as Date),
    runs: Number(r.runs),
  }));
  // card orders for this address as the recipient (its own choice): never the email or name
  const cards = (await ctx.db`select id, chain_order_id, card_usdg, fee_usdg, state, release_at, created_at, closed_at
    from card_orders where recipient = ${me} order by created_at desc limit 200`).map((r: Record<string, any>) => ({
    orderId: String(r.id),
    queueId: r.chain_order_id === null ? null : String(r.chain_order_id),
    cardUsdg: r.card_usdg === null ? null : String(r.card_usdg),
    feeUsdg: r.fee_usdg === null ? null : String(r.fee_usdg),
    state: r.state as string,
    releaseAt: secs(r.release_at as Date),
    createdAt: secs(r.created_at as Date),
    closedAt: secs(r.closed_at as Date),
  }));
  return { address: getAddress(address), sent, received, pots, plans, cards };
}
