# Security

Giftavo is in development. No contract is deployed on mainnet. Automated checks only: there has been no human review
of the code yet, and one is planned before any real money.

## Reporting

Please report a vulnerability privately through GitHub's private vulnerability reporting on the public repository
once it is open. Do not open a public issue for a vulnerability.

## Design laws (Backend section 0)

1. A gift is raw units: the escrow records Stock Token balances exactly as `balanceOf` reports them.
2. Exits touch nothing fragile: claiming as stock, cancelling and the expiry refund read no feed, call no pool and need
   no Giftavo service. Stated exception: a gift with the email-code guard needs the guard signer to be claimed.
3. Unknown token means no: only registry addresses can be gifted; a failed lookup reverts.
4. The multiplier is applied once: a `multiplierEmbedded` flag per feed and a sentinel.
5. No admin path to gift money: non-upgradeable contracts, no role can move or seize a gift, hard-coded ceilings.
6. Pause stops entries only, never a claim, cancel, refund or withdrawal.
7. The card leg cannot block a claim: if the sale or the order fails, the stock is delivered instead.
8. No identity data; card numbers never touch Giftavo servers; notes stored as ciphertext.
9. No pay-out vocabulary: a copy linter in CI (`tools/banned-words.ts`).

## Roles (Backend 3.8)

| Role | Can | Cannot |
|---|---|---|
| Admin multisig behind a 48 hour timelock | Add tokens and pools, raise caps, change fees under ceilings, rotate signers | Touch gift money; upgrade anything |
| Guardian (two hot keys) | Pause new gifts, new card orders, set a token to `BUY_PAUSED` | Unpause; touch money |
| Policy signer | Sign EntryPermits (new gifts, pot contributions, plan runs) | Anything after a gift exists; block any claim, cancel, refund or withdrawal |
| Guard signer | Co-sign guarded claims after the email code | Claim alone (it has no link secret) |
| Order signer, fulfilment operator | Sign OrderPermits; mark orders fulfilled, up to the daily cap | Take USDG without marking an order; exceed the cap |
| Relayers, keepers | Pay gas for permissionless calls | Anything else |

Hard-coded in `contracts/src/libraries/SpecConstants.sol`: flat fee ceiling $2.00, spread ceiling 1.00%, card fee
ceiling 8.00%, fee split 8000 / 1000 / 500 / 500. Every delay is a deploy setting; the mainnet deploy refuses any value
but the spec's (`contracts/script/DeploySettings.sol`, tested in `contracts/test/DeploySettings.t.sol`).

## Checks in CI (`.github/workflows/ci.yml`)

| Check | What fails the build |
|---|---|
| `forge build`, `forge test` | a compile error or a failing test |
| `bunx tsc --noEmit`, `bun test` | a type error or a failing test |
| `bun scripts/m0/check.ts` | a required row missing from `chain-facts.json`, or a row without value, block or status |
| `bun scripts/check-secrets.ts` | a secrets file or a secret pattern in any committed file |
| `bun tools/banned-words.ts` | a banned word anywhere in the repo (allowed uses are named with a reason in `tools/banned-words.allow.json`) |
| `bun scripts/check-commits.ts` | a commit not by the project account, or an attribution line in a message |
| Slither on `contracts/src` | any Medium or High finding |

Every action is pinned to a commit SHA; the workflow token is read-only and checkouts keep no credentials.
Dependencies are pinned to exact versions, install scripts are off (`trustedDependencies: []`), and package versions
newer than 3 days are skipped (`bunfig.toml`).

## Slither triage

Each finding gets one line here: id, detector, file and line, verdict, reason. A finding accepted as a false positive
is listed with its reason; a Medium or High is fixed, never accepted.

| Date | Commit | Scope | Result |
|---|---|---|---|
| 2026-12-12 | first commit | `contracts/src` (SpecConstants) with Slither 0.11.6, 102 detectors | 0 findings; nothing to triage |
| 2026-12-12 | Lane A (A1 to A8) | `contracts/src`, Slither 0.11.6, 102 detectors, `--fail-medium` | first run 127 results incl. Medium and High; fixed or triaged below; now 0 High, 0 Medium, 75 Low, 7 Informational, 2 Optimization (exit 0) |

Fixed in code: `GiftEscrow.extend` now `nonReentrant` (it was the one state-changing entry without it); eight locals
initialised explicitly (`uninitialized-local`); a redundant statement in `SwapRouter._swap` removed. Each false
positive below carries `// slither-disable-next-line <detector>` at its site.

