// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {DeploySettings} from "./DeploySettings.sol";
import {DeployCore} from "./DeployCore.sol";

/// @notice Mainnet 4663. NOT RUN until the boss and the owner say yes for this exact step (project rule 3).
///         Refuses any chain but 4663, refuses without CONFIRM_MAINNET=4663, and refuses any delay but the spec's
///         (DeploySettings.check). Everything the spec leaves to the boss has no default here and must be given:
///         the card fee tiers (S-001), the per-token caps, liveMaxAge and calendar (S-008), the phase cap, the fulfil
///         cap, and every role address. Uses the real USDG, Permit2, Uniswap and feeds. SEQUENCER_FEED is optional
///         (N-018): left unset while Chainlink publishes none, so router guard 2 is skipped; set later by the timelock.
contract DeployMainnet is DeployCore {
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant V3_FACTORY = 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA;
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;

    function run() external {
        require(block.chainid == DeploySettings.MAINNET, "mainnet script: chain 4663 only");
        DeploySettings.Delays memory d = DeploySettings.mainnet();
        DeploySettings.check(block.chainid, d, vm.envOr("CONFIRM_MAINNET", uint256(0)));

        Roles memory roles = _roles();
        External memory ext = External({
            usdg: USDG,
            permit2: PERMIT2,
            v3Factory: V3_FACTORY,
            poolManager: POOL_MANAGER,
            // N-018: no sequencer uptime feed exists on Robinhood Chain; leave SEQUENCER_FEED unset (address zero) and
            // guard 2 is skipped; a set one must have code. Later, the admin multisig sets one through the timelock.
            sequencerFeed: _optionalContract("SEQUENCER_FEED")
        });

        Numbers memory n = _mainnetNumbers();

        string[6] memory tickers = ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"];
        (uint256 sessionHours,) = _calendar();
        Listing[] memory l = new Listing[](6);
        for (uint256 i; i < 6; ++i) {
            string memory t = tickers[i];
            l[i].ticker = t;
            l[i].token = _contract(string.concat("TOKEN_", t));
            l[i].cfg = R.TokenConfig({
                feed: _contract(string.concat("FEED_", t)),
                feedDecimals: 8, // chain-facts T2
                multiplierEmbedded: true, // S-009
                heartbeat: 86_400, // chain-facts T2
                liveMaxAge: uint32(vm.envUint(string.concat("LIVE_MAX_AGE_", t))),
                pauseFlagSource: l[i].token, // the token's own oraclePaused() (T2)
                maxRawPerGift: vm.envUint(string.concat("MAX_RAW_PER_GIFT_", t)),
                maxRawOpenTotal: vm.envUint(string.concat("MAX_RAW_OPEN_TOTAL_", t)),
                maxUsdgPerSwap: vm.envUint(string.concat("MAX_USDG_PER_SWAP_", t)),
                evidenceHash: vm.envBytes32(string.concat("EVIDENCE_HASH_", t)),
                openHours: sessionHours // the exchange calendar (S-008, S-012, N-010)
            });
            l[i].pools = new R.Pool[](1);
            l[i].pools[0].venue = R.Venue.V3;
            l[i].pools[0].v3Pool = _contract(string.concat("POOL_", t));
        }

        vm.startBroadcast();
        Core memory c = _deployCore(msg.sender, d, roles, ext, n);
        (, R.Closure[] memory holidays) = _calendar();
        DeploySettings.checkCalendar(block.chainid, sessionHours, holidays.length); // the spec calendar only (N-031)
        Batch memory b = _configBatch(c, roles, ext, n, l, holidays);
        _schedule(c, b, d.timelock);
        vm.stopBroadcast();
        _writeRecord(c, roles, ext, l, b);
    }

    /// @dev Split out of run() to keep its stack shallow (coverage build); values unchanged.
    function _roles() internal view returns (Roles memory roles) {
        roles = Roles({
            adminSafe: _contract("ADMIN_SAFE"),
            treasury: _contract("TREASURY_SAFE"),
            operations: vm.envAddress("OPERATIONS"),
            perksPool: vm.envAddress("PERKS_POOL"),
            settlement: vm.envAddress("SETTLEMENT"),
            guardian1: vm.envAddress("GUARDIAN_1"),
            guardian2: vm.envAddress("GUARDIAN_2"),
            policySigner: vm.envAddress("POLICY_SIGNER"),
            guardSigner: vm.envAddress("GUARD_SIGNER"),
            orderSigner: vm.envAddress("ORDER_SIGNER"),
            fulfilmentOperator: vm.envAddress("FULFILMENT_OPERATOR"),
            perksLock: vm.envOr("PERKS_LOCK", address(0))
        });
    }

    /// @dev Split out of run() to keep its stack shallow (coverage build); values unchanged.
    function _mainnetNumbers() internal view returns (Numbers memory n) {
        n.liveBandBps = 100; // Backend 3.3 guard 7 working numbers
        n.heldBandBps = 300;
        n.giftUsdgMin = 10e6; // Overview 6.1
        n.giftUsdgMax = vm.envUint("GIFT_USDG_MAX"); // the rollout phase cap (Overview 15)
        n.instantCapUsdg = 250e6; // Backend 3.4 working number
        n.fulfilCap24h = vm.envUint("FULFIL_CAP_24H");
        n.minContribution = 5e6;
        n.spreadBps = 50; // Overview 8
        n.flat = new FeeSchedule.FlatTier[](2);
        n.flat[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        n.flat[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        uint256[] memory upTo = vm.envUint("CARD_TIER_UP_TO", ",");
        uint256[] memory bps = vm.envUint("CARD_TIER_BPS", ",");
        require(upTo.length == bps.length && upTo.length > 0, "card tiers");
        n.card = new FeeSchedule.CardTier[](upTo.length);
        for (uint256 i; i < upTo.length; ++i) {
            require(bps[i] >= 400 && bps[i] <= 700, "card tier outside the spec's 4% to 7%");
            n.card[i] = FeeSchedule.CardTier({upToUsdg: upTo[i], bps: bps[i]});
        }
    }

    function _optionalContract(string memory name) internal view returns (address a) {
        a = vm.envOr(name, address(0));
        require(a == address(0) || a.code.length > 0, string.concat(name, " has no code"));
    }

    function _contract(string memory name) internal view returns (address a) {
        a = vm.envAddress(name);
        require(a.code.length > 0, string.concat(name, " has no code"));
    }
}
