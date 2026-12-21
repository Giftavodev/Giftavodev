// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {CanonicalStockRegistry} from "../../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../../src/interfaces/ICanonicalStockRegistry.sol";
import {SwapRouter} from "../../src/SwapRouter.sol";
import {ISwapRouter} from "../../src/interfaces/ISwapRouter.sol";
import {FeeSchedule} from "../../src/FeeSchedule.sol";
import {FeeSplitter} from "../../src/FeeSplitter.sol";
import {GiftEscrow} from "../../src/GiftEscrow.sol";
import {IGiftEscrow} from "../../src/interfaces/IGiftEscrow.sol";
import {ICardRedeemer} from "../../src/interfaces/ICardRedeemer.sol";
import {CardRedeemer} from "../../src/CardRedeemer.sol";
import {EntryPermits} from "../../src/libraries/EntryPermits.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {DeploySettings} from "../../script/DeploySettings.sol";
import {MockFeed} from "../mocks/MockFeed.sol";

interface IV3PoolView {
    function token0() external view returns (address);
    function liquidity() external view returns (uint128);
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint8, bool);
}

interface IV3FactoryView {
    function getPool(address a, address b, uint24 fee) external view returns (address);
}

interface IPermit2Domain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// @notice Fork tests against Robinhood Chain 4663, read-only: a local fork at the latest block (the public RPC keeps
///         no history), nothing is sent to the chain. Real USDG, real Stock Tokens, real Chainlink feeds, the real
///         Uniswap v3 USDG pools and the real Permit2. The sequencer uptime feed is a mock (SPEC_NOTES N-007).
///         Run with FORK_RPC_4663 set (for example the public RPC); without it every test is skipped.
contract Fork4663Test is Test {
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant V3_FACTORY = 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA;
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    /// @dev US equities 24/5 (Chainlink "us_equities_24/5"): Sunday 20:00 to Friday 20:00 New York, in UTC winter
    ///      time Monday 01:00 to Saturday 01:00 (bits 1..120, hour 0 = Monday 00:00 UTC). Timelock-set on mainnet.
    uint256 internal constant US_24_5_WINTER = ((uint256(1) << 121) - 1) ^ 1;

    string[6] internal tickers = ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"];
    address[6] internal tokens = [
        0x117cc2133c37B721F49dE2A7a74833232B3B4C0C,
        0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC,
        0xD5f3879160bc7c32ebb4dC785F8a4F505888de68,
        0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3,
        0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35,
        0x322F0929c4625eD5bAd873c95208D54E1c003b2d
    ];
    address[6] internal feeds = [
        0x319724394D3A0e3669269846abE664Cd621f9f6A,
        0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15,
        0x80901d846d5D7B030F26B480776EE3b29374C2ae,
        0xF6f373a037c30F0e5010d854385cA89185AE638b,
        0x7C38C00C30BEe9378381E7B6135d7283356D71b1,
        0x4A1166a659A55625345e9515b32adECea5547C38
    ];
    address[6] internal pools;
    bytes32[6] internal poolIds;

    // keys from unique labels: short well-known test keys have live accounts on 4663 (0xA11CE's has EIP-7702 code)
    uint256 internal policyPk = uint256(keccak256("giftavo fork policy signer"));
    uint256 internal claimPk = uint256(keccak256("giftavo fork link key"));
    uint256 internal senderPk = uint256(keccak256("giftavo fork sender"));
    uint256 internal orderPk = uint256(keccak256("giftavo fork order signer"));
    address internal timelock = makeAddr("timelock");
    address internal recipient = makeAddr("recipient");
    address internal sender;
    uint256 internal nonce;

    CanonicalStockRegistry internal registry;
    SwapRouter internal router;
    FeeSchedule internal fees;
    FeeSplitter internal splitter;
    GiftEscrow internal escrow;
    CardRedeemer internal redeemer;
    MockFeed internal seqFeed;

    function setUp() public {
        string memory rpc = vm.envOr("FORK_RPC_4663", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        require(block.chainid == 4663, "not 4663");
        sender = vm.addr(senderPk);
        DeploySettings.Delays memory d = DeploySettings.mainnet();

        seqFeed = new MockFeed(0, "Sequencer uptime (mock, N-007)");
        seqFeed.set(0, block.timestamp - 2 hours, block.timestamp);
        address[] memory guardians = new address[](1);
        guardians[0] = makeAddr("guardian");
        registry = new CanonicalStockRegistry(timelock, USDG, V3_FACTORY, guardians);
        router = new SwapRouter(registry, IPoolManager(POOL_MANAGER), d.sequencerGrace, d.multiplierWindow, d.maxHeldAge);
        FeeSchedule.FlatTier[] memory flat = new FeeSchedule.FlatTier[](2);
        flat[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        flat[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        FeeSchedule.CardTier[] memory card = new FeeSchedule.CardTier[](1);
        card[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: 500});
        fees = new FeeSchedule(registry, flat, 50, card);
        splitter = new FeeSplitter(IERC20(USDG), makeAddr("ops"), makeAddr("treasury"), makeAddr("perks"), makeAddr("burner"));
        escrow = new GiftEscrow(
            registry, router, fees, IST(PERMIT2), address(splitter), d.giftExpiryMin, d.giftExpiryMax, d.extendLimit, d.executeBuyLimit
        );
        redeemer = new CardRedeemer(registry, router, fees, address(splitter), address(escrow), d.queuedConversion, d.orderRefundTimeout);
        escrow.wire(redeemer, address(0xdead), address(0xbeef));
        address[] memory callers = new address[](3);
        callers[0] = address(escrow);
        callers[1] = address(redeemer);
        callers[2] = address(this); // the test buys and sells directly too
        router.wire(callers);

        vm.startPrank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, vm.addr(policyPk), 10e6, 1000e6, makeAddr("guard-signer"));
        redeemer.setSettings(vm.addr(orderPk), makeAddr("operator"), makeAddr("settlement"), 250e6, 10_000e6);
        for (uint256 i; i < 6; ++i) {
            // activation runs the registry's probes against the real token and feed
            registry.activate(tokens[i], _cfg(tokens[i], feeds[i]));
            pools[i] = _deepestPool(tokens[i]);
            R.Pool memory p;
            p.venue = R.Venue.V3;
            p.v3Pool = pools[i];
            poolIds[i] = registry.addPool(tokens[i], p);
        }
        vm.stopPrank();

        deal(USDG, address(this), 100_000e6);
        deal(USDG, sender, 100_000e6);
        IERC20(USDG).approve(address(router), type(uint256).max);
        vm.prank(sender);
        IERC20(USDG).approve(PERMIT2, type(uint256).max);
    }

    // ================================================================= buy and sell each launch ticker

    /// @notice $10, $100 and $1,000 in and all of it back out, on each ticker's deepest real USDG pool. The feed is
    ///         held at the pool's own price so the swap path itself is what is measured; the real feed's regime and
    ///         distance from the pool are logged (T5 weekend drift).
    function test_fork_buySell_SPY() public {
        _buySell(0);
    }

    function test_fork_buySell_NVDA() public {
        _buySell(1);
    }

    function test_fork_buySell_QQQ() public {
        _buySell(2);
    }

    function test_fork_buySell_GOOGL() public {
        _buySell(3);
    }

    function test_fork_buySell_META() public {
        _buySell(4);
    }

    function test_fork_buySell_TSLA() public {
        _buySell(5);
    }

    function _buySell(uint256 i) internal {
        uint16[3] memory sizes = [10, 100, 1000];
        {
            uint256 spot = _poolUsdX18(pools[i]);
            (, int256 real,, uint256 updatedAt,) = IAggregatorV3(feeds[i]).latestRoundData();
            console2.log(tickers[i], pools[i]);
            console2.log("  pool $ x1e4 / feed $ x1e4", spot / 1e14, uint256(real) / 1e4);
            console2.log("  feed age (s) / regime", block.timestamp - updatedAt, uint8(router.regime(tokens[i])));
            _pinFeed(i, spot);
            IERC20(tokens[i]).approve(address(router), type(uint256).max);
            for (uint256 k; k < 3; ++k) {
                uint256 usdgIn = uint256(sizes[k]) * 1e6;
                uint256 raw = router.buyExactIn(tokens[i], usdgIn, 0, poolIds[i]);
                uint256 expect = usdgIn * 1e30 / spot;
                assertApproxEqRel(raw, expect, 0.05e18, "raw out near the pool price");
                uint256 back = router.sellExactIn(tokens[i], raw, 0, poolIds[i]);
                assertApproxEqRel(back, usdgIn, 0.05e18, "round trip near the input");
                console2.log("  size / raw / back", sizes[k], raw, back);
                _routerEmpty(tokens[i]);
            }
            vm.clearMockedCalls();
        }
    }

    /// @notice Each real feed: guards 5 and 7 with the real answer. A weekend (or a warp to one) is HELD.
    function test_fork_weekendIsHeld() public {
        uint256 t = block.timestamp;
        uint256 dow = ((t / 1 days) + 3) % 7; // 0 = Monday
        if (dow < 5) {
            t = t + (5 - dow) * 1 days; // to Saturday
            t = t - (t % 1 days) + 12 hours;
            vm.warp(t);
            seqFeed.set(0, t - 2 hours, t);
        }
        for (uint256 i; i < 6; ++i) {
            (,,, uint256 updatedAt,) = IAggregatorV3(feeds[i]).latestRoundData();
            ISwapRouter.Regime g = router.regime(tokens[i]);
            if (block.timestamp - updatedAt <= 100 hours) {
                assertEq(uint8(g), uint8(ISwapRouter.Regime.HELD), "weekend: HELD");
            } else {
                assertEq(uint8(g), uint8(ISwapRouter.Regime.STALE), "too old: STALE");
            }
        }
    }

    // ================================================================= Permit2 witness and the escrow

    /// @notice A gift bought with real USDG through the real Permit2 witness transfer, claimed as real stock.
    function test_fork_permit2WitnessUsdgGift_realStockInAndOut() public {
        uint256 i = 1; // NVDA
        _pinFeed(i, _poolUsdX18(pools[i]));
        GiftEscrow.CreateParams memory p = GiftEscrow.CreateParams({
            claimKey: vm.addr(claimPk),
            notBefore: uint64(block.timestamp),
            expiry: uint64(block.timestamp + 30 days),
            guard: address(0)
        });
        GiftEscrow.BuyLeg[] memory legs = new GiftEscrow.BuyLeg[](1);
        legs[0] = GiftEscrow.BuyLeg({token: tokens[i], usdg: 50e6, minRawOut: 0, poolId: poolIds[i]});
        uint256 before = IERC20(USDG).balanceOf(sender);
        uint256 id = _usdgGift(p, legs);
        assertEq(before - IERC20(USDG).balanceOf(sender), 51.25e6);
        uint256 raw = escrow.giftLegs(id)[0].raw;
        assertEq(IERC20(tokens[i]).balanceOf(address(escrow)), raw);

        GiftEscrow.ClaimArgs memory a;
        a.giftId = id;
        a.recipient = recipient;
        a.deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(claimPk, escrow.claimDigest(a));
        escrow.claim(a, sig, "", _noOrder());
        assertEq(IERC20(tokens[i]).balanceOf(recipient), raw);
        assertEq(IERC20(tokens[i]).balanceOf(address(escrow)), 0);
    }

    /// @notice A real Stock Token given directly (F2, Permit2 batch witness), then cancelled back to the sender.
    function test_fork_stockGift_cancelBack() public {
        uint256 i = 0; // SPY
        _pinFeed(i, _poolUsdX18(pools[i]));
        uint256 raw = router.buyExactIn(tokens[i], 60e6, 0, poolIds[i]);
        IERC20(tokens[i]).transfer(sender, raw);
        vm.prank(sender);
        IERC20(tokens[i]).approve(PERMIT2, type(uint256).max);
        GiftEscrow.CreateParams memory p = GiftEscrow.CreateParams({
            claimKey: vm.addr(claimPk),
            notBefore: uint64(block.timestamp),
            expiry: uint64(block.timestamp + 30 days),
            guard: address(0)
        });
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](1);
        legs[0] = IGiftEscrow.Leg({token: tokens[i], raw: raw});
        uint256 id = _stockGift(p, legs);
        assertEq(IERC20(tokens[i]).balanceOf(sender), 0);
        assertEq(escrow.giftLegs(id)[0].raw, raw); // measured: the real token moves exactly `raw`
        vm.prank(sender);
        escrow.cancel(id);
        assertEq(IERC20(tokens[i]).balanceOf(sender), raw);
    }

    // ================================================================= multiplier replay

    /// @notice Replays NVDA's UIMultiplierUpdated from block 127776997 (tx 0x46a6fc87…df7e): 1.000775159164630595 to
    ///         1.001881931119260730, announced 579 s before effectiveAt. The values come from the event log; the time
    ///         is moved to now. The router refuses on both sides of effectiveAt; a gift's raw and Keep are untouched.
    function test_fork_replayHistoricMultiplierUpdate() public {
        uint256 i = 1;
        address nvda = tokens[i];
        _pinFeed(i, _poolUsdX18(pools[i]));
        IERC20(nvda).approve(address(router), type(uint256).max);
        uint256 raw = router.buyExactIn(nvda, 100e6, 0, poolIds[i]);
        IERC20(nvda).transfer(sender, raw);
        vm.prank(sender);
        IERC20(nvda).approve(PERMIT2, type(uint256).max);
        GiftEscrow.CreateParams memory p = GiftEscrow.CreateParams({
            claimKey: vm.addr(claimPk),
            notBefore: uint64(block.timestamp),
            expiry: uint64(block.timestamp + 30 days),
            guard: address(0)
        });
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](1);
        legs[0] = IGiftEscrow.Leg({token: nvda, raw: raw});
        uint256 id = _stockGift(p, legs);

        uint256 oldM = 1000775159164630595;
        uint256 newM = 1001881931119260730;
        uint256 effectiveAt = block.timestamp + 579;
        vm.mockCall(nvda, abi.encodeWithSignature("effectiveAt()"), abi.encode(effectiveAt));
        vm.mockCall(nvda, abi.encodeWithSignature("newUIMultiplier()"), abi.encode(newM));
        vm.mockCall(nvda, abi.encodeWithSignature("uiMultiplier()"), abi.encode(oldM));
        vm.expectRevert(SwapRouter.MultiplierWindow.selector);
        router.buyExactIn(nvda, 10e6, 0, poolIds[i]);

        vm.warp(effectiveAt + 10 minutes);
        seqFeed.set(0, block.timestamp - 2 hours, block.timestamp);
        _pinFeed(i, _poolUsdX18(pools[i]));
        vm.mockCall(nvda, abi.encodeWithSignature("uiMultiplier()"), abi.encode(newM));
        vm.expectRevert(SwapRouter.MultiplierWindow.selector);
        router.buyExactIn(nvda, 10e6, 0, poolIds[i]);
        assertEq(escrow.giftLegs(id)[0].raw, raw);

        GiftEscrow.ClaimArgs memory a;
        a.giftId = id;
        a.recipient = recipient;
        a.deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(claimPk, escrow.claimDigest(a));
        escrow.claim(a, sig, "", _noOrder());
        assertEq(IERC20(nvda).balanceOf(recipient), raw);

        vm.warp(effectiveAt + 31 minutes);
        seqFeed.set(0, block.timestamp - 2 hours, block.timestamp);
        _pinFeed(i, _poolUsdX18(pools[i]));
        router.buyExactIn(nvda, 10e6, 0, poolIds[i]); // the window has passed
    }

    // ================================================================= helpers

    function _cfg(address token, address feed) internal pure returns (R.TokenConfig memory) {
        return R.TokenConfig({
            feed: feed,
            feedDecimals: 8,
            multiplierEmbedded: true, // S-009
            heartbeat: 86_400,
            liveMaxAge: 28.2 hours, // longest measured in-hours gap (S-008); a deploy-time setting
            pauseFlagSource: token,
            maxRawPerGift: 100e18,
            maxRawOpenTotal: 10_000e18,
            maxUsdgPerSwap: 2000e6,
            evidenceHash: keccak256(abi.encode(token, feed)),
            openHours: US_24_5_WINTER
        });
    }

    function _deepestPool(address token) internal view returns (address best) {
        uint24[4] memory fs = [uint24(100), 500, 3000, 10000];
        uint128 most;
        for (uint256 k; k < 4; ++k) {
            address p = IV3FactoryView(V3_FACTORY).getPool(token, USDG, fs[k]);
            if (p == address(0)) continue;
            uint128 l = IV3PoolView(p).liquidity();
            if (l > most) (most, best) = (l, p);
        }
        require(best != address(0), "no USDG pool");
    }

    /// @dev The pool's price in USD per whole token, 18 decimals (stock 18 decimals, USDG 6).
    function _poolUsdX18(address pool) internal view returns (uint256) {
        (uint160 sqrtP,,,,,,) = IV3PoolView(pool).slot0();
        uint256 q = Math.mulDiv(sqrtP, sqrtP, 1 << 96); // price x 2^96, token1 per token0 in raw units
        if (IV3PoolView(pool).token0() == USDG) return Math.mulDiv(1e30, 1 << 96, q);
        return Math.mulDiv(q, 1e30, 1 << 96);
    }

    function _pinFeed(uint256 i, uint256 usdX18) internal {
        vm.mockCall(
            feeds[i],
            abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(uint80(1), int256(usdX18 / 1e10), block.timestamp, block.timestamp, uint80(1))
        );
        vm.prank(timelock);
        registry.setCalendar(tokens[i], (uint256(1) << 168) - 1, new R.Closure[](0));
    }

    function _routerEmpty(address token) internal view {
        assertEq(IERC20(USDG).balanceOf(address(router)), 0);
        assertEq(IERC20(token).balanceOf(address(router)), 0);
    }

    function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _noOrder() internal pure returns (ICardRedeemer.OrderPermit memory p) {}

    function _entryPermit(bytes32 legsHash, uint256 usdCap) internal returns (EntryPermits.EntryPermit memory ep) {
        ep = EntryPermits.EntryPermit({
            sender: sender,
            legsHash: legsHash,
            usdCap: usdCap,
            guardRequired: false,
            validUntil: block.timestamp + 1 hours,
            nonce: nonce++,
            signature: ""
        });
        ep.signature = _sign(policyPk, escrow.entryPermitDigest(ep));
    }

    bytes32 internal constant TP_TYPEHASH = keccak256("TokenPermissions(address token,uint256 amount)");

    function _permit2Digest(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", IPermit2Domain(PERMIT2).DOMAIN_SEPARATOR(), structHash));
    }

    function _usdgGift(GiftEscrow.CreateParams memory p, GiftEscrow.BuyLeg[] memory legs) internal returns (uint256) {
        address[] memory ts = new address[](1);
        uint256[] memory am = new uint256[](1);
        ts[0] = legs[0].token;
        am[0] = legs[0].usdg;
        bytes32 legsHash = EntryPermits.legsHash(ts, am);
        EntryPermits.EntryPermit memory ep = _entryPermit(legsHash, legs[0].usdg);
        uint256 amount = legs[0].usdg + fees.flatFee(sender, legs[0].usdg) + fees.spreadFee(sender, legs[0].usdg);
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: USDG, amount: amount}),
            nonce: uint256(keccak256(abi.encode("fork", nonce++))),
            deadline: block.timestamp + 1 hours
        });
        bytes32 witness = keccak256(
            abi.encode(
                escrow.USDG_GIFT_TYPEHASH(), p.claimKey, legsHash, keccak256(abi.encode(legs)), p.notBefore, p.expiry, p.guard, false
            )
        );
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,",
                escrow.USDG_GIFT_WITNESS()
            )
        );
        bytes32 tp = keccak256(abi.encode(TP_TYPEHASH, USDG, amount));
        bytes memory sig = _sign(
            senderPk,
            _permit2Digest(keccak256(abi.encode(typeHash, tp, address(escrow), permit.nonce, permit.deadline, witness)))
        );
        vm.prank(sender);
        return escrow.createGiftWithUsdg(p, legs, false, ep, permit, sig);
    }

    function _stockGift(GiftEscrow.CreateParams memory p, IGiftEscrow.Leg[] memory legs) internal returns (uint256) {
        address[] memory ts = new address[](1);
        uint256[] memory am = new uint256[](1);
        ts[0] = legs[0].token;
        am[0] = legs[0].raw;
        bytes32 legsHash = EntryPermits.legsHash(ts, am);
        EntryPermits.EntryPermit memory ep = _entryPermit(legsHash, 1000e6);
        IST.TokenPermissions[] memory perms = new IST.TokenPermissions[](2);
        perms[0] = IST.TokenPermissions({token: legs[0].token, amount: legs[0].raw});
        perms[1] = IST.TokenPermissions({token: USDG, amount: 2e6});
        IST.PermitBatchTransferFrom memory permit = IST.PermitBatchTransferFrom({
            permitted: perms,
            nonce: uint256(keccak256(abi.encode("fork-batch", nonce++))),
            deadline: block.timestamp + 1 hours
        });
        bytes32 witness =
            keccak256(abi.encode(escrow.CREATE_GIFT_TYPEHASH(), p.claimKey, legsHash, p.notBefore, p.expiry, p.guard));
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = keccak256(abi.encode(TP_TYPEHASH, perms[0].token, perms[0].amount));
        hashes[1] = keccak256(abi.encode(TP_TYPEHASH, perms[1].token, perms[1].amount));
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitBatchWitnessTransferFrom(TokenPermissions[] permitted,address spender,uint256 nonce,uint256 deadline,",
                escrow.CREATE_GIFT_WITNESS()
            )
        );
        bytes memory sig = _sign(
            senderPk,
            _permit2Digest(
                keccak256(
                    abi.encode(typeHash, keccak256(abi.encodePacked(hashes)), address(escrow), permit.nonce, permit.deadline, witness)
                )
            )
        );
        vm.prank(sender);
        return escrow.createGift(p, legs, ep, permit, sig);
    }
}