| Id | Detector | Location | Verdict | Reason |
|---|---|---|---|---|
| S-01 | arbitrary-send-erc20 (High) | `CardRedeemer._redeemStock` `safeTransferFrom(from, …)` | false positive | `from` is always `msg.sender`: the escrow (only it may call `redeemFromClaim`) or the account owner in `redeemFromAccount`. No caller can name another address. |
| S-02 | uninitialized-state (High) | `CardRedeemer._queued`, `GroupGift._pots`, `RecurringGift._plans` | false positive | Written through `storage` pointers (`Pot storage pot = _pots[id]; pot.x = …`), which the detector does not follow. Tests read every written field back. |
| S-03 | reentrancy-no-eth (Medium) | `GiftEscrow.createGiftWithUsdg`, `GiftEscrow.executeBuy`, `RecurringGift.run` | false positive | State is written after the router call because it records the measured purchase. Every state-changing entry on these contracts is `nonReentrant`; the router is fixed at deploy, has its own transient lock, and only swaps on registry-allowlisted pools. |
| S-04 | reentrancy-balance (Medium) | `SwapRouter.buyExactIn`, `sellExactIn`, `sellForExactOut`; `Burner.buyAndBurn` | by design | The balance before and after the swap is the measurement (spec: raw is measured, never trusted). Callers are fixed; the router's transient lock and the burner's `nonReentrant` block reentry; invariant 9 checks the router holds nothing after every call. |
| S-05 | unused-return (Medium) | router swap calls in escrow, redeemer, pot, plan and router; `latestRoundData` fields; `ECDSA.tryRecover` third value; `observe` second value | by design | Amounts are taken from balance differences, not from return values; only the needed feed fields are used; the error code of `tryRecover` is checked. |
| S-06 | divide-before-multiply (Medium) | `RecurringGift.nextRunAt` | by design | Integer division floors to the start of the current period on purpose. |
| S-07 | incorrect-equality (Medium) | `FeeSplitter.distribute` (`total == 0`), `SwapRouter._band` (`raw == 0`) | by design | Zero checks, not balance equality. |
| S-08 | missing-zero-check (Low, 10) | timelock setters and constructors | accepted, fails closed | An unset policy signer, order signer or operator makes entries revert; exits never read them (design law: exits are never gated). The sequencer feed is the one exception: unset means router guard 2 is skipped (owner decision N-018, 2026-12-19; see the re-audit of that date). |
| S-09 | calls-loop (Low, 44) | loops over at most 5 legs (`MAX_LEGS`) | by design | Bounded by the spec's leg limit; a failing call reverts the whole entry. |
| S-10 | timestamp (Low, 15) | expiry, regime, windows | by design | The spec's rules are time rules; 1-second precision is not relied on. |
| S-11 | reentrancy-benign / reentrancy-events (Low, 6) | entries that emit after the router call | by design | Same as S-03. |
| S-12 | assembly, low-level-calls, cyclomatic-complexity, unindexed-event-address, cache-array-length (Info/Opt) | transient storage slots, `SignatureChecker`, `GiftEscrow.claim` | noted | No change in behaviour. |

## Signer keys and EIP-7702

Giftavo signer keys (policy signer, order signer, guard signer, paymaster signer) are plain keys that must never sign an
EIP-7702 authorization. Contracts check their signatures with OpenZeppelin `SignatureChecker`, which treats any address
with code as an ERC-1271 contract: a delegated signer address would have its signatures checked by the delegate's code
(SPEC_NOTES S-018). The keys live only in `giftavo-<role>` keystores and services.

## Accepted risks

A Medium or Low can be accepted only with the risk and the reason written here. Highs and Criticals cannot be accepted.

| Id | Severity | Risk | Reason |
|---|---|---|---|
| A-L1 | Low | `GroupGift.finalize` and `GiftEscrow.executeBuy` buy with no caller minimum, so a sandwich can move the price up to the registry's LIVE band (working: 1%). | The spec designs it so: "the LIVE band is its only price protection because the caller is not trusted" (Backend 3.2; the same for plan runs, 3.6). Bounded by the band and by `maxUsdgPerSwap`. |
| B-L3 | Low | An unused sponsorship holds its worst-case gas cost in the daily budget for up to 10 minutes. | It is settled to zero when the signature expires; each account has at most 10 a day and must have received a paid gift. The paymaster deposit itself is only charged for operations that land. |

## Known external risks (Backend 14)

- **Issuer intervention.** The issuer can stop, block or remove Stock Tokens. Its admin surface is below; nothing in
  Giftavo removes it. Per-gift caps and the escrow-wide cap per token bound the exposure (Backend 10).

### Stock Token admin surface (T1, T6; chain 4663, read-only, 2026-12-12; re-read 23:43 UTC, unchanged)

Every launch token is a beacon proxy. The beacon `0xe10b6f6B275de231345c20D14Ab812db62151b00` is also the access
registry every token reads its roles from (`ACCESS_CONTROLLED_REGISTRY()`). The implementation is
`0xb35490d6f9163DE4F80d88dc75c3516eb64C5aE2`.

| Function | Where | What it does to a holder such as the escrow |
|---|---|---|
| `pause()` / `unpause()` | registry (all tokens at once) and each token | stops every transfer, so claims as stock and refunds wait |
| `blockAccounts(address[])` / `unblockAccounts` | registry | a blocked address cannot send or receive |
| `isBlocked(address)` | registry and token | read; checked on transfer |
| `adminBurn(address,uint256)` | token | burns tokens from any address |
| `upgradeTo(address)` | registry (beacon) | swaps the code of every token at once |
| `updateMultiplier`, `pauseOracle` / `unpauseOracle` | token | corporate actions; `oraclePaused()` is advisory only |
| `mint`, `burn` | token | supply |

Who holds the roles, replayed from every `RoleGranted` / `RoleRevoked` event of the registry (`chain-facts.json`
`T6.4663.roleHolders`). "Key" means the address has no code: a single key, not a multisig contract.

