// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {stdJson} from "forge-std/StdJson.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {Base} from "./Base.t.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "../src/interfaces/ISwapRouter.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {SwapRouter} from "../src/SwapRouter.sol";

/// @notice The exchange calendar in the regime check (Backend 5, last paragraph; SPEC_NOTES N-010), with the launch
///         feeds' calendar file (packages/config/calendar.ts) and the spec's ages: liveMaxAge 1 h 15 min, maxHeldAge 100 h.
///         The same vectors are checked by bun against the TS regime library price-svc uses (B1 parity).
contract CalendarTest is Base {
    using stdJson for string;

    string internal f;
    uint256 internal openHours;
    R.Closure[] internal holidays;

    // Week of Mon 11 Jan 2027 (EST)
    uint256 internal constant WED_1500 = 1_799_852_400; // Wed 13 Jan 2027 15:00 UTC
    uint256 internal constant FRI_2100 = 1_800_046_800; // Fri 15 Jan 2027 21:00 UTC, session end (17:00 ET)
    uint256 internal constant SUN_2300 = 1_799_622_000; // Sun 10 Jan 2027 23:00 UTC, session start (18:00 ET)
    uint256 internal constant MLK_END = 1_800_313_200; // Mon 18 Jan 2027 23:00 UTC, 18:00 ET on the holiday

    function setUp() public override {
        super.setUp();
        f = vm.readFile(string.concat(vm.projectRoot(), "/calendar/us-equities-24x5.json"));
        openHours = vm.parseUint(f.readString(".openHours"));
        string[] memory s = f.readStringArray(".closureStarts");
        string[] memory e = f.readStringArray(".closureEnds");
        for (uint256 i; i < s.length; ++i) {
            holidays.push(R.Closure({start: uint64(vm.parseUint(s[i])), end: uint64(vm.parseUint(e[i]))}));
        }
        vm.startPrank(timelock);
        registry.setCalendar(address(nvda), openHours, holidays);
        registry.setCalendar(address(spy), openHours, holidays);
        vm.stopPrank();
    }

    // ================================================================= shared vectors (B1 parity)

    function test_vectors_matchRegistryAndRouter() public {
        assertEq(vm.parseUint(f.readString(".liveMaxAge")), 4500); // Base's liveMaxAge
        assertEq(vm.parseUint(f.readString(".maxHeldAge")), d.maxHeldAge); // the spec's 100 h
        string[] memory ts = f.readStringArray(".vectorTs");
        string[] memory upd = f.readStringArray(".vectorUpdatedAt");
        bool[] memory open = f.readBoolArray(".vectorOpen");
        uint256[] memory reg = f.readUintArray(".vectorRegime");
        string[] memory label = f.readStringArray(".vectorLabels");
        assertGt(ts.length, 10);
        for (uint256 i; i < ts.length; ++i) {
            uint256 t = vm.parseUint(ts[i]);
            _at(t, vm.parseUint(upd[i]));
            assertEq(registry.isOpen(address(nvda), t), open[i], label[i]);
            assertEq(uint256(router.regime(address(nvda))), reg[i], label[i]);
        }
    }

    // ================================================================= boundaries the owner named

    function test_sessionOpenAndClose() public {
        _at(SUN_2300 - 1, SUN_2300 - 1);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        _at(SUN_2300, SUN_2300);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.LIVE));
        _at(FRI_2100 - 1, FRI_2100 - 1);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.LIVE));
        _at(FRI_2100, FRI_2100);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
    }

    /// A Saturday read with a fresh updatedAt is not LIVE: a "buy at the open" waits.
    function test_saturdayFreshRead_notLive_buyWaits() public {
        _at(FRI_2100 - 1 hours, FRI_2100 - 1 hours);
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 sat = FRI_2100 + 15 hours; // Sat 12:00 UTC
        _at(sat, sat);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.NotLive.selector, address(nvda)));
        escrow.executeBuy(id);
        // Sunday 17 Jan is the eve of MLK day: still closed; the session reopens Monday 18:00 ET and the buy runs
        _at(FRI_2100 + 50 hours, FRI_2100 + 50 hours);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        _at(MLK_END, MLK_END);
        escrow.executeBuy(id);
        assertGt(escrow.giftLegs(id)[0].raw, 0);
    }

    /// Monday holiday (MLK 18 Jan 2027): closed from Sunday 18:00 ET to Monday 18:00 ET; a Friday price is HELD at 72 h.
    function test_mondayHoliday() public {
        _at(FRI_2100 - 1 hours, FRI_2100 - 1 hours);
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 lastFriday = FRI_2100 - 1; // last round before the long weekend: 74 h before the holiday ends
        _at(MLK_END - 1, lastFriday);
        assertFalse(registry.isOpen(address(nvda), MLK_END - 1));
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.HELD));
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.NotLive.selector, address(nvda)));
        escrow.executeBuy(id);
        _at(MLK_END, MLK_END);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.LIVE));
    }

    /// A four-day closure goes STALE (Backend 5: 113.5 h > maxHeldAge 100 h): buys and card sales stop; Keep, cancel and
    /// refund carry on.
    function test_fourDayClosure_goesStale_exitsCarryOn() public {
        _at(WED_1500, WED_1500);
        uint256 kept = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        uint256 cancelled = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        // a closure from Friday 21:00 UTC to Wednesday 14:30 UTC, added by the timelock
        R.Closure[] memory list = new R.Closure[](holidays.length + 1);
        for (uint256 i; i < holidays.length; ++i) {
            list[i] = holidays[i];
        }
        list[holidays.length] = R.Closure({start: uint64(FRI_2100), end: uint64(FRI_2100 + 4 days + 17.5 hours)});
        vm.prank(timelock);
        registry.setCalendar(address(nvda), openHours, list);

        uint256 reopen = FRI_2100 + 4 days + 17.5 hours; // Wednesday 14:30 UTC
        _at(reopen, FRI_2100 - 1); // the feed has not moved since the close: 113.5 h
        assertTrue(registry.isOpen(address(nvda), reopen));
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.STALE));
        GiftEscrow.CreateParams memory p = _params(claimKey);
        GiftEscrow.BuyLeg[] memory legs = _buyLegs1(address(nvda), 50e6, nvdaPool);
        vm.expectRevert(abi.encodeWithSelector(SwapRouter.Stale.selector, 0));
        this.createUsdg(p, legs);

        _claimKeep(kept, recipient);
        assertEq(nvda.balanceOf(recipient), 1e18);
        vm.prank(sender);
        escrow.cancel(cancelled);
        assertEq(uint8(escrow.giftState(cancelled)), uint8(IGiftEscrow.State.CANCELLED));
    }

    /// Gifts of stock already held do not depend on the calendar: made on a Saturday, at any age of the feed.
    function test_stockGift_independentOfCalendar() public {
        uint256 sat = FRI_2100 + 15 hours;
        _at(sat, sat - 120 hours);
        assertEq(uint8(router.regime(address(nvda))), uint8(ISwapRouter.Regime.STALE));
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        _claimKeep(id, recipient);
        assertEq(nvda.balanceOf(recipient), 1e18);
    }

    /// A holiday added through the 48 h timelock: the registry's calendar changes only when the timelock runs it.
    function test_holidayAddedThroughTimelock() public {
        address[] memory admins = new address[](1);
        admins[0] = makeAddr("admin multisig");
        TimelockController tl = new TimelockController(48 hours, admins, admins, address(0));
        address[] memory g = new address[](1);
        g[0] = guardian;
        CanonicalStockRegistry r2 = new CanonicalStockRegistry(address(tl), address(usdg), address(v3Factory), g);

        R.TokenConfig memory cfg = _cfg(address(nvda), address(nvdaFeed));
        cfg.openHours = openHours;
        R.Closure[] memory newHoliday = new R.Closure[](1);
        uint256 day = WED_1500 - 15 hours; // Wed 13 Jan 2027 00:00 UTC
        newHoliday[0] = R.Closure({start: uint64(day), end: uint64(day + 1 days)});

        address[] memory targets = new address[](2);
        bytes[] memory calls = new bytes[](2);
        (targets[0], calls[0]) = (address(r2), abi.encodeCall(CanonicalStockRegistry.activate, (address(nvda), cfg)));
        (targets[1], calls[1]) =
            (address(r2), abi.encodeCall(CanonicalStockRegistry.setCalendar, (address(nvda), openHours, newHoliday)));

        vm.warp(WED_1500 - 3 days);
        nvdaFeed.set(180e8, vm.getBlockTimestamp(), vm.getBlockTimestamp());
        vm.prank(admins[0]);
        tl.scheduleBatch(targets, new uint256[](2), calls, bytes32(0), bytes32(0), 48 hours);

        // nobody but the timelock changes the calendar
        vm.prank(admins[0]);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        r2.setCalendar(address(nvda), openHours, newHoliday);
        vm.prank(guardian);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        r2.setCalendar(address(nvda), openHours, newHoliday);

        vm.warp(WED_1500 - 3 days + 48 hours - 1);
        vm.prank(admins[0]);
        vm.expectRevert();
        tl.executeBatch(targets, new uint256[](2), calls, bytes32(0), bytes32(0));

        vm.warp(WED_1500 - 3 days + 48 hours);
        nvdaFeed.set(180e8, vm.getBlockTimestamp(), vm.getBlockTimestamp());
        vm.prank(admins[0]);
        tl.executeBatch(targets, new uint256[](2), calls, bytes32(0), bytes32(0));
        assertFalse(r2.isOpen(address(nvda), WED_1500)); // the new holiday
        assertTrue(r2.isOpen(address(nvda), WED_1500 - 1 days)); // the Tuesday before
        assertEq(r2.closures(address(nvda)).length, 1);
    }

    // ================================================================= helpers

    function createUsdg(GiftEscrow.CreateParams memory p, GiftEscrow.BuyLeg[] memory legs) external returns (uint256) {
        return _createUsdgGift(p, legs, false);
    }

    /// Moves the clock to `t` with the NVDA feed last updated at `updatedAt` and a healthy sequencer.
    function _at(uint256 t, uint256 updatedAt) internal {
        vm.warp(t);
        nvdaFeed.set(180e8, updatedAt, updatedAt);
        seqFeed.set(0, t - 2 hours, t);
    }
}
