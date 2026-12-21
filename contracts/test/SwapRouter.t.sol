// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "./Base.t.sol";
import {SwapRouter} from "../src/SwapRouter.sol";
import {ISwapRouter} from "../src/interfaces/ISwapRouter.sol";
import {ICanonicalStockRegistry} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {MockFeed} from "./mocks/MockFeed.sol";

/// @notice A3: v3 and v4 modules, all nine guards in order (each has a failing test), invariant 9 after every call,
///         regime boundaries, reference price for both feed kinds, multiplier window on both sides of effectiveAt.
contract SwapRouterTest is Base {
    address internal caller;

    function setUp() public override {
        super.setUp();
        caller = address(escrow); // a fixed caller
        usdg.mint(caller, 1_000_000e6);
        nvda.mint(caller, 1000e18);
        vm.startPrank(caller);
        usdg.approve(address(router), type(uint256).max);
        nvda.approve(address(router), type(uint256).max);
        vm.stopPrank();
    }

    // ================================================================= happy paths, both venues

    function test_buyAndSell_v3_v4() public {
        bytes32[2] memory pools = [nvdaPool, nvdaV4Pool];
        for (uint256 i; i < 2; ++i) {
            vm.startPrank(caller);
            uint256 raw = router.buyExactIn(address(nvda), 100e6, 0, pools[i]);
            assertApproxEqRel(raw, uint256(553_888_888_888_888_888), 0.002e18); // $100 / $180 less the 0.3% fee
            uint256 out = router.sellExactIn(address(nvda), raw, 0, pools[i]);
            assertApproxEqRel(out, uint256(99_400_000), 0.002e18); // two pool fees
            uint256 rawIn = router.sellForExactOut(address(nvda), 50e6, 1e18, pools[i]);
            assertApproxEqRel(rawIn, uint256(278_611_111_111_111_111), 0.002e18); // $50 / $180 plus the fee
            vm.stopPrank();
            _assertRouterEmpty();
        }
    }

    function test_onlyFixedCallers() public {
        vm.prank(stranger);
        vm.expectRevert(SwapRouter.NotCaller.selector);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        vm.expectRevert(SwapRouter.AlreadyWired.selector);
        router.wire(new address[](0));
    }

    function test_callbackOnlyFromActivePool() public {
        vm.expectRevert(SwapRouter.NotPool.selector);
        router.uniswapV3SwapCallback(1, 1, "");
        vm.expectRevert(SwapRouter.NotPool.selector);
        router.unlockCallback("");
    }

    // ================================================================= guard 1: status allows the direction

    function test_guard1_status() public {
        vm.prank(guardian);
        registry.buyPause(address(nvda));
        vm.startPrank(caller);
        vm.expectRevert(
            abi.encodeWithSelector(SwapRouter.DirectionNotAllowed.selector, address(nvda), ICanonicalStockRegistry.Status.BUY_PAUSED)
        );
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        // a sell is still allowed for a canonical token
        router.sellExactIn(address(nvda), 0.01e18, 0, nvdaPool);
        vm.stopPrank();
    }

    // ================================================================= guard 2: sequencer

    function test_guard2_sequencerDown() public {
        seqFeed.set(1, block.timestamp - 2 hours, block.timestamp);
        _expectBuyRevert(SwapRouter.SequencerDown.selector);
    }

    function test_guard2_sequencerGrace() public {
        seqFeed.set(0, block.timestamp - 1 hours + 1, block.timestamp);
        _expectBuyRevert(SwapRouter.SequencerGrace.selector);
        seqFeed.set(0, block.timestamp - 1 hours, block.timestamp);
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    // N-018: no sequencer uptime feed exists on Robinhood Chain; with none set guard 2 is skipped and guards 3 to 9 apply

    function _unsetSequencerFeed() internal {
        vm.prank(timelock);
        registry.setSettings(address(0), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
        assertEq(registry.sequencerFeed(), address(0));
    }

    function test_guard2_noFeed_swapsGoThrough() public {
        _unsetSequencerFeed();
        vm.startPrank(caller);
        uint256 out = router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        assertGt(out, 0);
        assertGt(router.sellExactIn(address(nvda), out, 0, nvdaPool), 0);
        vm.stopPrank();
        _assertRouterEmpty();
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.LIVE));
    }

    function test_guard2_noFeed_otherGuardsStillApply() public {
        _unsetSequencerFeed();
        uint256 t = vm.getBlockTimestamp();
        // guard 3: the token's pause flag
        nvda.setOraclePaused(true);
        _expectBuyRevert(SwapRouter.PauseFlagUp.selector);
        nvda.setOraclePaused(false);
        // guard 4: the multiplier window
        nvda.updateMultiplier(1.01e18, t + 30 minutes);
        _expectBuyRevert(SwapRouter.MultiplierWindow.selector);
        nvda.updateMultiplier(1.01e18, t - 2 hours);
        // guard 5: the feed-age regime (STALE past maxHeldAge) and a bad answer
        nvdaFeed.set(180e8, t - 100 hours - 1, t - 100 hours - 1);
        _expectBuyRevert(SwapRouter.Stale.selector);
        nvdaFeed.set(0, t, t);
        _expectBuyRevert(SwapRouter.FeedBadAnswer.selector);
        // guard 7: the price band
        nvdaFeed.set(182.5e8, t, t);
        _expectBuyRevert(SwapRouter.OutsideBand.selector);
        // guard 9: the per-swap size cap
        nvdaFeed.set(182e8, t, t);
        vm.prank(caller);
        vm.expectPartialRevert(SwapRouter.SizeCap.selector);
        router.buyExactIn(address(nvda), 2000e6 + 1, 0, nvdaPool);
        // and with all of them clear the buy goes through
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        _assertRouterEmpty();
    }

    function test_guard2_feedSetAndDown_blocksBuysAndSells() public {
        seqFeed.set(1, block.timestamp - 2 hours, block.timestamp); // answer 1: the sequencer is down
        _expectBuyRevert(SwapRouter.SequencerDown.selector);
        vm.prank(caller);
        vm.expectRevert(SwapRouter.SequencerDown.selector);
        router.sellExactIn(address(nvda), 0.01e18, 0, nvdaPool);
    }

    function test_guard2_feedBackUp_waitsTheGracePeriod() public {
        uint256 t = vm.getBlockTimestamp();
        seqFeed.set(0, t, t); // just came back up
        _expectBuyRevert(SwapRouter.SequencerGrace.selector);
        vm.warp(t + 1 hours - 1);
        nvdaFeed.set(180e8, t + 1 hours - 1, t + 1 hours - 1);
        _expectBuyRevert(SwapRouter.SequencerGrace.selector);
        vm.warp(t + 1 hours); // grace (1 h, the spec value) served
        nvdaFeed.set(180e8, t + 1 hours, t + 1 hours);
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    function test_guard2_feedSwitchedOnLaterThroughTheTimelock() public {
        _unsetSequencerFeed();
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        // Chainlink publishes a feed: the admin multisig sets it through the timelock (runbook 9); it then applies at once
        seqFeed.set(1, vm.getBlockTimestamp() - 2 hours, vm.getBlockTimestamp());
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
        _expectBuyRevert(SwapRouter.SequencerDown.selector);
        // nobody but the timelock can set or clear it
        vm.prank(guardian);
        vm.expectRevert();
        registry.setSettings(address(0), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
    }

    // ================================================================= guard 3: pause flag

    function test_guard3_pauseFlagUp() public {
        nvda.setOraclePaused(true);
        _expectBuyRevert(SwapRouter.PauseFlagUp.selector);
    }

    function test_guard3_pauseFlagUnreadable() public {
        ICanonicalStockRegistry.TokenConfig memory c = _cfg(address(nvda), address(nvdaFeed));
        c.pauseFlagSource = address(new NoFlag());
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
        _expectBuyRevert(SwapRouter.PauseFlagUnreadable.selector);
    }

    // ================================================================= guard 4: multiplier window, both sides

    function test_guard4_beforeEffectiveAt() public {
        nvda.updateMultiplier(1.01e18, block.timestamp + 30 minutes);
        _expectBuyRevert(SwapRouter.MultiplierWindow.selector);
        nvda.updateMultiplier(1.01e18, block.timestamp + 30 minutes + 1);
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    function test_guard4_afterEffectiveAt() public {
        nvda.updateMultiplier(1.01e18, block.timestamp - 30 minutes);
        _expectBuyRevert(SwapRouter.MultiplierWindow.selector);
        nvda.updateMultiplier(1.01e18, block.timestamp - 30 minutes - 1);
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    function test_guard4_sellToo() public {
        nvda.updateMultiplier(1.01e18, block.timestamp);
        vm.prank(caller);
        vm.expectRevert(SwapRouter.MultiplierWindow.selector);
        router.sellExactIn(address(nvda), 0.01e18, 0, nvdaPool);
    }

    // ================================================================= guard 5: regime

    function test_guard5_regimeBoundaries() public {
        uint256 t = 1_800_000_000; // setUp time (constants: via-IR may re-read block.timestamp after a warp)
        nvdaFeed.set(180e8, t, t);
        vm.warp(t + 4500);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.LIVE));
        vm.warp(t + 4501);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        vm.warp(t + 100 hours);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        vm.warp(t + 100 hours + 1);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.STALE));
        seqFeed.set(0, t, t + 100 hours);
        _expectBuyRevert(SwapRouter.Stale.selector);
    }

    function test_guard5_calendarClosedMeansNotLive() public {
        // a fresh round on a closed hour is HELD, not LIVE (SPEC_NOTES S-008)
        vm.prank(timelock);
        registry.setCalendar(address(nvda), 0, new ICanonicalStockRegistry.Closure[](0));
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
    }

    function test_guard5_badAnswer() public {
        nvdaFeed.set(0, block.timestamp, block.timestamp);
        _expectBuyRevert(SwapRouter.FeedBadAnswer.selector);
        nvdaFeed.set(180e8, block.timestamp, block.timestamp + 1);
        _expectBuyRevert(SwapRouter.FeedBadAnswer.selector);
    }

    function test_guard5_feedRevertsMeansRevert() public {
        nvdaFeed.setBroken(true);
        vm.prank(caller);
        vm.expectRevert(MockFeed.Broken.selector);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    // ================================================================= guard 6: reference price, both feed kinds

    function test_guard6_embeddedFeed() public view {
        assertEq(router.referencePrice(address(nvda)), 180e18);
    }

    function test_guard6_notEmbeddedFeed_appliedOnce() public {
        // 2-for-1 split: multiplier 2.008, underlying $90; a non-embedded feed reads $90 and is multiplied once
        nvda.updateMultiplier(2.008e18, block.timestamp - 1 days);
        nvdaFeed.set(90e8, block.timestamp, block.timestamp);
        ICanonicalStockRegistry.TokenConfig memory c = _cfg(address(nvda), address(nvdaFeed));
        c.multiplierEmbedded = false;
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
        assertEq(router.referencePrice(address(nvda)), 180.72e18);
        // an embedded feed for the same token reads $180.72 and is not multiplied again
        nvdaFeed.set(180.72e8, block.timestamp, block.timestamp);
        c.multiplierEmbedded = true;
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
        assertEq(router.referencePrice(address(nvda)), 180.72e18);
    }

    // ================================================================= guard 7: band

    function test_guard7_liveBand() public {
        // a $10 buy executes at about $180.54 (pool price plus the 0.3% fee); the LIVE band is 100 bps either side
        nvdaFeed.set(182.5e8, block.timestamp, block.timestamp); // executed 1.07% below the reference
        _expectBuyRevert(SwapRouter.OutsideBand.selector);
        nvdaFeed.set(178.5e8, block.timestamp, block.timestamp); // executed 1.14% above
        _expectBuyRevert(SwapRouter.OutsideBand.selector);
        nvdaFeed.set(182e8, block.timestamp, block.timestamp); // 0.80% below: inside
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        nvdaFeed.set(179e8, block.timestamp, block.timestamp); // 0.86% above: inside
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    function test_guard7_heldBandWider() public {
        uint256 t = vm.getBlockTimestamp() - 2 hours; // HELD: older than liveMaxAge
        nvdaFeed.set(183.6e8, t, t); // 1.67% away: inside 300 bps
        vm.prank(caller);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
        nvdaFeed.set(187e8, t, t); // 3.45% away: outside
        _expectBuyRevert(SwapRouter.OutsideBand.selector);
    }

    function test_guard7_doubleApplyRejected() public {
        // a feed that embeds the multiplier wrongly flagged as not embedded, multiplier 2.008: reference about double
        nvda.updateMultiplier(2.008e18, block.timestamp - 1 days);
        ICanonicalStockRegistry.TokenConfig memory c = _cfg(address(nvda), address(nvdaFeed));
        c.multiplierEmbedded = false;
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
        _expectBuyRevert(SwapRouter.OutsideBand.selector);
        vm.prank(caller);
        vm.expectRevert(abi.encodeWithSelector(SwapRouter.OutsideBand.selector, 100));
        router.sellExactIn(address(nvda), 0.1e18, 0, nvdaPool);
    }

    // ================================================================= guard 8: the caller's limits

    function test_guard8_callerLimits() public {
        vm.startPrank(caller);
        vm.expectRevert(SwapRouter.CallerLimit.selector);
        router.buyExactIn(address(nvda), 10e6, 1e18, nvdaPool);
        vm.expectRevert(SwapRouter.CallerLimit.selector);
        router.sellExactIn(address(nvda), 0.01e18, 2e6, nvdaPool);
        vm.expectRevert(SwapRouter.CallerLimit.selector);
        router.sellForExactOut(address(nvda), 10e6, 0.01e18, nvdaPool);
        vm.stopPrank();
    }

    // ================================================================= guard 9: size

    function test_guard9_sizeCap() public {
        vm.startPrank(caller);
        vm.expectRevert(abi.encodeWithSelector(SwapRouter.SizeCap.selector, 2000e6 + 1, 2000e6));
        router.buyExactIn(address(nvda), 2000e6 + 1, 0, nvdaPool);
        router.buyExactIn(address(nvda), 2000e6, 0, nvdaPool);
        vm.expectRevert(abi.encodeWithSelector(SwapRouter.SizeCap.selector, 2000e6 + 1, 2000e6));
        router.sellForExactOut(address(nvda), 2000e6 + 1, 20e18, nvdaPool);
        vm.stopPrank();
    }

    function test_zeroAmountsRefused() public {
        vm.startPrank(caller);
        vm.expectRevert(SwapRouter.ZeroAmount.selector);
        router.buyExactIn(address(nvda), 0, 0, nvdaPool);
        vm.expectRevert(SwapRouter.ZeroAmount.selector);
        router.sellExactIn(address(nvda), 0, 0, nvdaPool);
        vm.expectRevert(SwapRouter.ZeroAmount.selector);
        router.sellForExactOut(address(nvda), 0, 1e18, nvdaPool);
        vm.stopPrank();
    }

    /// @notice Guard 9 on a sale: more than the per-swap cap out is refused.
    function test_guard9_sizeCap_sellExactIn() public {
        vm.prank(caller);
        vm.expectPartialRevert(SwapRouter.SizeCap.selector);
        router.sellExactIn(address(nvda), 20e18, 0, nvdaPool); // about $3,600 at $180
    }

    /// @notice A feed with more than 18 decimals cannot give a reference price.
    function test_guard6_feedDecimalsAbove18Refused() public {
        MockFeed f = new MockFeed(19, "x");
        f.set(180e19, block.timestamp, block.timestamp);
        ICanonicalStockRegistry.TokenConfig memory c = _cfg(address(nvda), address(f));
        c.feedDecimals = 19;
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
        vm.expectRevert(SwapRouter.BadFeedDecimals.selector);
        router.referencePrice(address(nvda));
    }

    // ================================================================= invariant 9 by fuzz

    function testFuzz_routerHoldsNothing(uint256 usdgIn, bool v4, uint8 kind) public {
        usdgIn = bound(usdgIn, 1e6, 2000e6);
        bytes32 pool = v4 ? nvdaV4Pool : nvdaPool;
        vm.startPrank(caller);
        uint256 raw = router.buyExactIn(address(nvda), usdgIn, 0, pool);
        if (kind % 2 == 0) router.sellExactIn(address(nvda), raw, 0, pool);
        else router.sellForExactOut(address(nvda), usdgIn / 2, raw, pool);
        vm.stopPrank();
        _assertRouterEmpty();
    }

    // ================================================================= helpers

    function _expectBuyRevert(bytes4 sel) internal {
        vm.prank(caller);
        vm.expectPartialRevert(sel);
        router.buyExactIn(address(nvda), 10e6, 0, nvdaPool);
    }

    function _assertRouterEmpty() internal view {
        assertEq(usdg.balanceOf(address(router)), 0, "router USDG");
        assertEq(nvda.balanceOf(address(router)), 0, "router NVDA");
        assertEq(usdg.allowance(address(router), address(poolManager)), 0);
        assertEq(nvda.allowance(address(router), address(poolManager)), 0);
        assertEq(usdg.allowance(address(router), address(uint160(uint256(nvdaPool)))), 0);
        assertEq(nvda.allowance(address(router), address(uint160(uint256(nvdaPool)))), 0);
    }
}

contract NoFlag {}