| Role | Holder(s) |
|---|---|
| `DEFAULT_ADMIN_ROLE` (grants every role) | `0xd6f8378f8e440c65f8382f5f2728c78dfd55b66d` (key) |
| `PAUSER_ROLE` | `0xe7bcb188254bc6ebbff63014dfed4cd4a024f22a` (key) |
| `TOKEN_PAUSER_ROLE` | `0xfccf56b674113d9c4eb0f9b3370930ced9e6ab23` (key) |
| `BLOCKER_ROLE` | `0x913ca87347391218e5de2c17c5a0aeba8b0b28fd` (key) |
| `ADMIN_BURNER_ROLE` | `0x957b6de6525c63349f7619743ef1e0ad93cd74d4` (key) |
| `MULTIPLIER_UPDATER_ROLE` | `0x92905e8d0e2301ba143215b8d86d63ffd4188143` (key) |
| `ORACLE_PAUSER_ROLE` | `0x7369d100c00f28e45d779ac9d4b1c7afa61e4abc` (key) |
| `MINTER_ROLE` | 8 holders, 2 of them contracts (`0x13643b89…9c08`, `0x23e56dfe…34c8`) |
| `BURNER_ROLE` | `0x6e40b50a…d8c1` (key) and the same 2 contracts |
| 4 roles whose names were not matched | one key each (see `chain-facts.json`) |

State on 2026-12-12: registry not paused; 175 addresses blocked; 2 `Upgraded` events, both to the current
implementation. The freeze question (Backend 15 Q1) is answered at the interface and holder level: yes, the issuer can
block, pause or burn from the escrow, each by a single key. This is recorded for the boss (SPEC_NOTES S-002, S-010).
- **Fulfilment trust.** The chain cannot see a card. A compromised operator could mark an undelivered order fulfilled,
  up to the daily cap.
- **Supplier dependency, passkey domain binding, scheduled-send custody, bearer links, guarded claims needing a service,
  relayer outage, Chip-in organiser, off-chain screening, third-party account code, advisory pause flag, open legal
  questions**: as listed in Backend section 14.

## Secrets

Never in the repo: `.env` and `.env.*` are ignored (`.env.example` holds names only). Keys are Foundry keystores
created at hidden prompts by the owner, outside the repo. Nothing prints a secret.

## Internal re-audit of the sequencer guard change, 2026-12-19 (N-018)

Scope: what changed for the owner's decision N-018 (SPEC_NOTES), read line by line: `SwapRouter` guard 2; the off-chain
mirror in `src/lib/regime.ts` and its input in `price-svc`; `DeployMainnet` (`SEQUENCER_FEED` optional, `_optionalContract`),
`DeployTestnet` (no mock sequencer feed), `FlowCheck`, the flow runner and the fork harness; the mainnet preflight; the
Sourcify script. Internal review; no outside human yet.

| Area | Result |
|---|---|
| Guard 2 | With `registry.sequencerFeed()` zero the router skips the uptime read; with a feed set it reverts `SequencerDown` on a non-zero answer and `SequencerGrace` until `sequencerGrace` has passed since `startedAt` (1 hour on mainnet), as before. Nothing else in the contracts reads the feed (searched: only the registry setting and the router). Guards 1 and 3 to 9 are unchanged and still apply with no feed: the per-token feed's freshness (`Stale`, `liveMaxAge`, `maxHeldAge`), the band against the pool, the caps. Exits never called the router's guards (Backend 0) and still do not. |
| Switching a feed on | Only `setSettings`, which is `onlyTimelock` (48 h behind the 2-of-3 admin multisig on mainnet); a guardian cannot set or clear it (test `test_guard2_feedSwitchedOnLaterThroughTheTimelock`). Takes effect for every swap at once; no redeploy (runbook 9). |
| Off-chain mirror | `regime.ts` skips guard 2 exactly when the registry reads zero, so the label the app shows matches what the router does (parity test over every contract vector, with and without a feed). A set feed whose read fails labels PAUSED ("sequencer feed unreadable"), never LIVE. |
| Deploy | `DeployMainnet` accepts `SEQUENCER_FEED` unset; if given it must have code. The preflight reports it as optional. Testnet deployment 3 and the mainnet-fork rehearsal set none, as mainnet will. |

New findings in this round:

| Id | Severity | Where | Finding | Status |
|---|---|---|---|---|
| R-I4 | Info | `SwapRouter` guard 2 | While no uptime feed is set, a swap right after a sequencer outage is not held for the grace period. During the outage itself no ordinary transaction lands (an L2 with one sequencer); after it, the token feed's freshness and the pool band (guards 5 and 7) still refuse a stale or off-band price. | Accepted: owner decision N-018; the timelock sets a feed when Chainlink publishes one. |
| R-I5 | Info | `verify-sourcify.sh` | Would have tried to verify a sequencer feed at the zero address on a deployment that sets none. Found before deployment 3. | **Fixed** (skipped when zero). |

Run counts on the changed code (2026-12-19): `forge test` 229 passed, 0 failed, 2 skipped (fork tests that need
`FORK_RPC_4663`); `bun test` and both type checks pass (counts in PROGRESS.md); mainnet-fork rehearsal E1 on 4663:
**13 of 13 pass** (log `~/.giftavo/evidence/e1-4663-20261219-n018/`); `FOUNDRY_INVARIANT_RUNS=10000 FOUNDRY_INVARIANT_DEPTH=100`:
InvariantsTest 10 invariants, 10,000 runs, 1,000,000 calls, pass (2,749 s); InvariantsBrokenTest 2 invariants,
1,000,000 calls, pass (444 s); TokenInvariantsTest 4 invariants, 1,000,000 calls, pass (680 s) (log
`~/.giftavo/evidence/invariants-20261219-n018/`); Slither with the CI settings: no Medium or High.
Deployment 3 rehearsed on a local fork of the live testnet with the manual preset: budget rehearsal PASS (check-deploy
76 checks, every flow, deployer left with 0.00169 of 0.0215 ETH), services 19 of 19 with the slow, rate-limited RPC
(`~/.giftavo/evidence/local-20261219-ef5c74f-services/`).

