/**
 * stats.public (Backend 7, 9; E2): paid, claimed, expired and refunded gifts; distinct senders and recipients; card
 * orders fulfilled and refunded; and the self-gifting flags (Backend 9: "flag sender-equals-recipient clusters").
 * Definitions:
 *   paid       every gift created with stock or money in it (PENDING_BUY included)
 *   expired    gifts whose expiry passed unclaimed (refunded by expiry, or still waiting for that refund)
 *   refunded   gifts whose stock or USDG went back to the sender (expiry refund or the sender's cancel)
 *   senderEqualsRecipient   claimed gifts whose recipient is the sender's own address
 *   twoWayPairs             address pairs that each claimed a gift from the other (a two-address cluster)
 */
import { chainNow } from "../lib/chain.ts";
import type { Ctx } from "../lib/ctx.ts";

export async function publicStats(ctx: Ctx) {
  const now = Number(await chainNow(ctx.chain));
  const [g] = await ctx.db`select
      count(*)::int as paid,
      count(*) filter (where state = 'CLAIMED')::int as claimed,
      count(*) filter (where state = 'REFUNDED' or (state = 'OPEN' and expiry <= to_timestamp(${now})))::int as expired,
      count(*) filter (where state in ('REFUNDED', 'CANCELLED'))::int as refunded,
      count(distinct sender_addr)::int as senders
    from gifts`;
  const [r] = await ctx.db`select count(distinct recipient)::int as recipients from claims`;
  const [self] = await ctx.db`select count(*)::int as n from claims c join gifts g on g.id = c.gift_id where c.recipient = g.sender_addr`;
  const [pairs] = await ctx.db`with e as (select distinct g.sender_addr as a, c.recipient as b from claims c join gifts g on g.id = c.gift_id where c.recipient <> g.sender_addr)
    select count(*)::int as n from e x join e y on x.a = y.b and x.b = y.a where x.a < x.b`;
  const [cards] = await ctx.db`select count(*) filter (where state = 'FULFILLED')::int as fulfilled,
      count(*) filter (where state in ('REFUNDED', 'REJECTED'))::int as refunded from card_orders`;
  return {
    asOf: new Date(now * 1000).toISOString(),
    gifts: { paid: g.paid, claimed: g.claimed, expired: g.expired, refunded: g.refunded },
    distinctSenders: g.senders,
    distinctRecipients: r.recipients,
    cardOrders: { fulfilled: cards.fulfilled, refunded: cards.refunded },
    flags: { senderEqualsRecipient: self.n, twoWayPairs: pairs.n },
  };
}
