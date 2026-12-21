// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "./Base.t.sol";
import {GroupGift} from "../src/GroupGift.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {Governed} from "../src/Governed.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";

/// @notice A6: pots, contributions, withdrawals, finalize, the void pot path, and the pro-rata return (invariant 10).
contract GroupGiftTest is Base {
    uint256 internal constant ALICE_PK = 0xA1;
    uint256 internal constant BOB_PK = 0xB0;
    uint256 internal constant CAROL_PK = 0xCA;
    address internal alice;
    address internal bob;
    address internal carol;
    address internal organiser;

    function setUp() public override {
        super.setUp();
        alice = vm.addr(ALICE_PK);
        bob = vm.addr(BOB_PK);
        carol = vm.addr(CAROL_PK);
        organiser = alice;
        address[3] memory people = [alice, bob, carol];
        for (uint256 i; i < 3; ++i) {
            usdg.mint(people[i], 1000e6);
            vm.prank(people[i]);
            usdg.approve(permit2, type(uint256).max);
        }
    }

    function test_pot_contributeWithdrawFinalizeClaim() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(potId, ALICE_PK, 50e6);
        _contribute(potId, BOB_PK, 30e6);
        _contribute(potId, CAROL_PK, 20e6);
        // Carol changes her mind while the pot is open
        vm.prank(carol);
        group.withdrawContribution(potId);
        assertEq(usdg.balanceOf(carol), 1000e6);
        _contribute(potId, CAROL_PK, 20e6);

        vm.prank(organiser);
        uint256 giftId = group.finalize(potId);
        (IGiftEscrow.Source source, address src, address gSender) = escrow.giftSourceInfo(giftId);
        assertEq(uint8(source), uint8(IGiftEscrow.Source.POT));
        assertEq(src, address(group));
        assertEq(gSender, organiser);
        // fees: $1.00 flat and 0.5% of $99 out of the pot
        assertEq(usdg.balanceOf(address(group)), 0);
        _claimKeep(giftId, recipient);
        assertGt(nvda.balanceOf(recipient), 0.53e18);
        // no withdrawal after finalize
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.WrongState.selector, GroupGift.PotState.FINALIZED));
        group.withdrawContribution(potId);
    }

    function test_pot_minimumAndCap() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        vm.expectRevert(GroupGift.BelowMinimum.selector);
        this.contribute(potId, ALICE_PK, 5e6 - 1);
        _contribute(potId, ALICE_PK, 600e6);
        vm.expectRevert(GroupGift.AboveGiftCap.selector);
        this.contribute(potId, BOB_PK, 400e6 + 1);
    }

    function test_pot_finalizeRules() public {
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 3 days);
        uint256 potId = _pot(closeAt);
        _contribute(potId, BOB_PK, 30e6);
        vm.prank(bob);
        vm.expectRevert(GroupGift.NotOrganiser.selector);
        group.finalize(potId);
        vm.warp(closeAt);
        _refreshFeeds();
        vm.prank(bob); // anyone after closeAt
        group.finalize(potId);
    }

    /// @notice Final audit (2026-12-21): a pot becomes a gift, so it meets the $10 gift minimum (Backend 10, "Dust gift
    ///         spam"). One $5 contribution cannot be finalised, by the organiser or by anyone after closeAt; the
    ///         contributor can still withdraw; at $10 it finalises.
    function test_pot_finalizeNeedsTheGiftMinimum() public {
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 3 days);
        uint256 potId = _pot(closeAt);
        _contribute(potId, ALICE_PK, 5e6);
        vm.prank(organiser);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.BelowGiftMinimum.selector, 5e6));
        group.finalize(potId);
        vm.warp(closeAt);
        _refreshFeeds();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.BelowGiftMinimum.selector, 5e6));
        group.finalize(potId);
        uint256 before = usdg.balanceOf(alice);
        vm.prank(alice);
        group.withdrawContribution(potId); // the exit stays open
        assertEq(usdg.balanceOf(alice) - before, 5e6);

        uint256 pot2 = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(pot2, ALICE_PK, 5e6);
        _contribute(pot2, BOB_PK, 5e6); // $10 in all: at the minimum
        vm.prank(organiser);
        assertGt(group.finalize(pot2), 0);
    }

    /// Spec value by clock jump: a pot is not void at exactly 7 days after closeAt, and is one second later.
    function test_spec_potVoid7days_boundary() public {
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 3 days);
        uint256 potId = _pot(closeAt);
        _contribute(potId, ALICE_PK, 50e6);
        vm.warp(closeAt + 7 days);
        assertFalse(group.isVoid(potId));
        vm.warp(closeAt + 7 days + 1);
        assertTrue(group.isVoid(potId));
    }

    function test_pot_voidAfterSevenDays() public {
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 3 days);
        uint256 potId = _pot(closeAt);
        _contribute(potId, ALICE_PK, 50e6);
        _contribute(potId, BOB_PK, 30e6);
        vm.warp(closeAt + 7 days + 1);
        _refreshFeeds();
        assertTrue(group.isVoid(potId));
        vm.prank(organiser);
        vm.expectRevert(GroupGift.PotVoid.selector);
        group.finalize(potId);
        vm.prank(alice);
        group.withdrawContribution(potId);
        vm.prank(bob);
        group.withdrawContribution(potId);
        assertEq(usdg.balanceOf(alice), 1000e6);
        assertEq(usdg.balanceOf(bob), 1000e6);
    }

    function test_pot_pauseNeverBlocksWithdraw() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(potId, ALICE_PK, 50e6);
        vm.prank(guardian);
        group.pause();
        vm.expectRevert(Governed.EntriesPaused.selector);
        this.contribute(potId, BOB_PK, 30e6);
        vm.prank(alice);
        group.withdrawContribution(potId);
    }

    /// @notice Backend 3.5 example: $50, $30 and $20, a purchase of 0.540000000000000001 raw that comes back: the parts
    ///         are 0.27, 0.162 and 0.108, and the leftover unit goes to the last to pull.
    function test_pot_returned_workedExample() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(potId, ALICE_PK, 50e6);
        _contribute(potId, BOB_PK, 30e6);
        _contribute(potId, CAROL_PK, 20e6);
        vm.prank(organiser);
        uint256 giftId = group.finalize(potId);
        // replace the recorded purchase with the spec's number, then let the gift come back
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](1);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: 540000000000000001});
        vm.prank(organiser);
        escrow.cancel(giftId);
        vm.mockCall(address(escrow), abi.encodeCall(escrow.giftLegs, (giftId)), abi.encode(legs));
        deal(address(nvda), address(group), 540000000000000001); // the pot holds what came back
        vm.prank(bob);
        group.pullReturned(potId);
        vm.prank(alice);
        group.pullReturned(potId);
        vm.prank(carol);
        group.pullReturned(potId);
        assertEq(nvda.balanceOf(alice), 270000000000000000);
        assertEq(nvda.balanceOf(bob), 162000000000000000);
        assertEq(nvda.balanceOf(carol), 108000000000000001);
        assertEq(nvda.balanceOf(address(group)), 0);
        vm.prank(alice);
        vm.expectRevert(GroupGift.AlreadyPulled.selector);
        group.pullReturned(potId);
        // someone who never put money in gets nothing back
        vm.prank(stranger);
        vm.expectRevert(GroupGift.NothingToWithdraw.selector);
        group.pullReturned(potId);
    }

    function test_pot_onlyOrganiserCancels_andOnlyToThePot() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(potId, ALICE_PK, 50e6);
        _contribute(potId, BOB_PK, 30e6);
        vm.prank(organiser);
        uint256 giftId = group.finalize(potId);
        vm.prank(bob);
        vm.expectRevert(GiftEscrow.NotSender.selector);
        escrow.cancel(giftId);
        uint256 raw = escrow.giftLegs(giftId)[0].raw;
        vm.prank(organiser);
        escrow.cancel(giftId);
        assertEq(nvda.balanceOf(address(group)), raw);
        assertEq(nvda.balanceOf(organiser), 0);
    }

    function test_pot_returnedAfterExpiry_proRata() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        _contribute(potId, ALICE_PK, 50e6);
        _contribute(potId, BOB_PK, 30e6);
        vm.prank(organiser);
        uint256 giftId = group.finalize(potId);
        uint256 raw = escrow.giftLegs(giftId)[0].raw;
        vm.prank(alice);
        vm.expectRevert(GroupGift.GiftNotReturned.selector);
        group.pullReturned(potId);
        vm.warp(vm.getBlockTimestamp() + 30 days);
        escrow.refundExpired(giftId);
        vm.prank(alice);
        group.pullReturned(potId);
        vm.prank(bob);
        group.pullReturned(potId);
        assertEq(nvda.balanceOf(alice), raw * 50 / 80);
        assertEq(nvda.balanceOf(alice) + nvda.balanceOf(bob), raw);
    }

    // ================================================================= refusals (coverage, audit 2026-12-13)

    function createPotWith(GroupGift.PotParams memory p, GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep)
        external
        returns (uint256)
    {
        vm.prank(organiser);
        return group.createPot(p, t, ep);
    }

    function _targets(address a, uint256 wa, address b, uint256 wb, uint256 n)
        internal
        view
        returns (GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep)
    {
        t = new GroupGift.TargetLeg[](n);
        address[] memory tokens = new address[](n);
        uint256[] memory w = new uint256[](n);
        if (n > 0) (t[0], tokens[0], w[0]) = (GroupGift.TargetLeg({token: a, weightBps: wa, poolId: a == address(nvda) ? nvdaPool : spyPool}), a, wa);
        if (n > 1) (t[1], tokens[1], w[1]) = (GroupGift.TargetLeg({token: b, weightBps: wb, poolId: b == address(nvda) ? nvdaPool : spyPool}), b, wb);
        ep = EntryPermits.EntryPermit({
            sender: organiser, legsHash: EntryPermits.legsHash(tokens, w), usdCap: 1000e6, guardRequired: false,
            validUntil: block.timestamp + 1 hours, nonce: 0, signature: ""
        });
    }

    function _signed(EntryPermits.EntryPermit memory ep, uint256 pk) internal returns (EntryPermits.EntryPermit memory) {
        ep.nonce = nonce++;
        bytes32 h = keccak256(
            abi.encode(EntryPermits.TYPEHASH, ep.sender, ep.legsHash, ep.usdCap, ep.guardRequired, ep.validUntil, ep.nonce)
        );
        ep.signature = _sign(pk, _typedDigest(address(group), h));
        return ep;
    }

    function test_createPot_refusals() public {
        uint64 close = uint64(vm.getBlockTimestamp() + 3 days);
        GroupGift.PotParams memory p = GroupGift.PotParams({claimKey: claimKey, closeAt: close, giftExpiry: 30 days, guard: address(0)});
        (GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep) = _targets(address(nvda), 10_000, address(0), 0, 1);
        ep = _signed(ep, policyPk);
        GroupGift.PotParams memory bad = GroupGift.PotParams({claimKey: address(0), closeAt: close, giftExpiry: 30 days, guard: address(0)});
        vm.expectRevert(GroupGift.ZeroClaimKey.selector);
        this.createPotWith(bad, t, ep);
        bad = GroupGift.PotParams({claimKey: claimKey, closeAt: uint64(vm.getBlockTimestamp()), giftExpiry: 30 days, guard: address(0)});
        vm.expectRevert(GroupGift.BadClose.selector);
        this.createPotWith(bad, t, ep);
        (GroupGift.TargetLeg[] memory none,) = _targets(address(0), 0, address(0), 0, 0);
        vm.expectRevert(GroupGift.BadTargets.selector);
        this.createPotWith(p, none, ep);
        (GroupGift.TargetLeg[] memory zeroW,) = _targets(address(nvda), 0, address(0), 0, 1);
        vm.expectRevert(GroupGift.BadTargets.selector);
        this.createPotWith(p, zeroW, ep);
        (GroupGift.TargetLeg[] memory dup,) = _targets(address(nvda), 5000, address(nvda), 5000, 2);
        vm.expectRevert(GroupGift.BadTargets.selector);
        this.createPotWith(p, dup, ep);
        (GroupGift.TargetLeg[] memory short,) = _targets(address(nvda), 5000, address(spy), 4000, 2);
        vm.expectRevert(GroupGift.BadTargets.selector);
        this.createPotWith(p, short, ep);
        // the EntryPermit rules
        EntryPermits.EntryPermit memory other = EntryPermits.EntryPermit({
            sender: stranger, legsHash: ep.legsHash, usdCap: ep.usdCap, guardRequired: false, validUntil: ep.validUntil,
            nonce: ep.nonce, signature: ep.signature
        });
        vm.expectRevert(GroupGift.PermitSender.selector);
        this.createPotWith(p, t, other);
        other = EntryPermits.EntryPermit({
            sender: ep.sender, legsHash: bytes32(uint256(1)), usdCap: ep.usdCap, guardRequired: false,
            validUntil: ep.validUntil, nonce: ep.nonce, signature: ep.signature
        });
        vm.expectRevert(GroupGift.PermitLegs.selector);
        this.createPotWith(p, t, other);
        (, EntryPermits.EntryPermit memory forged) = _targets(address(nvda), 10_000, address(0), 0, 1);
        forged = _signed(forged, 0xBAD);
        vm.expectRevert(GroupGift.PermitSigner.selector);
        this.createPotWith(p, t, forged);
        (, EntryPermits.EntryPermit memory needsGuard) = _targets(address(nvda), 10_000, address(0), 0, 1);
        needsGuard.guardRequired = true;
        needsGuard = _signed(needsGuard, policyPk);
        vm.expectRevert(GroupGift.GuardRequired.selector);
        this.createPotWith(p, t, needsGuard);
        this.createPotWith(p, t, ep);
        vm.expectRevert(GroupGift.PermitNonceUsed.selector);
        this.createPotWith(p, t, ep);
        (, EntryPermits.EntryPermit memory late) = _targets(address(nvda), 10_000, address(0), 0, 1);
        late = _signed(late, policyPk);
        vm.warp(vm.getBlockTimestamp() + 1 hours + 1);
        vm.expectRevert(GroupGift.PermitExpired.selector);
        this.createPotWith(p, t, late);
    }

    function test_contribute_refusals() public {
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        // above the permit's USD cap
        EntryPermits.EntryPermit memory ep = _entryPermit(bob, keccak256(abi.encode(potId, 50e6)), 40e6, false, address(group));
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: address(usdg), amount: 50e6}), nonce: nonce++, deadline: vm.getBlockTimestamp() + 1 hours
        });
        bytes memory sig = _plainPermitSig(BOB_PK, permit, address(group));
        vm.prank(bob);
        vm.expectRevert(GroupGift.AboveUsdCap.selector);
        group.contribute(potId, 50e6, ep, permit, sig);
        // a Permit2 permit for another token than USDG
        ep = _entryPermit(bob, keccak256(abi.encode(potId, 50e6)), 50e6, false, address(group));
        permit.permitted.token = address(nvda);
        vm.prank(bob);
        vm.expectRevert(GroupGift.BadTargets.selector);
        group.contribute(potId, 50e6, ep, permit, sig);
        // after closeAt
        vm.warp(vm.getBlockTimestamp() + 3 days);
        vm.expectRevert(GroupGift.PotClosed.selector);
        this.contribute(potId, BOB_PK, 50e6);
        // nothing to withdraw, and a pull of returned stock on a pot that is still open
        vm.prank(carol);
        vm.expectRevert(GroupGift.NothingToWithdraw.selector);
        group.withdrawContribution(potId);
        vm.prank(carol);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.WrongState.selector, GroupGift.PotState.OPEN));
        group.pullReturned(potId);
    }

    function test_finalize_twoTargets_thenRefusals() public {
        uint64 close = uint64(vm.getBlockTimestamp() + 3 days);
        (GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep) = _targets(address(nvda), 6000, address(spy), 4000, 2);
        ep = _signed(ep, policyPk);
        uint256 potId = this.createPotWith(
            GroupGift.PotParams({claimKey: claimKey, closeAt: close, giftExpiry: 30 days, guard: address(0)}), t, ep
        );
        _contribute(potId, ALICE_PK, 60e6);
        _contribute(potId, BOB_PK, 40e6);
        (GroupGift.Pot memory pot, GroupGift.TargetLeg[] memory legs) = group.getPot(potId);
        assertEq(pot.total, 100e6);
        assertEq(legs.length, 2);
        vm.prank(organiser);
        uint256 giftId = group.finalize(potId);
        IGiftEscrow.Leg[] memory g = escrow.giftLegs(giftId);
        assertGt(g[0].raw, 0);
        assertGt(g[1].raw, 0);
        assertEq(usdg.balanceOf(address(group)), 0); // the last leg takes what is left, to the unit
        vm.prank(organiser);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.WrongState.selector, GroupGift.PotState.FINALIZED));
        group.finalize(potId);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.WrongState.selector, GroupGift.PotState.FINALIZED));
        this.contribute(potId, CAROL_PK, 20e6);
        // the gift is still open: nothing came back yet
        vm.prank(alice);
        vm.expectRevert(GroupGift.GiftNotReturned.selector);
        group.pullReturned(potId);
    }

    function test_setMinContribution_timelockOnly() public {
        vm.expectRevert();
        group.setMinContribution(5e6);
        vm.prank(timelock);
        group.setMinContribution(25e6);
        assertEq(group.minContribution(), 25e6);
        uint256 potId = _pot(uint64(vm.getBlockTimestamp() + 3 days));
        vm.expectRevert(GroupGift.BelowMinimum.selector);
        this.contribute(potId, BOB_PK, 20e6);
    }

    // ================================================================= helpers

    function _pot(uint64 closeAt) internal returns (uint256) {
        GroupGift.TargetLeg[] memory t = new GroupGift.TargetLeg[](1);
        t[0] = GroupGift.TargetLeg({token: address(nvda), weightBps: 10_000, poolId: nvdaPool});
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory w = new uint256[](1);
        w[0] = 10_000;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(organiser, EntryPermits.legsHash(tokens, w), 1000e6, false, address(group));
        vm.prank(organiser);
        return group.createPot(
            GroupGift.PotParams({claimKey: claimKey, closeAt: closeAt, giftExpiry: 30 days, guard: address(0)}), t, ep
        );
    }

    function contribute(uint256 potId, uint256 pk, uint256 amount) external {
        _contribute(potId, pk, amount);
    }

    function _contribute(uint256 potId, uint256 pk, uint256 amount) internal {
        address who = vm.addr(pk);
        EntryPermits.EntryPermit memory ep =
            _entryPermit(who, keccak256(abi.encode(potId, amount)), amount, false, address(group));
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: address(usdg), amount: amount}),
            nonce: nonce++,
            deadline: vm.getBlockTimestamp() + 1 hours
        });
        bytes memory sig = _plainPermitSig(pk, permit, address(group));
        vm.prank(who);
        group.contribute(potId, amount, ep, permit, sig);
    }

    function _refreshFeeds() internal {
        uint256 t = vm.getBlockTimestamp();
        nvdaFeed.set(180e8, t, t);
        seqFeed.set(0, t - 2 hours, t);
    }

    // ------------------------------------------------------------------ S-035: a required guard is the email-code guard

    function _guardedPot(address g) internal returns (GroupGift.PotParams memory p, GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep) {
        (t, ep) = _targets(address(nvda), 10_000, address(0), 0, 1);
        ep.guardRequired = true;
        ep = _signed(ep, policyPk);
        p = GroupGift.PotParams({claimKey: claimKey, closeAt: uint64(vm.getBlockTimestamp() + 1 days), giftExpiry: 30 days, guard: g});
    }

    function test_s035_pot_guardMustBeTheGuardSigner() public {
        address[3] memory wrong = [organiser, stranger, address(0)];
        for (uint256 i; i < wrong.length; ++i) {
            (GroupGift.PotParams memory p, GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep) = _guardedPot(wrong[i]);
            vm.expectRevert(GroupGift.GuardRequired.selector);
            this.createPotWith(p, t, ep);
        }
        (GroupGift.PotParams memory okP, GroupGift.TargetLeg[] memory okT, EntryPermits.EntryPermit memory okEp) = _guardedPot(guardSigner);
        this.createPotWith(okP, okT, okEp);
    }

    function testFuzz_s035_pot_anyOtherGuardRefused(address g) public {
        vm.assume(g != guardSigner);
        (GroupGift.PotParams memory p, GroupGift.TargetLeg[] memory t, EntryPermits.EntryPermit memory ep) = _guardedPot(g);
        vm.expectRevert(GroupGift.GuardRequired.selector);
        this.createPotWith(p, t, ep);
    }
}