Scores after this round: Security stays **9.4 / 10** (no open finding above Info; same rubric lines as below).
Legitimacy stays **88 / 100** (the change matches the owner's written decision and is tested; the live run of
deployment 3 is still to come).

## E1 again on v0.1.0-testnet, 2026-12-18

Mainnet-fork rehearsal (`bash scripts/rehearsal/run.sh`, now on 127.0.0.1:9794, read only): a local fork of 4663 at
block 141,446,181, against the real Stock Tokens, USDG, Permit2, Uniswap v3 pools and Chainlink feeds, every delay the
exact spec value (`DeploySettings.mainnet()`, clock jumps, no waiting; the first configuration waits the full 48 h
timelock): **13 of 13 pass**, F1 to F12 plus three new checks on real mainnet state:
`test_rehearsal_S035_guardAboveTheLine` (real NVDA worth over $250: the sender's own key and a stranger refused as guard,
the guard signer taken, the claim needs the guard's approval) and `test_rehearsal_S034_usdgQueued` (real USDG above the
$250 cap waits exactly 24 h, refused one second early, executed with a fresh OrderPermit; a second one cancelled while
paused gives every USDG back) and `test_rehearsal_pendingBuy_acrossTheClose` (a buy-at-open gift made while the
calendar is closed waits as PENDING_BUY, is refused until LIVE, is bought at the open on the real pool with the spread
taken then, and a second one is refused after the spec's 5 days and cancelled back to its sender). S-027 is off-chain (sponsor policy): unit tests and the fork services test, unchanged.
Log: `~/.giftavo/evidence/e1-4663-20261218-v0.1.0-testnet/`.

Invariants, `FOUNDRY_INVARIANT_RUNS=10000 FOUNDRY_INVARIANT_DEPTH=100` on the same code: InvariantsTest 10 invariants,
10,000 runs, 1,000,000 calls, pass (2,289 s); InvariantsBrokenTest 2 invariants, 1,000,000 calls, pass (252 s);
TokenInvariantsTest 4 invariants, 1,000,000 calls, pass (413 s). Log:
`~/.giftavo/evidence/invariants-20261218-v0.1.0-testnet/`.

New in this round:

| Id | Severity | Where | Finding | Status |
|---|---|---|---|---|
| R-I3 | Info | `GiftEscrow.createGiftWithUsdg` with buyAtOpen | The pool of a pending buy is checked when the buy runs, not when the gift is made (the pool list can change in between, so it must be checked then anyway). A gift naming a pool that is not allowed stays PENDING_BUY; the sender's cancel and the expiry refund give the USDG back. Found by the new pending-buy rehearsal (the flow script had sent pool 0). | Noted; flow script fixed. Not a rule change: the spec's checks are at the buy. |

Scores unchanged: Security **9.4 / 10**, Legitimacy **88 / 100** (no finding above Info; the evidence lines are
refreshed, the rubric lines are the same).

## Internal re-audit of the changed parts, 2026-12-18 (S-034, S-035, S-027, N-014)

Scope: only what changed since the audit below, read line by line against the spec and the owner's decisions:
`CanonicalStockRegistry.guardSigner` and the seven-argument `setSettings`; the guard check in `GiftEscrow`, `GroupGift`
and `RecurringGift`; the USDG queue in `CardRedeemer` (`redeemFromAccount`, `execute`, `cancelQueued`, `_queueUsdg`,
`queuedUsdgTotal`); the deploy and check scripts (`DeployCore`, `CheckDeploy`); `sponsor-svc` (the approve kind);
`gift.prepare`, `pot.create`, `plan.create` (the guard address); the per-deployment database schema and Redis prefix;
the flow runner. Internal review; no outside human yet.

| Area | Result |
|---|---|
| S-035 guard | A guard-required gift must name `registry.guardSigner` exactly; with none set no guarded gift can be made (fails closed). The relayer already refused to co-sign for any other guard, so a gift with a sender's own key above the line can no longer be created at all. Below the line the guard stays optional (any key or none), as before. Setter is `onlyTimelock` (the existing `setSettings`); `CheckDeploy` checks it is set and equals the guard-signer. Tests: unit and fuzz in all three contracts (a sender's own key and any random key refused), invariant handler `h_guardedWithOtherKey` (no such gift ever created). `gift.prepare` now refuses a wrong guard before anything is signed and names the guard to use (fork test "S-035"). |
| S-034 USDG queue | Above `instantCapUsdg` (same test as the stock path, card amount after fee) the USDG is held, not ordered. `cancelQueued` gives back exactly `usdgHeld` at any time, paused or not, no permit (an exit, Backend 0); `execute` after `releaseAt` needs a fresh permit bound to `executeOrderHash(queueId)`, as for stock. State moves before any transfer (checks-effects-interactions) and every entry is `nonReentrant`. `queuedUsdgTotal` is in invariant 7 (balance covers PENDING plus QUEUED USDG; total equals the sum of held amounts) and the broken-world suite cancels a USDG queue with every pause set, feeds broken and the router bricked (10,000 runs x 100 calls). |
| S-027 sponsor approve | Only `approve` on USDG or a registry token, only with Permit2 or the CardRedeemer as spender, only as the account's own call; any other spender, `transferFrom`, an unlisted token or ETH value is refused. An approval cannot be misused by a third party: Permit2 moves tokens only with the owner's signature, and the CardRedeemer pulls only from `msg.sender` (the holder's own `redeemFromAccount`, or the escrow). It counts toward the 10 a day and the daily budget, and cannot use the exit reserve (not an exit). Tests: unit (300 random spenders refused) and fork. |
| N-014 namespace | A redeploy numbers gifts and orders from 1 again; the testnet and mainnet database schema and Redis prefix now carry the registry's tag, so the services never act on a retired deployment's rows or keys; `--only-failed` counts only evidence from the same registry. |

New findings in this round:

| Id | Severity | Where | Finding | Status |
|---|---|---|---|---|
| R-L1 | Low | services on a redeploy | Before N-014 the schema and Redis prefix were per chain: a redeploy would have mixed new gift ids with the retired deployment's rows (wrong state shown, keeper jobs skipped as "done"). Found while planning the redeploy, before it happened. | **Fixed** (per-deployment tag; test `deployment-tag.test.ts`). |
| R-I1 | Info | `CardRedeemer` USDG queue | The card fee of a queued USDG conversion is fixed when it is queued (it is already paid in); a fee change during the wait does not apply to it. The stock path still prices at execute. | Accepted: the holder sees the fee before queueing; fee ceilings hold either way (invariant 12). |
| R-I2 | Info | `CardRedeemer` "spend all" | A queued "spend all" conversion records card amount `SPEND_ALL` in `Queue`, as the stock path always has; the real amount is known when the order is made at execute. | Noted (unchanged behaviour). |

Run counts on the changed code (2026-12-18, logs in `~/.giftavo/evidence/audit-20261218/`):
`FOUNDRY_INVARIANT_RUNS=10000 FOUNDRY_INVARIANT_DEPTH=100`: InvariantsTest 10 invariants, 1,000,000 calls, pass (2,552
s; now with the USDG-queue and other-guard handlers); InvariantsBrokenTest 2 invariants, 1,000,000 calls, pass (299 s; now
with a queued USDG conversion cancelled in the broken world); TokenInvariantsTest 4 invariants, 1,000,000 calls, pass.
`FOUNDRY_FUZZ_RUNS=10000` on every `testFuzz_` test: 13 of 13 pass. `forge test`: all pass (counts in PROGRESS.md).
Coverage of `contracts/src` (table below, refreshed): lines 98.5% (1145 / 1162), branches 91.9% (293 / 319; 92.2%, 294 / 319, on 2026-12-21); the
coverage build needed `DeployMainnet.run` split into helpers (stack depth only, values unchanged; it had stopped
compiling under `--ir-minimum` before this round). Fork tests on the local chain: 32 pass. Services rehearsal with the
manual preset on a fork of the live testnet, slow and rate-limited RPC: 19 of 19.

Scores after this round: Security stays **9.4 / 10** (no open finding above Info; R-L1 fixed; same rubric lines as
below, coverage still at or above 95%; S-038 monitoring still not built by decision). Legitimacy **88 / 100** (was 84:
the open spec questions are decided by the owner, +1; every flow is proven on the live testnet, deployment 1, and the
redeploy is rehearsed, +3; the live run of deployment 2 is still to come).

## Internal audit, 2026-12-13 (before any mainnet talk)

Scope: every contract in `contracts/src` (GiftEscrow, CardRedeemer, SwapRouter, CanonicalStockRegistry, FeeSchedule,
FeeSplitter, GroupGift, RecurringGift, Governed, SpecConstants, EntryPermits, GFTV, PerksLock, Burner), every service in
`src/` (claim-relayer with the guard, sponsor-svc, keepers, card-order-svc, policy-svc, link-svc and the vault, indexer,
price-svc, notifier, the API server and router, log redaction, keys) and the scripts that hold keys, read against
docs/spec/Giftavo_Backend.md and Giftavo_Overview.md. Reviewed from commit 9cba428 plus the fixes below, which are in
the commit that adds this section. This is an internal review: no human outside the project has reviewed the code yet,
and one is still planned before real money. An independent second reviewer was not used for this pass.

Focus areas asked for, and what was checked:

| Area | Result |
|---|---|
| Access control | Every setter is `onlyTimelock`; guardians can only tighten (pause, BUY_PAUSED). No role reaches gift money. Registry settings now refuse malformed values (fixed, A-L3). |
| Reentrancy | Every state-changing entry is `nonReentrant` (transient lock); the router has its own lock; Slither triage S-03, S-04. |
| Signature replay | Vouchers: EIP-712 with chain id and contract, one claim per gift, tests for replay across gifts, chains and contracts. EntryPermits: nonce used once per contract, sender and legs hash bound. OrderPermits: order hash used once; now also bound to the signed order (fixed, A-M1). Guard: co-signs the exact Claim digest, so an approval cannot move to another recipient or gift. |
| Permit2 witness | The claim key is in the witness of `createGiftWithUsdg`; test `test_permit2Witness_bindsClaimKey`. |
| Rounding | Fee and split maths fuzzed (invariant 8 to the unit, invariant 12 ceilings); what comes back to a pot is paid pro-rata with the last puller taking the dust (invariant 10). |
| Fee ceilings | Hard-coded in SpecConstants and enforced in `_setFees`; invariant 12. |
| Invariant 5 exits | Claim as stock, cancel, refund, withdrawContribution, cancelQueued and order refund work with every pause set, feeds reverting and the router bricked (InvariantsBroken, 10,000 runs). |
| Keeper and relayer abuse | Keepers only call permissionless functions; fresh permits come from the internal API (127.0.0.1, token compared in constant time). The relayer simulates first, so a failing claim costs it no gas, and it cannot claim without the link. |
| Paymaster draining | Policy decodes every call; only accounts that received a gift; 10 per day; global budget now counts real cost (fixed, B-M2); exit floor kept for transfers out. |
| Secrets in logs | `redact()` strips 32-byte hex, URL fragments and emails, and hides secret-named fields; keys only from keystores at hidden prompts; vault is AES-256-GCM per value with the row bound as associated data. |

### Findings

| Id | Severity | Where | Finding | Status |
|---|---|---|---|---|
| A-M1 | Medium | `GiftEscrow._cardLeg`, `CardRedeemer.execute` | The link signature covers `orderHash` (Backend 3.2), but `claim` did not check that the OrderPermit carried that hash, and `execute` on a queued conversion took any valid permit for the same recipient and amount. Someone holding the voucher and a permit for another order of the same recipient could route the card to that order's email. | **Fixed.** `claim` reverts with `OrderHashMismatch`; `execute` requires `executeOrderHash(queueId)`, derived from the order that queued it. Tests: `test_claim_orderPermitForAnotherOrderRefused`, `test_queued_executeAfterRelease_withFreshPermit` (other order refused), rehearsal F12. SPEC_NOTES S-037. |
| B-M1 | Medium | `card-order-svc.order` | A card order whose permit expired unused stayed `CREATED` for ever and blocked that account from every later card order ("one open order per account"). | **Fixed.** A `CREATED` order older than its 30-minute permit no longer counts. Test: fork `cards.test.ts` "audit: an order whose permit expired unused…". |
| B-M2 | Medium | `sponsor-svc.sign` | The daily budget counted each signed operation at its worst case, with gas limits and fee the requester chooses, and never corrected it: one request with inflated limits could hold the whole day's budget for every user. | **Fixed.** The ledger is settled to the EntryPoint's `actualGasCost` when the operation lands, and to zero once its signature has expired unused. Test: fork `services.test.ts` B3. |
| B-L1 | Low | `card-order-svc.order` | The one-open-order and velocity checks ran before the insert without a lock: two requests at once could both pass. | **Fixed.** Check and insert in one transaction under advisory locks per account and subject. Test: two orders at once, exactly one made. |
| B-L2 | Low | `claim-relayer.guardStart` | 5 codes per hour with 5 tries each let a link thief make 25 guesses an hour at a 6-digit code: about 5% over a 90-day gift. | **Fixed.** 5 codes per gift per 24 hours: under 0.25% over 90 days. SPEC_NOTES S-036. |
| A-L3 | Low | `CanonicalStockRegistry.setSettings` | Band and gift-range values were not checked (a band of 100% or more, or min above max). Timelock only. | **Fixed.** `BadSettings`; test in `Registry.t.sol`. |
| A-L1 | Low | `GroupGift.finalize`, `GiftEscrow.executeBuy` | These buys pass no caller minimum; the price protection is the registry's LIVE band against the feed, as the spec designs it. A sandwich can take at most the band. | Accepted (below). |
| B-L3 | Low | `sponsor-svc` | An unused sponsorship still holds its worst-case cost for up to its 10-minute validity. | Accepted (below). |
| I-1 | Info | EntryPermit | The permit binds "guard required" but not which guard; a sender can name their own guard key. Only weakens the sender's own gift. | **Fixed** 2026-12-18 (owner decision S-035; re-audit below). |
| I-2 | Info | `redeemFromAccount` with USDG | Card orders from USDG are not queued above $250 (the spec says "with no sale"). | **Fixed** 2026-12-18 (owner decision S-034; re-audit below). |
| I-3 | Info | monitoring | No alert on timelock schedules or role changes (not in the spec). | Suggestion S-038. |
| I-4 | Info | claim-relayer | The guard's approval for a plan bind lives in memory: after a restart the recipient asks for a new code. | Noted. |
| I-5 | Info | CI | Slither is installed by exact version but not hash-locked. A secret scanner was missing; now gitleaks runs in CI (`.github/workflows/security.yml` since 2026-12-21, with Slither and `bun audit`; action pinned to a commit, gitleaks 8.30.1, full history on the weekly and manual runs; `.gitleaks.toml` keeps every default rule and allows only public 0x addresses of exactly 40 hex characters, the three hits of the first full scan, all contract addresses in `chain-facts.json` and `packages/config/chains.ts`). The CI token is read-only and holds no secret. | Secret scanner: fixed. Slither hash lock: later. |

### Scores

**Security: 9.4 / 10** (rubric v2 below; the bar is 9; was 9.1 before coverage and the secret scanner; unchanged by the 2026-12-18 and 2026-12-19 re-audits). **Legitimacy: 88 / 100** (the bar is 80; 84 before the 2026-12-18 re-audit).

Security, by category (each out of 10; arithmetic in full):

| Category | Weight | Score | Why |
|---|---|---|---|
| A Contracts | 35% | 9.9 | 10 − 0.1 (A-L1 accepted). Fixed findings deduct nothing. |
| B Off-chain | 15% | 9.9 | 10 − 0.1 (B-L3 accepted). Fixed findings deduct nothing. |
| C Testing | 15% | 8.5 | build and all tests pass 1.5; line coverage of `contracts/src` 98.6% (≥95%) 1.5 (table below); negative tests 1.0; fuzz 1.0; stateful invariants on every money module, 10,000 runs × depth 100 = 1,000,000 calls per suite, 2.0; mutation never measured 0; fork tests against the real 4663 tokens, feeds and pools 1.0; no formal checks 0; CI 0.5 |
| D Privileged ops | 10% | 9.0 | roles listed 1.5; 48-hour timelock behind a 2-of-3 multisig 1.5; nothing upgradeable 1.5; pause tested with exits open 1.0; setters bounded 1.0; deploy scripts 1.0; `CheckDeploy.s.sol` 1.5; monitoring 0 (no alert on role changes, S-038) |
| E Dependencies | 5% | 10.0 | frozen lockfile in CI 2.0; exact pins 1.5; `bun audit` 0 advisories (65 packages) 2.5; install scripts off and 3-day release age 1.5; no forks 1.0; submodules pinned 0.5; Bun 1.4.4 not on an advisory list 1.0 |
| F Repo and CI | 10% | 9.0 | no secrets 3.0; .env ignored 0.5; CI 1.5; static analysis for every stack 0 (Slither, but nothing for TypeScript); Actions hardened 1.5 (every action pinned to a commit, read-only permissions, no untrusted triggers, gitleaks in CI); LICENSE and this file 1.0; fixed pragma `0.8.28` and pinned solc, optimizer, EVM version, bytecode hash, `packageManager` 1.0; dev environment 0.5 |
| G Docs | 10% | 9.5 | README with build, test, deploy 1.5; roles and trust 1.5; invariants linked to tests 2.0 (table below); threat model 1.5; NatSpec 1.0; pre-launch addresses 1.0; this audit 1.0; no tag on the reviewed commit 0 |

Weighted: 0.35 × 9.9 + 0.15 × 9.9 + 0.15 × 8.5 + 0.10 × 9.0 + 0.05 × 10.0 + 0.10 × 9.0 + 0.10 × 9.5 = 3.465 + 1.485 + 1.275 + 0.9 + 0.5 + 0.9 + 0.95 = **9.475**, rounded down to **9.4**.

### Coverage (`forge coverage --ir-minimum`, 2026-12-13; table refreshed 2026-12-21)

**2026-12-21 refresh:** `cd contracts && FOUNDRY_PROFILE=coverage forge coverage --ir-minimum --report summary`.
Since N-031 (the calendar in the first configuration batch) one deploy-script function no longer fits the stack in
the minimal-optimizer coverage build, so the coverage-only profile in `contracts/foundry.toml` leaves the deploy
scripts and the two test files that test them (`DeployScripts.t.sol`, `fork/Rehearsal4663.t.sol`) out of the coverage
build; they still run in every `forge test`. No contract or script changed. Result on `contracts/src`: **lines 98.54%
(1145 / 1162), statements 98.10% (1604 / 1635), branches 92.16% (294 / 319), functions 97.97% (145 / 148)**; 232
tests in the coverage run, 0 failed. The table below is this run (CardRedeemer statements 98.78%, branches 93.48%
(43 / 46); every other contract as before).

Earlier runs (2026-12-13 and 2026-12-18):

`cd contracts && forge coverage --ir-minimum --report summary --no-match-path 'test/{fork,invariant}/*'`. To make it
compile, `CardRedeemer._redeemStock` was split into `_pullLegs` and `_queue` with no change in behaviour (all tests
unchanged and passing). In-scope code is `contracts/src` only (no tests, mocks or scripts): **lines 98.6% (1119 / 1135),
branches 91.4% (285 / 312)**. New tests in this round cover the refusal paths that were missing (pots, plans, fee tiers,
registry, router, CardRedeemer permits and legs, escrow sell order, constructors).

| Contract | Lines | Statements | Branches | Functions |
|---|---|---|---|---|
| CanonicalStockRegistry | 96.26% (103/107) | 98.06% | 88.57% (31/35) | 95.00% |
| CardRedeemer | 100.00% (194/194) | 98.78% | 93.48% (43/46) | 100% |
| FeeSchedule | 100.00% (51/51) | 100% | 100.00% (14/14) | 100% |
| FeeSplitter | 100.00% (24/24) | 100% | 100.00% (2/2) | 100% |
| GiftEscrow | 97.74% (259/265) | 97.72% | 90.32% (56/62) | 92.59% |
| Governed | 100.00% (15/15) | 92.31% | 75.00% (3/4) | 100% |
| GroupGift | 100.00% (133/133) | 100% | 100.00% (34/34) | 100% |
| RecurringGift | 99.33% (148/149) | 99.04% | 97.50% (39/40) | 100% |
| SwapRouter | 96.08% (147/153) | 95.95% | 91.23% (52/57) | 100% |
| EntryPermits | 100.00% (4/4) | 100% | n/a | 100% |
| Burner | 100.00% (50/50) | 94.67% | 78.26% (18/23) | 100% |
| GFTV | 100.00% (2/2) | 100% | n/a | 100% |
| PerksLock | 100.00% (15/15) | 100% | 100.00% (2/2) | 100% |

Every contract is at or above 96% of lines. The branches still not taken are defensive checks that a correct token or
pool cannot reach (a pool paying less than asked, `rawIn > maxRawIn` after a pool that can only take what it was given,
the router's reentrancy lock, a balance change that differs from the transfer, a gift expiry inside the 5-day buy window
while the minimum expiry is 7 days), Burner's TWAP sign and token-order branches (they depend on which address sorts
first), and coverage-tool counting of `else if` chains in `addPool`.

