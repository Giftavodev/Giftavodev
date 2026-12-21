# $GFTV

What the spec fixes for the token (Overview 8, Backend 3.7), and what it leaves open. Built in milestone A8, last in
the release order; opened in rollout phase 4 (Overview 15), after the day 60 line is passed.

## What the spec fixes

- **Fixed supply ERC-20.** No mint after deployment, no transfer tax, no admin (Backend 3.7).
- **Launches from a fresh deployer with a new multisig** (Overview 8): a deployer key used for nothing else
  (`giftavo-gftv-deployer`, docs/TESTNET.md), not the contracts' deployer.
- **Access, discount and burn only.**
  - Discount: locking $GFTV waives the flat gift fee and halves the spread, by tier.
  - Access: lockers get higher scheduled-delivery caps, premium unwrap designs, earlier access to new formats and a
    priority card queue.
  - Burn: 5% of all fees goes to the Burner, which buys $GFTV in its open pool and burns it. Until the token exists,
    that portion accumulates.
- **PerksLock:** lock $GFTV for a tier; `unlock` is immediate and ends the tier. It sends nothing to anyone.
- **Burner:** `buyAndBurn` swaps USDG for $GFTV on its pool with a time-weighted price check and a size cap per call,
  then burns.
- $GFTV gives no claim on fees, sends nothing to holders and is not needed to send or receive a gift. Locks can be
  withdrawn at any time; the perks stop.

## Open (TO CONFIRM by the boss; nothing is invented for them, SPEC_NOTES S-007)

| Item | Why it is needed |
|---|---|
| Total supply and initial distribution | the deploy script mints it once |
| Name string (the ticker is $GFTV) | ERC-20 `name()` |
| Lock tiers: amount per tier, and which tier gives which waiver | PerksLock and FeeSchedule |
| The new multisig: signers and threshold | owner of nothing in the token (no admin), but receives the supply |
| The $GFTV pool: venue, pair, starting price and who supplies it | the Burner's pool and its price check |
| Burner size cap per call and price-check window | Backend 3.7 names both, no numbers |

## Wording

Never say the token sends anything to holders, and never call it a claim on fees. Say "access, discount and burn" (Overview 13).
