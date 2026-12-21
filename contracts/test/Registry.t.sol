// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {Governed} from "../src/Governed.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {GroupGift} from "../src/GroupGift.sol";
import {RecurringGift} from "../src/RecurringGift.sol";
import {SwapRouter} from "../src/SwapRouter.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";
import {MockStockToken} from "./mocks/MockStockToken.sol";
import {MockFeed} from "./mocks/MockFeed.sol";
import {V3LiquidityHelper, IV3Factory} from "./utils/PoolHelpers.sol";

/// @notice A1 acceptance: unknown token reverts everywhere; guardian can only tighten; timelock adds; status never
///         blocks an exit.
contract RegistryTest is Base {
    MockStockToken internal fake;

    function setUp() public override {
        super.setUp();
        fake = new MockStockToken("Fake", "FAKE");
        fake.mint(sender, 10e18);
        vm.prank(sender);
        fake.approve(permit2, type(uint256).max);
    }

    // ----------------------------------------------------------------- unknown token means no

    function test_unknownToken_registryReadsRevert() public {
        assertFalse(registry.isCanonical(address(fake)));
        vm.expectRevert();
        registry.requireGiftable(address(fake));
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.config(address(fake));
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.pool(address(fake), nvdaPool);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.isOpen(address(fake), block.timestamp);
    }

    function test_unknownToken_createGiftReverts() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                CanonicalStockRegistry.NotGiftable.selector, address(fake), ICanonicalStockRegistry.Status.NONE
            )
        );
        this.createFake(_params(claimKey));
    }

    function createFake(GiftEscrow.CreateParams memory p) external {
        _createStockGift(p, _legs1(address(fake), 1e18), 100e6);
    }

    function test_unknownToken_usdgGiftReverts() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        vm.expectRevert();
        this.createFakeUsdg(p);
    }

    function createFakeUsdg(GiftEscrow.CreateParams memory p) external {
        _createUsdgGift(p, _buyLegs1(address(fake), 50e6, nvdaPool), false);
    }

    function test_unknownToken_routerReverts() public {
        usdg.mint(address(escrow), 10e6);
        vm.startPrank(address(escrow));
        usdg.approve(address(router), 10e6);
        vm.expectRevert(
            abi.encodeWithSelector(
                SwapRouter.DirectionNotAllowed.selector, address(fake), ICanonicalStockRegistry.Status.NONE
            )
        );
        router.buyExactIn(address(fake), 10e6, 0, nvdaPool);
        vm.expectRevert(
            abi.encodeWithSelector(
                SwapRouter.DirectionNotAllowed.selector, address(fake), ICanonicalStockRegistry.Status.NONE
            )
        );
        router.sellExactIn(address(fake), 1e18, 0, nvdaPool);
        vm.stopPrank();
        vm.expectRevert();
        router.regime(address(fake));
        vm.expectRevert();
        router.referencePrice(address(fake));
    }

    function test_unknownToken_groupAndPlanRevert() public {
        GroupGift.TargetLeg[] memory t = new GroupGift.TargetLeg[](1);
        t[0] = GroupGift.TargetLeg({token: address(fake), weightBps: 10_000, poolId: nvdaPool});
        EntryPermits.EntryPermit memory ep;
        vm.expectRevert();
        group.createPot(
            GroupGift.PotParams({claimKey: claimKey, closeAt: uint64(block.timestamp + 1 days), giftExpiry: 30 days, guard: address(0)}),
            t,
            ep
        );
        RecurringGift.RotationLeg[] memory r = new RecurringGift.RotationLeg[](1);
        r[0] = RecurringGift.RotationLeg({token: address(fake), poolId: nvdaPool});
        vm.expectRevert();
        recurring.createPlan(
            RecurringGift.PlanParams({
                claimKey: claimKey,
                period: uint64(28 days),
                count: 3,
                usdgPerPeriod: 20e6,
                totalLimit: 100e6,
                giftExpiry: 30 days,
                guard: address(0)
            }),
            r,
            ep
        );
    }

    function test_unknownToken_poolOnOtherTokenNotUsable() public {
        // a pool registered for NVDA cannot be used to trade SPY
        usdg.mint(address(escrow), 10e6);
        vm.startPrank(address(escrow));
        usdg.approve(address(router), 10e6);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.PoolNotAllowed.selector, address(spy), nvdaPool));
        router.buyExactIn(address(spy), 10e6, 0, nvdaPool);
        vm.stopPrank();
    }

    // ----------------------------------------------------------------- timelock adds

    function test_activate_onlyTimelock() public {
        MockFeed f = new MockFeed(8, "x");
        f.set(1e8, block.timestamp, block.timestamp);
        vm.prank(guardian);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.activate(address(fake), _cfg(address(fake), address(f)));
        vm.prank(timelock);
        registry.activate(address(fake), _cfg(address(fake), address(f)));
        assertEq(uint8(registry.status(address(fake))), uint8(ICanonicalStockRegistry.Status.ACTIVE));
    }

    function test_activate_probes() public {
        MockFeed f = new MockFeed(8, "x");
        // the feed answers zero, then a negative price
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "feed price"));
        registry.activate(address(fake), _cfg(address(fake), address(f)));
        f.set(-1, block.timestamp, block.timestamp);
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "feed price"));
        registry.activate(address(fake), _cfg(address(fake), address(f)));
        f.set(5e8, block.timestamp, block.timestamp);
        // uiMultiplier zero
        fake.updateMultiplier(0, block.timestamp);
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "uiMultiplier"));
        registry.activate(address(fake), _cfg(address(fake), address(f)));
        // not 18 decimals
        Dec6 six = new Dec6();
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "decimals"));
        registry.activate(address(six), _cfg(address(six), address(f)));
        // no code at the address
        address eoa = makeAddr("eoa");
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "no code"));
        registry.activate(eoa, _cfg(eoa, address(f)));
        // a second activation
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.AlreadyActive.selector, address(nvda)));
        registry.activate(address(nvda), _cfg(address(nvda), address(nvdaFeed)));
    }

    function test_addPool_rules() public {
        // a pool from another factory is refused
        IV3Factory other = IV3Factory(deployCode("out-v3/UniswapV3Factory.sol/UniswapV3Factory.json"));
        V3LiquidityHelper h = new V3LiquidityHelper();
        nvda.mint(address(h), 1000e18);
        usdg.mint(address(h), 1_000_000e6);
        address foreign = h.createAndSeed(other, address(nvda), address(usdg), NVDA_USD, 1e15);
        ICanonicalStockRegistry.Pool memory p;
        p.venue = ICanonicalStockRegistry.Venue.V3;
        p.v3Pool = foreign;
        vm.prank(timelock);
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);

        // the SPY pool cannot be registered for NVDA
        p.v3Pool = address(uint160(uint256(spyPool)));
        vm.prank(timelock);
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);

        // a v4 pool with a hook is refused unless the hook is on the allowlist
        p.venue = ICanonicalStockRegistry.Venue.V4;
        (address c0, address c1) =
            address(nvda) < address(usdg) ? (address(nvda), address(usdg)) : (address(usdg), address(nvda));
        p.v4Key = ICanonicalStockRegistry.V4Key({currency0: c0, currency1: c1, fee: 500, tickSpacing: 10, hooks: address(0xB00C)});
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.HookNotAllowed.selector, address(0xB00C)));
        registry.addPool(address(nvda), p);
        vm.startPrank(timelock);
        registry.setHookAllowed(address(0xB00C), true);
        registry.addPool(address(nvda), p);
        vm.stopPrank();

        // the guardian cannot add a pool
        vm.prank(guardian);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.addPool(address(nvda), p);
    }

    /// @notice Unknown token means no, on every timelock path too (law: unknown token means no).
    function test_unknownToken_timelockPathsRefuse() public {
        vm.startPrank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.setConfig(address(fake), _cfg(address(fake), address(nvdaFeed)));
        ICanonicalStockRegistry.Pool memory p;
        p.venue = ICanonicalStockRegistry.Venue.V3;
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.addPool(address(fake), p);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.UnknownToken.selector, address(fake)));
        registry.setCalendar(address(fake), ALL_HOURS, new ICanonicalStockRegistry.Closure[](0));
        vm.expectRevert(CanonicalStockRegistry.BadStatusChange.selector);
        registry.setStatus(address(fake), ICanonicalStockRegistry.Status.ACTIVE);
        // NONE is never set again on a listed token
        vm.expectRevert(CanonicalStockRegistry.BadStatusChange.selector);
        registry.setStatus(address(nvda), ICanonicalStockRegistry.Status.NONE);
        vm.stopPrank();
    }

    function test_addPool_badVenueAndKeys() public {
        ICanonicalStockRegistry.Pool memory p;
        vm.startPrank(timelock);
        // no venue
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);
        // a v3 "pool" with no code
        p.venue = ICanonicalStockRegistry.Venue.V3;
        p.v3Pool = makeAddr("nopool");
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);
        // a v4 key whose currencies are not this token and USDG, in order
        p.venue = ICanonicalStockRegistry.Venue.V4;
        (address c0, address c1) =
            address(nvda) < address(usdg) ? (address(nvda), address(usdg)) : (address(usdg), address(nvda));
        p.v4Key = ICanonicalStockRegistry.V4Key({currency0: c1, currency1: c0, fee: 3000, tickSpacing: 60, hooks: address(0)});
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);
        p.v4Key = ICanonicalStockRegistry.V4Key({currency0: address(spy), currency1: c1, fee: 3000, tickSpacing: 60, hooks: address(0)});
        vm.expectRevert(CanonicalStockRegistry.BadPool.selector);
        registry.addPool(address(nvda), p);
        vm.stopPrank();
    }

    function test_setConfig_probesTheFeed() public {
        ICanonicalStockRegistry.TokenConfig memory c = _cfg(address(nvda), address(0));
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "feed"));
        registry.setConfig(address(nvda), c);
        c = _cfg(address(nvda), address(nvdaFeed));
        c.pauseFlagSource = address(0);
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "feed"));
        registry.setConfig(address(nvda), c);
        c = _cfg(address(nvda), address(nvdaFeed));
        c.feedDecimals = 18;
        vm.prank(timelock);
        vm.expectRevert(abi.encodeWithSelector(CanonicalStockRegistry.ProbeFailed.selector, "feed decimals"));
        registry.setConfig(address(nvda), c);
        c = _cfg(address(nvda), address(nvdaFeed));
        vm.prank(timelock);
        registry.setConfig(address(nvda), c);
    }

    function test_constructor_zeroAddressesRefused() public {
        address[] memory g = new address[](0);
        vm.expectRevert(CanonicalStockRegistry.ZeroAddress.selector);
        new CanonicalStockRegistry(address(0), address(usdg), address(v3Factory), g);
        vm.expectRevert(CanonicalStockRegistry.ZeroAddress.selector);
        new CanonicalStockRegistry(timelock, address(0), address(v3Factory), g);
    }

    // ----------------------------------------------------------------- guardian can only tighten

    function test_guardian_buyPauseOnly() public {
        vm.prank(guardian);
        registry.buyPause(address(nvda));
        assertEq(uint8(registry.status(address(nvda))), uint8(ICanonicalStockRegistry.Status.BUY_PAUSED));

        vm.startPrank(guardian);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setStatus(address(nvda), ICanonicalStockRegistry.Status.ACTIVE);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setConfig(address(nvda), _cfg(address(nvda), address(nvdaFeed)));
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setSettings(address(seqFeed), 1000, 1000, guardian, 0, type(uint256).max, guardian);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setGuardian(stranger, true);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.removePool(address(nvda), nvdaPool);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setCalendar(address(nvda), ALL_HOURS, new ICanonicalStockRegistry.Closure[](0));
        vm.stopPrank();
        // the timelock can only set well-formed settings (audit 2026-12-13)
        vm.startPrank(timelock);
        vm.expectRevert(CanonicalStockRegistry.BadSettings.selector);
        registry.setSettings(address(seqFeed), 10_000, 300, policySigner, 10e6, 1000e6, guardSigner);
        vm.expectRevert(CanonicalStockRegistry.BadSettings.selector);
        registry.setSettings(address(seqFeed), 100, 10_000, policySigner, 10e6, 1000e6, guardSigner);
        vm.expectRevert(CanonicalStockRegistry.BadSettings.selector);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 1001e6, 1000e6, guardSigner);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
        vm.stopPrank();
        vm.startPrank(guardian);
        // buyPause only moves ACTIVE to BUY_PAUSED
        vm.expectRevert(CanonicalStockRegistry.BadStatusChange.selector);
        registry.buyPause(address(nvda));
        vm.stopPrank();

        // the timelock moves it back
        vm.prank(timelock);
        registry.setStatus(address(nvda), ICanonicalStockRegistry.Status.ACTIVE);
        assertEq(uint8(registry.status(address(nvda))), uint8(ICanonicalStockRegistry.Status.ACTIVE));
    }

    function test_guardian_pausesEntriesButCannotUnpause() public {
        Governed[5] memory cs = [Governed(escrow), Governed(redeemer), Governed(group), Governed(recurring), Governed(fees)];
        for (uint256 i; i < cs.length; ++i) {
            vm.prank(guardian2);
            cs[i].pause();
            assertTrue(cs[i].paused());
            vm.prank(guardian);
            vm.expectRevert(Governed.NotTimelock.selector);
            cs[i].unpause();
            vm.prank(stranger);
            vm.expectRevert(Governed.NotGuardian.selector);
            cs[i].pause();
            vm.prank(timelock);
            cs[i].unpause();
            assertFalse(cs[i].paused());
        }
    }

    function test_stranger_cannotTighten() public {
        vm.prank(stranger);
        vm.expectRevert(CanonicalStockRegistry.NotGuardian.selector);
        registry.buyPause(address(nvda));
    }

    // ----------------------------------------------------------------- status never blocks an exit

    function test_status_neverBlocksExits() public {
        uint256 a = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        uint256 b = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        uint256 c = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);

        vm.prank(guardian);
        registry.buyPause(address(nvda));
        _claimKeep(a, recipient);
        assertEq(nvda.balanceOf(recipient), 1e18);

        vm.prank(timelock);
        registry.setStatus(address(nvda), ICanonicalStockRegistry.Status.RETIRED);
        uint256 before = nvda.balanceOf(sender);
        vm.prank(sender);
        escrow.cancel(b);
        assertEq(nvda.balanceOf(sender), before + 1e18);

        vm.warp(block.timestamp + 30 days);
        vm.prank(stranger);
        escrow.refundExpired(c);
        assertEq(nvda.balanceOf(sender), before + 2e18);
    }

    function test_status_blocksNewGifts() public {
        vm.prank(guardian);
        registry.buyPause(address(nvda));
        vm.expectRevert(
            abi.encodeWithSelector(
                CanonicalStockRegistry.NotGiftable.selector, address(nvda), ICanonicalStockRegistry.Status.BUY_PAUSED
            )
        );
        this.createNvda();
    }

    function createNvda() external {
        _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
    }

    // ----------------------------------------------------------------- exchange calendar (SPEC_NOTES S-008)

    function test_calendar_hoursAndClosures() public {
        // open Monday 00:00 to Friday 24:00 UTC only
        uint256 weekdays = (uint256(1) << 120) - 1;
        ICanonicalStockRegistry.Closure[] memory c = new ICanonicalStockRegistry.Closure[](1);
        // 1_800_000_000 is Friday 08:00 UTC; close Friday 10:00 to 12:00
        c[0] = ICanonicalStockRegistry.Closure({start: 1_800_007_200, end: 1_800_014_400});
        vm.prank(timelock);
        registry.setCalendar(address(nvda), weekdays, c);
        assertTrue(registry.isOpen(address(nvda), 1_800_000_000)); // Friday 08:00
        assertFalse(registry.isOpen(address(nvda), 1_800_007_200)); // closure starts
        assertTrue(registry.isOpen(address(nvda), 1_800_014_400)); // closure ended
        assertFalse(registry.isOpen(address(nvda), 1_800_000_000 + 1 days)); // Saturday 08:00
        assertFalse(registry.isOpen(address(nvda), 1_800_000_000 + 2 days)); // Sunday 08:00
        assertTrue(registry.isOpen(address(nvda), 1_800_000_000 + 3 days)); // Monday 08:00

        ICanonicalStockRegistry.Closure[] memory bad = new ICanonicalStockRegistry.Closure[](1);
        bad[0] = ICanonicalStockRegistry.Closure({start: 10, end: 10});
        vm.prank(timelock);
        vm.expectRevert(CanonicalStockRegistry.BadClosure.selector);
        registry.setCalendar(address(nvda), weekdays, bad);
    }
}

contract Dec6 {
    function decimals() external pure returns (uint8) {
        return 6;
    }

    function uiMultiplier() external pure returns (uint256) {
        return 1e18;
    }
}