Caps: none applies (no open Critical, High or Medium; tests pass; nothing live).

Legitimacy, out of 100: is it real, working, honest tech that matches the spec and its public claims.

| Part | Points | Score | Why |
|---|---|---|---|
| Matches the spec | 25 | 25 | Built to Backend and Overview; every deviation or open question is a numbered note (S-001 to S-038, N-001 to N-015); the owner decided the open questions on 2026-12-18 (S-027, S-034, S-035 built; S-038 stays a suggestion). |
| It works | 25 | 23 | F1 to F12 pass on a local fork of mainnet 4663 with the exact spec delays; on the live testnet 46630 every flow passed through the running services (deployment 1); the redeploy with the changed contracts is rehearsed on a fork of the live testnet (19 of 19). Its live run is still to come: −2. |
| Honest claims | 20 | 19 | README says "in development, nothing is live"; the copy linter enforces the Overview's wording; this file names the issuer's single-key powers over the tokens. One point held back until the public site copy exists to check. |
| Real dependencies | 15 | 11 | Real chain, tokens, feeds, pools and account stack. The card supplier is still a simulated adapter (D2, live sandbox, is not done): −4. |
| Review and evidence | 15 | 10 | Tests, invariants, rehearsal logs and this internal audit are in the repo. No outside human audit yet: −5. |
| **Total** | 100 | **88** | |

