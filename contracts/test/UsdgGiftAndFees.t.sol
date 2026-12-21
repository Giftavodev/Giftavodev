// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "./Base.t.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {FeeSplitter} from "../src/FeeSplitter.sol";
import {Governed} from "../src/Governed.sol";
import {PerksLock} from "../src/token/PerksLock.sol";
import {GFTV} from "../src/token/GFTV.sol";
import {IPerksLock} from "../src/interfaces/IPerksLock.sol";
import {SpecConstants} from "../src/libraries/SpecConstants.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";

/// @notice A4: createGiftWithUsdg (Permit2 witness), PENDING_BUY, FeeSchedule, FeeSplitter; fee ceilings.
contract UsdgGiftAndFeesTest is Base {
    // ================================================================= createGiftWithUsdg

    /// @notice Overview 8 worked example: a $50 NVDA gift costs $50.00 + $1.00 + $0.25 = $51.25.
    function test_usdgGift_workedExample() public {
        uint256 before = usdg.balanceOf(sender);
        uint256 splitBefore = usdg.balanceOf(address(splitter));
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), false);
        assertEq(before - usdg.balanceOf(sender), 51.25e6);
        assertEq(usdg.balanceOf(address(splitter)) - splitBefore, 1.25e6);
        assertEq(usdg.balanceOf(address(escrow)), 0);
        IGiftEscrow.Leg[] memory legs = escrow.giftLegs(id);
        assertEq(nvda.balanceOf(address(escrow)), legs[0].raw);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
    }

    function test_usdgGift_witnessBindsParams() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        GiftEscrow.BuyLeg[] memory legs = _buyLegs1(address(nvda), 50e6, nvdaPool);
        (EntryPermits.EntryPermit memory ep, IST.PermitTransferFrom memory permit, bytes memory sig) =
            _usdgGiftArgs(p, legs, false);
        // the same signature for another claim key, guard, expiry, pool or mode is refused by Permit2
        GiftEscrow.CreateParams memory q = _params(claimKey); // a copy: memory assignment would alias
        q.claimKey = stranger;
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(q, legs, false, ep, permit, sig);
        q = _params(claimKey);
        q.guard = stranger;
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(q, legs, false, ep, permit, sig);
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(p, legs, true, ep, permit, sig);
        GiftEscrow.BuyLeg[] memory other = _buyLegs1(address(nvda), 50e6, nvdaV4Pool);
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(p, other, false, ep, permit, sig);
        // the right one works, once
        vm.prank(sender);
        escrow.createGiftWithUsdg(p, legs, false, ep, permit, sig);
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(p, legs, false, ep, permit, sig);
    }

    function test_usdgGift_minMaxAndUsdCap() public {
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.GiftAmount.selector, 10e6 - 1));
        this.createUsdg(_buyLegs1(address(nvda), 10e6 - 1, nvdaPool));
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.GiftAmount.selector, 1000e6 + 1));
        this.createUsdg(_buyLegs1(address(nvda), 1000e6 + 1, nvdaPool));
        this.createUsdg(_buyLegs1(address(nvda), 10e6, nvdaPool));
    }

    function test_usdgGift_buyFailsCleanly() public {
        nvda.setOraclePaused(true);
        uint256 before = usdg.balanceOf(sender);
        vm.expectRevert();
        this.createUsdg(_buyLegs1(address(nvda), 50e6, nvdaPool));
        assertEq(usdg.balanceOf(sender), before);
    }

    // ================================================================= PENDING_BUY ("buy at the open")

    function test_pendingBuy_holdsUsdgAndSpread() public {
        uint256 splitBefore = usdg.balanceOf(address(splitter));
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.PENDING_BUY));
        // only the flat fee is taken now; the spread waits for the buy
        assertEq(usdg.balanceOf(address(splitter)) - splitBefore, 1e6);
        assertEq(usdg.balanceOf(address(escrow)), 50.25e6);
        assertEq(escrow.pendingUsdgTotal(), 50.25e6);
    }

    function test_pendingBuy_cannotBeClaimed() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.PENDING_BUY));
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_pendingBuy_executeWhenLive_spreadTaken() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 splitBefore = usdg.balanceOf(address(splitter));
        vm.prank(stranger);
        escrow.executeBuy(id);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
        assertEq(usdg.balanceOf(address(splitter)) - splitBefore, 0.25e6);
        assertEq(usdg.balanceOf(address(escrow)), 0);
        assertEq(escrow.pendingUsdgTotal(), 0);
        _claimKeep(id, recipient);
        assertGt(nvda.balanceOf(recipient), 0.27e18);
    }

    function test_pendingBuy_refusedUnlessLive() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        nvdaFeed.set(180e8, vm.getBlockTimestamp() - 2 hours, vm.getBlockTimestamp() - 2 hours); // HELD
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.NotLive.selector, address(nvda)));
        escrow.executeBuy(id);
    }

    function test_pendingBuy_refusedAfterFiveDays() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 t = vm.getBlockTimestamp() + 5 days + 1;
        vm.warp(t);
        nvdaFeed.set(180e8, t, t);
        seqFeed.set(0, t - 2 hours, t);
        vm.expectRevert(GiftEscrow.BuyWindowOver.selector);
        escrow.executeBuy(id);
    }

    /// Spec value by clock jump: executeBuy still works at exactly 5 days.
    function test_spec_pendingBuy_executesAtExactlyFiveDays() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 t = vm.getBlockTimestamp() + 5 days;
        vm.warp(t);
        nvdaFeed.set(180e8, t, t);
        seqFeed.set(0, t - 2 hours, t);
        escrow.executeBuy(id);
        assertGt(escrow.giftLegs(id)[0].raw, 0);
    }

    function test_pendingBuy_pauseBlocksExecute() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        vm.prank(guardian);
        escrow.pause();
        vm.expectRevert(Governed.EntriesPaused.selector);
        escrow.executeBuy(id);
    }

    function test_pendingBuy_cancelReturnsUsdgWithSpread() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        uint256 before = usdg.balanceOf(sender);
        vm.prank(sender);
        escrow.cancel(id);
        assertEq(usdg.balanceOf(sender) - before, 50.25e6);
        assertEq(escrow.pendingUsdgTotal(), 0);
    }

    function test_pendingBuy_refundExpiredReturnsUsdg() public {
        uint256 id = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true);
        vm.warp(vm.getBlockTimestamp() + 30 days);
        uint256 before = usdg.balanceOf(sender);
        vm.prank(stranger);
        escrow.refundExpired(id);
        assertEq(usdg.balanceOf(sender) - before, 50.25e6);
    }

    // ================================================================= FeeSchedule: ceilings (invariant 12 by fuzz)

    function testFuzz_feeSchedule_ceilings(uint256 flatFee, uint256 spread, uint256 cardBps) public {
        FeeSchedule.FlatTier[] memory f = new FeeSchedule.FlatTier[](1);
        f[0] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: bound(flatFee, 0, 10e6)});
        FeeSchedule.CardTier[] memory c = new FeeSchedule.CardTier[](1);
        c[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: bound(cardBps, 0, 2000)});
        spread = bound(spread, 0, 500);
        bool ok = f[0].feeUsdg <= SpecConstants.FLAT_FEE_CEILING_USDG && spread <= SpecConstants.SPREAD_CEILING_BPS
            && c[0].bps <= SpecConstants.CARD_FEE_CEILING_BPS;
        vm.prank(timelock);
        if (!ok) vm.expectRevert(FeeSchedule.AboveCeiling.selector);
        fees.setFees(f, spread, c);
        if (ok) {
            assertLe(fees.flatFee(sender, 500e6), SpecConstants.FLAT_FEE_CEILING_USDG);
            assertLe(fees.spreadFee(sender, 1000e6), 1000e6 * SpecConstants.SPREAD_CEILING_BPS / 10_000);
            assertLe(fees.cardFeeBps(1000e6), SpecConstants.CARD_FEE_CEILING_BPS);
        }
    }

    function test_feeSchedule_onlyTimelock() public {
        FeeSchedule.FlatTier[] memory f = new FeeSchedule.FlatTier[](1);
        f[0] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 0});
        FeeSchedule.CardTier[] memory c = new FeeSchedule.CardTier[](1);
        vm.prank(guardian);
        vm.expectRevert(Governed.NotTimelock.selector);
        fees.setFees(f, 0, c);
    }

    function test_feeSchedule_cardTiers() public {
        FeeSchedule.FlatTier[] memory f = new FeeSchedule.FlatTier[](1);
        f[0] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        FeeSchedule.CardTier[] memory c = new FeeSchedule.CardTier[](3);
        c[0] = FeeSchedule.CardTier({upToUsdg: 50e6, bps: 700});
        c[1] = FeeSchedule.CardTier({upToUsdg: 250e6, bps: 500});
        c[2] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: 400});
        vm.prank(timelock);
        fees.setFees(f, 50, c);
        assertEq(fees.cardFeeBps(50e6), 700);
        assertEq(fees.cardFeeBps(50e6 + 1), 500);
        assertEq(fees.cardFeeBps(1000e6), 400);
    }

    /// @notice Overview 8: locking GFTV waives the flat gift fee and halves the spread, by tier.
    function test_feeSchedule_discountFromPerksLock() public {
        GFTV token = new GFTV(sender, 1_000_000e18);
        PerksLock lock = new PerksLock(token);
        FeeSchedule.DiscountTier[] memory t = new FeeSchedule.DiscountTier[](2);
        t[0] = FeeSchedule.DiscountTier({minLocked: 1000e18, waiveFlatFee: false, halveSpread: true});
        t[1] = FeeSchedule.DiscountTier({minLocked: 10_000e18, waiveFlatFee: true, halveSpread: true});
        vm.startPrank(timelock);
        fees.setPerksLock(IPerksLock(address(lock)));
        fees.setDiscounts(t);
        vm.stopPrank();
        assertEq(fees.flatFee(sender, 50e6), 1e6);
        vm.startPrank(sender);
        token.approve(address(lock), type(uint256).max);
        lock.lock(1000e18);
        assertEq(fees.spreadFee(sender, 100e6), 0.25e6);
        assertEq(fees.flatFee(sender, 50e6), 1e6);
        lock.lock(9000e18);
        assertEq(fees.flatFee(sender, 50e6), 0);
        lock.unlock();
        vm.stopPrank();
        assertEq(fees.flatFee(sender, 50e6), 1e6);
        assertEq(fees.spreadFee(sender, 100e6), 0.5e6);
    }

    /// @notice The tier lists read back as set; amounts above the last tier use the last tier; bad lists are refused.
    function test_feeSchedule_tierViews_lastTierAndBadLists() public {
        FeeSchedule.FlatTier[] memory f = new FeeSchedule.FlatTier[](2);
        f[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        f[1] = FeeSchedule.FlatTier({belowUsdg: 500e6, feeUsdg: 1e6});
        FeeSchedule.CardTier[] memory c = new FeeSchedule.CardTier[](1);
        c[0] = FeeSchedule.CardTier({upToUsdg: 100e6, bps: 500});
        vm.prank(timelock);
        fees.setFees(f, 50, c);
        assertEq(fees.flatTiers().length, 2);
        assertEq(fees.flatTiers()[1].belowUsdg, 500e6);
        assertEq(fees.cardTiers()[0].bps, 500);
        assertEq(fees.discountTiers().length, 0);
        assertEq(fees.flatFee(sender, 1000e6), 1e6); // above the last tier: the last tier's fee
        assertEq(fees.cardFeeBps(1000e6), 500);
        // empty and unsorted lists
        FeeSchedule.FlatTier[] memory none = new FeeSchedule.FlatTier[](0);
        vm.prank(timelock);
        vm.expectRevert(FeeSchedule.BadTiers.selector);
        fees.setFees(none, 50, c);
        FeeSchedule.CardTier[] memory cs = new FeeSchedule.CardTier[](2);
        cs[0] = FeeSchedule.CardTier({upToUsdg: 100e6, bps: 500});
        cs[1] = FeeSchedule.CardTier({upToUsdg: 100e6, bps: 400});
        vm.prank(timelock);
        vm.expectRevert(FeeSchedule.BadTiers.selector);
        fees.setFees(f, 50, cs);
        FeeSchedule.FlatTier[] memory fs = new FeeSchedule.FlatTier[](2);
        fs[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        fs[1] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 1e6});
        vm.prank(timelock);
        vm.expectRevert(FeeSchedule.BadTiers.selector);
        fees.setFees(fs, 50, c);
        FeeSchedule.DiscountTier[] memory d = new FeeSchedule.DiscountTier[](2);
        d[0] = FeeSchedule.DiscountTier({minLocked: 10_000e18, waiveFlatFee: true, halveSpread: true});
        d[1] = FeeSchedule.DiscountTier({minLocked: 1000e18, waiveFlatFee: false, halveSpread: true});
        vm.prank(timelock);
        vm.expectRevert(FeeSchedule.BadTiers.selector);
        fees.setDiscounts(d);
        vm.prank(guardian);
        vm.expectRevert(Governed.NotTimelock.selector);
        fees.setDiscounts(d);
        vm.prank(guardian);
        vm.expectRevert(Governed.NotTimelock.selector);
        fees.setPerksLock(IPerksLock(address(0)));
    }

    /// @notice Discounts apply only with a PerksLock set, and nobody below the lowest tier gets one.
    function test_feeSchedule_noDiscountBelowLowestTier() public {
        GFTV token = new GFTV(sender, 1_000_000e18);
        PerksLock lock = new PerksLock(token);
        FeeSchedule.DiscountTier[] memory t = new FeeSchedule.DiscountTier[](1);
        t[0] = FeeSchedule.DiscountTier({minLocked: 1000e18, waiveFlatFee: true, halveSpread: true});
        vm.prank(timelock);
        fees.setDiscounts(t);
        assertEq(fees.flatFee(sender, 50e6), 1e6); // no PerksLock yet
        vm.prank(timelock);
        fees.setPerksLock(IPerksLock(address(lock)));
        vm.startPrank(sender);
        token.approve(address(lock), type(uint256).max);
        lock.lock(999e18);
        vm.stopPrank();
        assertEq(fees.flatFee(sender, 50e6), 1e6);
        assertEq(fees.spreadFee(sender, 100e6), 0.5e6);
    }

    function test_splitter_zeroAddressRefused_andEmptyDistribute() public {
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        new FeeSplitter(usdg, address(0), treasury, address(1), address(2));
        FeeSplitter s2 = new FeeSplitter(usdg, address(3), treasury, address(1), address(2));
        assertEq(s2.distribute(), 0);
    }

    // ================================================================= FeeSplitter (invariant 8 by fuzz)

    function testFuzz_splitter_exactToTheUnit(uint256 total) public {
        total = bound(total, 0, 1e30);
        (uint256 o, uint256 t, uint256 p, uint256 b) = splitter.split(total);
        assertEq(o + t + p + b, total);
        assertEq(t, total * 1000 / 10_000);
        assertEq(p, total * 500 / 10_000);
        assertEq(b, total * 500 / 10_000);
        assertLe(o - total * 8000 / 10_000, 3); // dust goes to operations
    }

    function test_splitter_distribute() public {
        usdg.mint(address(splitter), 1_000_003);
        vm.prank(stranger);
        splitter.distribute();
        assertEq(usdg.balanceOf(treasury), 100_000);
        assertEq(usdg.balanceOf(perksPool), 50_000);
        assertEq(usdg.balanceOf(address(burner)), 50_000);
        assertEq(usdg.balanceOf(operations), 800_003);
        assertEq(usdg.balanceOf(address(splitter)), 0);
    }

    // ================================================================= helpers

    function createUsdg(GiftEscrow.BuyLeg[] memory legs) external returns (uint256) {
        return _createUsdgGift(_params(claimKey), legs, false);
    }
}
