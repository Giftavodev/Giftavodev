// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Base} from "./Base.t.sol";
import {RecurringGift} from "../src/RecurringGift.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {Governed} from "../src/Governed.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";

/// @notice A7: plans, runs once per period, bind and decline, missed runs, failed pulls (invariant 11).
contract RecurringGiftTest is Base {
    uint64 internal constant PERIOD = 28 days;
    uint256 internal constant MONTHLY = 50e6; // + $1.00 flat + $0.25 spread = $51.25 a period
    uint256 internal start;

    function setUp() public override {
        super.setUp();
        start = vm.getBlockTimestamp();
        vm.prank(sender);
        IAllowanceTransfer(permit2).approve(address(usdg), address(recurring), uint160(51.25e6 * 3), uint48(start + 365 days));
    }

    function test_plan_runDeliversGiftUnderClaimKey_thenBind() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        uint256 g1 = _run(planId, 0);
        (IGiftEscrow.Source source, address src,) = escrow.giftSourceInfo(g1);
        assertEq(uint8(source), uint8(IGiftEscrow.Source.PLAN));
        assertEq(src, address(recurring));
        assertEq(escrow.gift(g1).claimKey, claimKey);

        // a second run in the same period is refused
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 0);
        vm.expectRevert(RecurringGift.AlreadyRan.selector);
        recurring.run(planId, 0, ep);

        // the first claim binds the recipient; later periods go straight to them
        _claimKeep(g1, recipient);
        bytes memory linkSig = _sign(claimPk, recurring.bindDigest(planId, recipient));
        recurring.bind(planId, recipient, linkSig, "");
        vm.expectRevert(RecurringGift.AlreadyBound.selector);
        recurring.bind(planId, stranger, linkSig, "");
        uint256 before = nvda.balanceOf(recipient);
        _warpTo(start + PERIOD);
        uint256 g2 = _run(planId, 1);
        assertEq(g2, 0);
        assertGt(nvda.balanceOf(recipient), before);
    }

    function test_bind_needsLinkKeyAndGuard() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        bytes memory wrong = _sign(0xBAD, recurring.bindDigest(planId, recipient));
        vm.expectRevert(RecurringGift.BadLinkSignature.selector);
        recurring.bind(planId, recipient, wrong, "");
        // a signature for one recipient cannot bind another
        bytes memory forRecipient = _sign(claimPk, recurring.bindDigest(planId, recipient));
        vm.expectRevert(RecurringGift.BadLinkSignature.selector);
        recurring.bind(planId, stranger, forRecipient, "");
    }

    function test_missedPeriodSkippedNeverDoubled() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        _run(planId, 0);
        _warpTo(start + 2 * PERIOD); // period 1 missed
        _run(planId, 2);
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        assertEq(p.runs, 2);
        assertEq(p.pulled, 51.25e6 * 2);
        _warpTo(start + 3 * PERIOD);
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 3);
        vm.expectRevert(RecurringGift.PlanComplete.selector);
        recurring.run(planId, 0, ep);
    }

    function test_failedPull_countedOncePerPeriod_twoInARowEnd() public {
        uint256 planId = _plan(5, 51.25e6 * 5);
        uint256 all = usdg.balanceOf(sender);
        vm.prank(sender);
        usdg.transfer(stranger, all); // the sender runs out of USDG
        // repeating a failing run inside one period does not end the plan
        for (uint256 i; i < 3; ++i) {
            assertFalse(_tryRun(planId, 0));
        }
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        assertEq(uint8(p.state), uint8(RecurringGift.PlanState.ACTIVE));
        _warpTo(start + PERIOD);
        assertFalse(_tryRun(planId, 1));
        (p,) = recurring.getPlan(planId);
        assertEq(uint8(p.state), uint8(RecurringGift.PlanState.ENDED));
        assertEq(p.pulled, 0);
    }

    function test_failureThenSuccessInSamePeriod_doesNotCount() public {
        uint256 planId = _plan(5, 51.25e6 * 5);
        uint256 bal = usdg.balanceOf(sender);
        vm.prank(sender);
        usdg.transfer(stranger, bal);
        assertFalse(_tryRun(planId, 0));
        vm.prank(stranger);
        usdg.transfer(sender, bal);
        assertTrue(_tryRun(planId, 0)); // topped up, same period
        _warpTo(start + PERIOD);
        bal = usdg.balanceOf(sender);
        vm.prank(sender);
        usdg.transfer(stranger, bal);
        assertFalse(_tryRun(planId, 1));
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        assertEq(uint8(p.state), uint8(RecurringGift.PlanState.ACTIVE));
    }

    function test_totalLimitNeverExceeded() public {
        uint256 planId = _plan(3, 51.25e6 * 2); // the limit covers two periods only
        _run(planId, 0);
        _warpTo(start + PERIOD);
        _run(planId, 1);
        _warpTo(start + 2 * PERIOD);
        assertFalse(_tryRun(planId, 2));
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        assertEq(p.pulled, 51.25e6 * 2);
    }

    function test_guardBlocksBuy_nothingPulled() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        nvda.setOraclePaused(true);
        uint256 before = usdg.balanceOf(sender);
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 0);
        vm.expectRevert();
        recurring.run(planId, 0, ep);
        assertEq(usdg.balanceOf(sender), before);
    }

    function test_declineAndCancel() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        vm.prank(stranger);
        vm.expectRevert(RecurringGift.NotRecipient.selector);
        recurring.decline(planId);
        bytes memory linkSig = _sign(claimPk, recurring.bindDigest(planId, recipient));
        recurring.bind(planId, recipient, linkSig, "");
        vm.prank(recipient);
        recurring.decline(planId);
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 0);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.WrongState.selector, RecurringGift.PlanState.ENDED));
        recurring.run(planId, 0, ep);

        uint256 other = _plan(3, 51.25e6 * 3);
        vm.prank(stranger);
        vm.expectRevert(RecurringGift.NotSender.selector);
        recurring.cancelPlan(other);
        vm.prank(sender);
        recurring.cancelPlan(other);
    }

    function test_returnedPeriodGiftCreditedToSender() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        uint256 g1 = _run(planId, 0);
        uint256 raw = escrow.giftLegs(g1)[0].raw;
        vm.warp(vm.getBlockTimestamp() + 30 days);
        escrow.refundExpired(g1);
        vm.expectRevert(RecurringGift.NotReturned.selector);
        recurring.creditReturned(999);
        recurring.creditReturned(g1);
        vm.expectRevert(RecurringGift.AlreadyCredited.selector);
        recurring.creditReturned(g1);
        uint256 before = nvda.balanceOf(sender);
        vm.prank(sender);
        recurring.withdraw(address(nvda));
        assertEq(nvda.balanceOf(sender) - before, raw);
    }

    function test_createPlan_rules() public {
        vm.expectRevert(RecurringGift.BadPeriod.selector);
        this.plan(uint64(28 days - 1), 3);
        vm.expectRevert(RecurringGift.BadCount.selector);
        this.plan(PERIOD, 25);
        vm.expectRevert(RecurringGift.BadCount.selector);
        this.plan(PERIOD, 0);
        vm.prank(guardian);
        recurring.pause();
        vm.expectRevert(Governed.EntriesPaused.selector);
        this.plan(PERIOD, 3);
    }

    // ================================================================= refusals (coverage, audit 2026-12-13)

    function createPlanWith(RecurringGift.PlanParams memory p, RecurringGift.RotationLeg[] memory r, EntryPermits.EntryPermit memory ep)
        external
        returns (uint256)
    {
        vm.prank(sender);
        return recurring.createPlan(p, r, ep);
    }

    function _params(address key, address guard) internal pure returns (RecurringGift.PlanParams memory) {
        return RecurringGift.PlanParams({
            claimKey: key, period: PERIOD, count: 3, usdgPerPeriod: MONTHLY, totalLimit: 51.25e6 * 3, giftExpiry: 30 days, guard: guard
        });
    }

    function _rotation() internal view returns (RecurringGift.RotationLeg[] memory r, bytes32 legsHash) {
        r = new RecurringGift.RotationLeg[](1);
        r[0] = RecurringGift.RotationLeg({token: address(nvda), poolId: nvdaPool});
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = MONTHLY;
        legsHash = EntryPermits.legsHash(tokens, amounts);
    }

    function test_createPlan_refusalsAndPermitRules() public {
        (RecurringGift.RotationLeg[] memory r, bytes32 lh) = _rotation();
        EntryPermits.EntryPermit memory ep = _entryPermit(sender, lh, MONTHLY, false, address(recurring));
        vm.expectRevert(RecurringGift.ZeroClaimKey.selector);
        this.createPlanWith(_params(address(0), address(0)), r, ep);
        vm.expectRevert(RecurringGift.BadRotation.selector);
        this.createPlanWith(_params(claimKey, address(0)), new RecurringGift.RotationLeg[](0), ep);
        EntryPermits.EntryPermit memory low = _entryPermit(sender, lh, MONTHLY - 1, false, address(recurring));
        vm.expectRevert(RecurringGift.AboveUsdCap.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, low);
        EntryPermits.EntryPermit memory notMine = _entryPermit(stranger, lh, MONTHLY, false, address(recurring));
        vm.expectRevert(RecurringGift.PermitSender.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, notMine);
        EntryPermits.EntryPermit memory otherLegs = _entryPermit(sender, bytes32(uint256(7)), MONTHLY, false, address(recurring));
        vm.expectRevert(RecurringGift.PermitLegs.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, otherLegs);
        EntryPermits.EntryPermit memory wrongDomain = _entryPermit(sender, lh, MONTHLY, false, address(group));
        vm.expectRevert(RecurringGift.PermitSigner.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, wrongDomain);
        EntryPermits.EntryPermit memory guarded = _entryPermit(sender, lh, MONTHLY, true, address(recurring));
        vm.expectRevert(RecurringGift.GuardRequired.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, guarded);
        this.createPlanWith(_params(claimKey, address(0)), r, ep);
        vm.expectRevert(RecurringGift.PermitNonceUsed.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, ep);
        EntryPermits.EntryPermit memory late = _entryPermit(sender, lh, MONTHLY, false, address(recurring));
        vm.warp(vm.getBlockTimestamp() + 1 hours + 1);
        vm.expectRevert(RecurringGift.PermitExpired.selector);
        this.createPlanWith(_params(claimKey, address(0)), r, late);
    }

    function test_run_refusals_andCompletion() public {
        uint256 planId = _plan(1, 51.25e6 * 3);
        EntryPermits.EntryPermit memory low = _entryPermit(sender, keccak256(abi.encode(planId, 0)), MONTHLY - 1, false, address(recurring));
        vm.expectRevert(RecurringGift.AboveUsdCap.selector);
        recurring.run(planId, 0, low);
        assertEq(recurring.nextRunAt(planId), start);
        _run(planId, 0);
        assertEq(recurring.nextRunAt(planId), start + PERIOD);
        _warpTo(start + PERIOD);
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 1);
        vm.expectRevert(RecurringGift.PlanComplete.selector);
        recurring.run(planId, 0, ep);
    }

    /// @notice Final audit (2026-12-21): each period is a new entry, so the gift range is checked again at every run
    ///         (Backend 3.6, "screening and caps are checked again"). A plan made inside the range stops running when the
    ///         timelock raises the minimum above it, and runs again when the range takes it back; nothing is pulled while
    ///         it is refused. A plan outside the range cannot be made.
    function test_plan_giftRangeCheckedAtEveryRun() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        _run(planId, 0);
        _warpTo(start + PERIOD);
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, MONTHLY + 1, 1000e6, guardSigner);
        EntryPermits.EntryPermit memory ep = _runPermit(planId, 1);
        uint256 before = usdg.balanceOf(sender);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.GiftAmount.selector, MONTHLY));
        recurring.run(planId, 0, ep);
        assertEq(usdg.balanceOf(sender), before);
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, MONTHLY - 1, guardSigner);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.GiftAmount.selector, MONTHLY));
        recurring.run(planId, 0, ep);
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
        _run(planId, 1);

        // made outside the range: refused at createPlan
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, MONTHLY + 1, 1000e6, guardSigner);
        RecurringGift.RotationLeg[] memory r = new RecurringGift.RotationLeg[](1);
        r[0] = RecurringGift.RotationLeg({token: address(nvda), poolId: nvdaPool});
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = MONTHLY;
        EntryPermits.EntryPermit memory cp =
            _entryPermit(sender, EntryPermits.legsHash(tokens, amounts), MONTHLY, false, address(recurring));
        RecurringGift.PlanParams memory p = RecurringGift.PlanParams({
            claimKey: claimKey, period: PERIOD, count: 2, usdgPerPeriod: MONTHLY, totalLimit: 200e6, giftExpiry: 30 days, guard: address(0)
        });
        vm.prank(sender);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.GiftAmount.selector, MONTHLY));
        recurring.createPlan(p, r, cp);
    }

    function test_bind_guardedPlan_andEndedRefusals() public {
        (RecurringGift.RotationLeg[] memory r, bytes32 lh) = _rotation();
        EntryPermits.EntryPermit memory ep = _entryPermit(sender, lh, MONTHLY, true, address(recurring));
        uint256 planId = this.createPlanWith(_params(claimKey, guardSigner), r, ep);
        bytes32 d = recurring.bindDigest(planId, recipient);
        bytes memory linkSig = _sign(claimPk, d);
        vm.expectRevert(RecurringGift.BadGuardSignature.selector);
        recurring.bind(planId, recipient, linkSig, _sign(0xBAD, d));
        bytes memory zeroSig = _sign(claimPk, recurring.bindDigest(planId, address(0)));
        vm.expectRevert(RecurringGift.BadRecipient.selector);
        recurring.bind(planId, address(0), zeroSig, "");
        recurring.bind(planId, recipient, linkSig, _sign(guardPk, d));
        (RecurringGift.Plan memory plan,) = recurring.getPlan(planId);
        assertEq(plan.recipient, recipient);
        vm.prank(sender);
        recurring.cancelPlan(planId);
        vm.prank(sender);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.WrongState.selector, RecurringGift.PlanState.ENDED));
        recurring.cancelPlan(planId);
        vm.prank(recipient);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.WrongState.selector, RecurringGift.PlanState.ENDED));
        recurring.decline(planId);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.WrongState.selector, RecurringGift.PlanState.ENDED));
        recurring.bind(planId, stranger, linkSig, "");
    }

    function test_creditReturned_onlyReturnedGifts_withdrawNothing() public {
        uint256 planId = _plan(3, 51.25e6 * 3);
        uint256 g1 = _run(planId, 0);
        vm.expectRevert(RecurringGift.NotReturned.selector); // still open
        recurring.creditReturned(g1);
        uint256 before = nvda.balanceOf(stranger);
        vm.prank(stranger);
        recurring.withdraw(address(nvda)); // nothing credited: sends nothing
        assertEq(nvda.balanceOf(stranger), before);
    }

    // ================================================================= helpers

    function plan(uint64 period, uint8 count) external returns (uint256) {
        return _planWith(period, count, 51.25e6 * 3);
    }

    function _plan(uint8 count, uint256 limit) internal returns (uint256) {
        return _planWith(PERIOD, count, limit);
    }

    function _planWith(uint64 period, uint8 count, uint256 limit) internal returns (uint256) {
        RecurringGift.RotationLeg[] memory r = new RecurringGift.RotationLeg[](1);
        r[0] = RecurringGift.RotationLeg({token: address(nvda), poolId: nvdaPool});
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = MONTHLY;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(sender, EntryPermits.legsHash(tokens, amounts), MONTHLY, false, address(recurring));
        vm.prank(sender);
        return recurring.createPlan(
            RecurringGift.PlanParams({
                claimKey: claimKey,
                period: period,
                count: count,
                usdgPerPeriod: MONTHLY,
                totalLimit: limit,
                giftExpiry: 30 days,
                guard: address(0)
            }),
            r,
            ep
        );
    }

    function _runPermit(uint256 planId, uint256 period) internal returns (EntryPermits.EntryPermit memory) {
        return _entryPermit(sender, keccak256(abi.encode(planId, period)), MONTHLY, false, address(recurring));
    }

    function _tryRun(uint256 planId, uint256 period) internal returns (bool) {
        EntryPermits.EntryPermit memory ep = _runPermit(planId, period);
        return recurring.run(planId, 0, ep);
    }

    function _run(uint256 planId, uint256 period) internal returns (uint256 giftId) {
        uint256 next = escrow.nextGiftId();
        assertTrue(_tryRun(planId, period));
        giftId = escrow.nextGiftId() > next ? next : 0;
    }

    function _warpTo(uint256 t) internal {
        vm.warp(t);
        nvdaFeed.set(180e8, t, t);
        seqFeed.set(0, t - 2 hours, t);
    }

    // ------------------------------------------------------------------ S-035: a required guard is the email-code guard

    function test_s035_plan_guardMustBeTheGuardSigner() public {
        (RecurringGift.RotationLeg[] memory r, bytes32 lh) = _rotation();
        address[2] memory wrong = [sender, stranger];
        for (uint256 i; i < wrong.length; ++i) {
            EntryPermits.EntryPermit memory ep = _entryPermit(sender, lh, MONTHLY, true, address(recurring));
            vm.expectRevert(RecurringGift.GuardRequired.selector);
            this.createPlanWith(_params(claimKey, wrong[i]), r, ep);
        }
        EntryPermits.EntryPermit memory ok = _entryPermit(sender, lh, MONTHLY, true, address(recurring));
        this.createPlanWith(_params(claimKey, guardSigner), r, ok);
    }

    function testFuzz_s035_plan_anyOtherGuardRefused(address g) public {
        vm.assume(g != guardSigner);
        (RecurringGift.RotationLeg[] memory r, bytes32 lh) = _rotation();
        EntryPermits.EntryPermit memory ep = _entryPermit(sender, lh, MONTHLY, true, address(recurring));
        vm.expectRevert(RecurringGift.GuardRequired.selector);
        this.createPlanWith(_params(claimKey, g), r, ep);
    }
}