### Invariants and the tests that check them (Backend 11)

| # | Invariant | Test |
|---|---|---|
| 1 | Escrow holds at least every OPEN gift and every PENDING_BUY USDG | `invariant_01_escrowSolvent` |
| 2 | A gift leaves OPEN exactly once | `invariant_02_leavesOpenOnce` |
| 3, 6 | Gift legs reach only the recipient, the CardRedeemer, the sender or the source; no role moves them elsewhere | `invariant_03_06_onlyAllowedReceivers` |
| 4 | The multiplier never changes stored raw amounts or blocks an exit | `invariant_04_rawNeverChanges` |
| 5 | Exits work with every pause set, feeds reverting and the router bricked | `invariant_05_exitsAlwaysWork`, `invariant_05_stillBroken` (InvariantsBroken.t.sol) |
| 7 | CardRedeemer holds at least PENDING USDG and QUEUED stock; orders end once; fulfilled 24-hour volume within the cap | `invariant_07_redeemer` |
| 8 | FeeSplitter outputs sum to the input, 8000 / 1000 / 500 / 500 to the unit | `h_distribute` checks in `invariant_00_noFailures`, `testFuzz_splitter_exactToTheUnit` |
| 9 | SwapRouter holds nothing and no allowance after every call | `invariant_09_routerEmpty` |
| 10 | Pot: contributors get their pro-rata part plus under one raw unit of dust | `invariant_10_potShares` |
| 11 | Plans: one success per period, never above the limit, a failing run cannot end a plan within a period | `invariant_11_plans` |
| 12 | Fees never above the hard-coded ceilings | `invariant_12_feeCeilings` |
| — | PerksLock holds exactly the locks; Burner spends USDG only in its swaps, keeps no GFTV, supply falls only by burns | `TokenInvariants.t.sol` (added in this audit) |

Run counts on the reviewed code (2026-12-13, logs in `~/.giftavo/rehearsal/`): `FOUNDRY_INVARIANT_RUNS=10000 FOUNDRY_INVARIANT_DEPTH=100`: InvariantsTest 10 invariants, 1,000,000 calls, pass (2,152 s); InvariantsBrokenTest 2 invariants, 1,000,000 calls, pass (231 s); TokenInvariantsTest 4 invariants, 1,000,000 calls, pass (388 s). `FOUNDRY_FUZZ_RUNS=10000` on every `testFuzz_` test: 7 of 7 pass. Mainnet-fork rehearsal F1 to F12 on 4663 at block 137202049: 10 of 10 pass.

### Path to a higher score

| Item | Points | Effort |
|---|---|---|
| Add a TypeScript static check in CI (Semgrep rules pinned in the repo) | +0.1 | M |
| Alert on timelock and role events, if the boss agrees (S-038) | +0.1 | S |
| Measure mutation score on `contracts/src` | +0.1 to +0.15 | M |
| Tag the reviewed commit | +0.05 | S |
| Outside human audit before real money | (not in the formula; the bar for mainnet) | XL |

This internal grade is a strong pre-audit signal, not a substitute for a human audit before real money.
