<div align="center">

# Giftavo

**Send a stock token. They keep it or spend it.**

[![CI](https://github.com/Giftavodev/Giftavodev/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Giftavodev/Giftavodev/actions/workflows/ci.yml)
[![Security](https://github.com/Giftavodev/Giftavodev/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/Giftavodev/Giftavodev/actions/workflows/security.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Network: testnet](https://img.shields.io/badge/network-testnet-6f42c1.svg)](#roadmap)
[![Status: pre-launch](https://img.shields.io/badge/status-pre--launch-orange.svg)](#roadmap)

[Site](https://giftavo.org) · [Security](docs/SECURITY.md) · [Token](docs/TOKEN.md) · [Changelog](CHANGELOG.md)

</div>

---

## Contents

- [Overview](#overview)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Contracts](#contracts)
- [The gift](#the-gift)
- [Security](#security)
- [Roadmap](#roadmap)
- [Repository layout](#repository-layout)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Links](#links)

## Overview

Giftavo turns a **Stock Token** on Robinhood Chain into a gift link. The sender locks the token in an escrow
contract and gets a link. Whoever opens the link sees the stock and what it is worth right now, then keeps it in an
account of their own or, in a later phase, turns it into a prepaid card. If nobody claims it, it goes back to the
sender.

A Stock Token is a debt security that tracks the stock's price. It is not a share and carries no shareholder rights.

- **The link is the gift.** The claim secret sits after the `#` in the link, which browsers never send to a server.
  Only a signature made with that secret can claim.
- **No wallet needed to receive.** A recipient without a wallet gets a smart account whose key is a passkey (Face
  ID or a fingerprint), and the paymaster pays the gas.
- **Exits never depend on Giftavo.** Claiming as stock, cancelling and the expiry refund read no price feed, call no
  pool and need no Giftavo service.

| What you do | What happens |
| --- | --- |
| Send | A Stock Token (or USDG that buys one) is locked in `GiftEscrow`; you get a link and a QR code |
| Open | The page shows the stock, its value now and the note, decrypted in the browser |
| Claim | Keep moves the token to the recipient's own account; Spend and Split open in a later phase |
| Wait | Unclaimed gifts go back to the sender after the expiry the sender chose (7 to 90 days) |

Where it runs today: Robinhood Chain **testnet 46630**, with the site at [giftavo.org](https://giftavo.org) in test
mode. Nothing is deployed on mainnet 4663.

## How it works

### 1. Sending

The sender picks a Stock Token and an amount. The escrow records how much actually arrived, measured as the change
in its own balance, never the amount it was told. Paying in USDG buys the stock through `SwapRouter` before it is held, with
the price guards below. Code: [`contracts/src/GiftEscrow.sol`](contracts/src/GiftEscrow.sol).

### 2. Entry checks

Before a gift exists, `policy-svc` checks region, sanctions lists and velocity, then signs an **EntryPermit** the
contract verifies. Unknown countries are refused. No exit ever needs a permit. Code:
[`src/services/policy-svc.ts`](src/services/policy-svc.ts), [`contracts/src/libraries/EntryPermits.sol`](contracts/src/libraries/EntryPermits.sol).

### 3. The link and the note

`link-svc` builds the link; the note is encrypted with AES-256-GCM under a key derived from the link's secret, so
the service stores ciphertext only. Code: [`src/services/link-svc.ts`](src/services/link-svc.ts).

### 4. Claiming

The recipient signs the claim with the link's key. `claim-relayer` submits it, or anyone else can: the recipient's
choices, including the card's sell limit, sit inside the signature. A passkey account is computed before it exists,
so the stock can land there ahead of it. Code: [`src/services/claim-relayer.ts`](src/services/claim-relayer.ts),
[`src/services/sponsor-svc.ts`](src/services/sponsor-svc.ts).

### 5. Keepers

Two keeper processes with separate keys run expiry refunds, pending buys, pot closes, monthly runs, fee splits and
burns. Every keeper call is open to anyone, so no keeper is ever required. Code:
[`src/services/keepers.ts`](src/services/keepers.ts).

## Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser"]
        W[Site: send, open, claim]
        P[Passkey account]
    end
    subgraph Services["Giftavo services"]
        API[API: tRPC on Hono]
        POL[policy-svc]
        REL[claim-relayer]
        SPO[sponsor-svc and bundler]
        IDX[indexer and price-svc]
        KEEP[keeper A and keeper B]
        DB[(Postgres and Redis)]
    end
    subgraph Chain["Robinhood Chain"]
        ESC[GiftEscrow]
        SWAP[SwapRouter]
        REG[CanonicalStockRegistry]
        CARD[CardRedeemer]
    end
    W --> API
    API --> POL
    API --> REL
    P -->|user operation| SPO
    REL --> ESC
    SPO --> ESC
    ESC --> SWAP
    ESC --> REG
    ESC --> CARD
    IDX --> DB
    KEEP -->|open calls| ESC
    IDX -->|reads| ESC
```

**Walkthrough**

1. **Send.** The site asks the API for an EntryPermit, then the sender's wallet calls `GiftEscrow` directly.
2. **Index.** The indexer reads the escrow's events and the price feeds into Postgres for the site and the keepers.
3. **Claim.** The recipient's signature goes to `claim-relayer`, or a passkey account sends a sponsored user
   operation through the self-hosted bundler.
4. **Keep.** Keepers refund expired gifts and run the scheduled jobs; any address may make the same calls.

## Contracts

Solidity 0.8.28 with Foundry, in [`contracts/src/`](contracts/src). Testnet 46630 runs deployment 3, built from the
source at build commit `eeb66b3` (tag `v0.2.0-testnet`, in the private build history); the addresses below
come from its deployment record, [`contracts/deployments/46630-addresses.json`](contracts/deployments/46630-addresses.json). Nothing is upgradeable; every setting change goes through a timelock (48 hours on
mainnet, 0 seconds on testnet so tests never wait).

> **Testnet deployment 3.** Every setting is read back from chain by `check-deploy`, and every contract is
> source-verified on Sourcify against that build commit.
>
> **Testnet deployment 3 predates three contract fixes** from the final review (2026-12-21), now in `contracts/src`:
> the card sale's pools are part of the signed claim, a group pot must reach the $10 gift minimum before it becomes a
> gift, and a monthly plan's amount is checked against the gift range at every run. Testnet stays on deployment 3;
> the mainnet deployment is built from the fixed contracts. The site and services detect which claim format each
> deployment uses.

| Contract | What it does | Testnet 46630 |
| --- | --- | --- |
| `CanonicalStockRegistry` | the only tokens that can be gifted; unknown token means no | `0x887743Be35DcA22273CB2688fC6dFfF93EB992Cb` |
| `GiftEscrow` | create, claim, cancel, refund and extend gifts | `0x0c1F0d71C496a583D05Be89C338De3AE9041f82d` |
| `SwapRouter` | buys and sells through allowlisted pools, behind nine guards | `0xf03A49e065595a9A8cCFA9dfc2c02E958FBC57bb` |
| `CardRedeemer` | card orders, a daily payout cap, refunds in USDG | `0x312638B96514270E2A8417edd74c1D9a4a78dD3C` |
| `GroupGift` | Chip-in pots that never trap money | `0xcEbA2913Efa03c2E8038cb6F768b456e6EE6594e` |
| `RecurringGift` | Monthly Stock, a fresh permit each period | `0x7E0F5F378340DdA298a77D2ebc1abccF4efDD959` |
| `FeeSchedule` | fees under hard-coded ceilings | `0xb36F03ce39213A9C7D9eD99cdF3a9C435D8a0a77` |
| `FeeSplitter` | the fixed fee split | `0x63FC2608A19dbbD35Dc3Eb89bDb544d2De6D1e61` |
| `Burner` | buys $GFTV with a price check and burns it | `0x6F0CC3Fc30B56235f425bf2b84436d72ddB8A037` |
| `GFTV` | fixed-supply token, no mint, no tax, no admin | `0x1aE24AD6c41B415a9FFCA898d84FD25f0d768faA` |
| `PerksLock` | lock $GFTV for a perks tier, leave at once | `0xDA93Cd5a2B90c8Ca4ca4E843A0c5B1fd476AF030` |

## The gift

A gift holds raw token units exactly as `balanceOf` reports them. The rollout opens it in phases; exits are never
switched off.

### Formats

| Format | What it is |
| --- | --- |
| Single | one Stock Token, one recipient |
| Bundle | several Stock Tokens in one link |
| Chip-in | friends pay USDG into one pot from $5 each; at close one purchase buys the stock |
| Monthly Stock | a gift every period, each with a fresh permit; a missed period is skipped, never doubled |

### Fees

| Fee | Working value | Hard-coded ceiling |
| --- | --- | --- |
| Flat gift fee | $0.50 under $25, $1.00 from $25 | $2.00 |
| Spread, only when Giftavo buys the stock | 0.50% | 1.00% |
| Card conversion fee | 4% to 7% of the USDG raised, by amount tier | 8.00% |
| Fee split | 80% operations, 10% treasury, 5% perks pool, 5% burn | fixed in code |

### Rollout

| Phase | Opens | Gift limit |
| --- | --- | --- |
| 1 | Single gifts, Keep | $100 |
| 2 | Spend, Split, the email-code guard | $250 |
| 3 | Bundle, Chip-in, Monthly Stock | $1,000 |
| 4 and 5 | $GFTV perks and new channels | $1,000 |

### Timing

| Rule | Value |
| --- | --- |
| Expiry the sender picks | 7 to 90 days, extendable up to 180 days from creation |
| Claims and refunds | claims only before expiry, refunds only after, never both |
| Card refund window | after 2 hours anyone can trigger the refund; no card is issued in the last 30 minutes |
| Timelock on settings | 48 hours on mainnet |

## Security

Security is layered: the contracts hold the money and refuse what the spec forbids; services only sign permits that
the contracts verify. Details: [**SECURITY.md**](docs/SECURITY.md).

- **No admin path to gift money.** No role can move or seize a gift, and no contract is upgradeable.
- **Pause stops entries only.** Two guardian keys can pause new gifts, buys and card orders at once; only the
  timelock lifts it, and claims, cancels, refunds and withdrawals always work.
- **Price guards.** Swaps use allowlisted pools only, a feed and pool comparison, a sequencer guard and the token's
  own pause flag; an unreadable flag counts as up.
- **Paymaster limits.** Sponsorship covers Giftavo calls and one kind of approval, with daily limits and a floor kept
  for moving tokens out.
- **Secrets.** Keys live in keystores opened at hidden prompts; logs strip link secrets, keys and emails; CI scans
  every commit for secrets.
- **External review.** None yet. The internal review and its open items are in [SECURITY.md](docs/SECURITY.md).

| Accepted risk | What limits it |
| --- | --- |
| A stolen fulfilment key marks card orders paid | a rolling 24 hour cap set by the timelock |
| A gift with the email-code guard needs the guard signer to be claimed | without it the gift goes back to the sender by cancel or expiry |
| Keepers stop | every keeper call is open to anyone |

Report a problem privately through GitHub's private vulnerability reporting on this repository, never in a public
issue.

## Roadmap

**Built on testnet**

- Every contract, the services, the passkey claim and the site, with every flow F1 to F12 passing through the live
  services on testnet 46630 (19 of 19 checks).

**Before mainnet**

- The mainnet key ceremony, gas for each role and the owner's go for the deploy, which refuses any delay that is not
  the spec's value.

**Phase 1 on mainnet**

- Single gifts and Keep, up to $100; Spend, Split and the other formats follow in later phases.

## Repository layout

```
.
├── contracts/             Solidity contracts, tests and deploy scripts (Foundry)
│   ├── src/               the contracts
│   ├── test/              unit, fuzz, invariant and fork tests
│   └── script/            deploy, configure and check-deploy scripts
├── src/                   the services (Bun, Hono, tRPC)
│   ├── services/          indexer, policy, link, relayer, sponsor, keepers, notifier
│   └── lib/               shared chain, key, log and alert code
├── apps/web/              the site
├── packages/config/       working numbers, phases, chains and the calendar
├── scripts/               local chain, testnet, rehearsal, publish and checks
├── test/                  service and repo tests
├── tools/                 the words check
├── docs/                  security and token notes
│   ├── SECURITY.md        the security policy and the internal review
│   └── TOKEN.md           the $GFTV token
├── CHANGELOG.md
└── LICENSE               MIT
```

## Tech stack

| Area | Tools |
| --- | --- |
| Contracts | Solidity 0.8.28, Foundry 1.8.7, OpenZeppelin, Uniswap v3 and v4, Permit2 |
| Services | Bun 1.4.4, TypeScript, Hono, tRPC, viem, Postgres, Redis with BullMQ |
| Accounts | ERC-4337 v0.6 passkey accounts, a verifying paymaster, a self-hosted bundler |
| Site | Next.js static export |
| CI | GitHub Actions: forge build and test, typecheck, bun test, words and secrets checks, Slither, bun audit, gitleaks |

## Getting started

### Requirements

- Bun 1.4.4
- Foundry 1.8.7
- Postgres and Redis for the services

### Install

```bash
git clone https://github.com/Giftavodev/Giftavodev.git
cd Giftavodev
bun install --frozen-lockfile --ignore-scripts
cp .env.example .env    # fill in your own values; never commit this file
```

### Run the tests

```bash
bunx tsc --noEmit -p tsconfig.json
bun tools/banned-words.ts
bun test
cd contracts && forge test
```

### Run locally

```bash
bash scripts/local/up.sh    # a local chain on 127.0.0.1:9790 with the full deploy
bun src/main.ts api         # the API on its local port
```

### Coverage

```bash
cd contracts && FOUNDRY_PROFILE=coverage forge coverage --ir-minimum --report summary
```

## Links

- Site: [giftavo.org](https://giftavo.org)
- Security policy: [docs/SECURITY.md](docs/SECURITY.md)
- Token: [docs/TOKEN.md](docs/TOKEN.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)

---

<sub>Giftavo is not affiliated with Robinhood, Visa, Mastercard, Chainlink or Uniswap; names are used only to
identify them. Giftavo is open-source software. Stock Tokens are issued by a third party under that
party's terms. A Stock Token tracks a stock's price, can lose value and is not available in the US, UK, Canada,
Switzerland and other restricted places. Released under the [MIT License](LICENSE).</sub>
