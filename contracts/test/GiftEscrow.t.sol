// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "./Base.t.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {Governed} from "../src/Governed.sol";
import {ICardRedeemer} from "../src/interfaces/ICardRedeemer.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";

/// @notice A2: create with tokens, claim keep, cancel, refund, extend, EntryPermit, vouchers, guard; replay and
///         front-run tests; multiplier fuzz. Plus the Backend 11 unit cases that concern the escrow.
contract GiftEscrowTest is Base {
    uint256 internal constant OTHER_PK = 0xBEEF;

    // ================================================================= create

    function test_createGift_recordsMeasuredRawAndFee() public {
        uint256 splitterBefore = usdg.balanceOf(address(splitter));
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 0.3e18), 54e6);
        IGiftEscrow.Leg[] memory legs = escrow.giftLegs(id);
        assertEq(legs[0].raw, 0.3e18);
        assertEq(nvda.balanceOf(address(escrow)), 0.3e18);
        assertEq(escrow.openRaw(address(nvda)), 0.3e18);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
        // $54 is in the $1.00 tier (from $25)
        assertEq(usdg.balanceOf(address(splitter)) - splitterBefore, 1e6);
    }

    function test_createGift_flatFeeTierFromPermit() public {
        uint256 before = usdg.balanceOf(address(splitter));
        _createStockGift(_params(claimKey), _legs1(address(nvda), 0.1e18), 18e6);
        assertEq(usdg.balanceOf(address(splitter)) - before, 0.5e6);
    }

    function test_createGift_bundleOfFive() public {
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](2);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: 1e18});
        legs[1] = IGiftEscrow.Leg({token: address(spy), raw: 0.5e18});
        uint256 id = _createStockGift(_params(claimKey), legs, 530e6);
        assertEq(escrow.giftLegs(id).length, 2);
        _claimKeep(id, recipient);
        assertEq(nvda.balanceOf(recipient), 1e18);
        assertEq(spy.balanceOf(recipient), 0.5e18);
    }

    function test_entry_zeroClaimKey() public {
        vm.expectRevert(GiftEscrow.ZeroClaimKey.selector);
        this.create(_params(address(0)), _legs1(address(nvda), 1e18), 180e6);
    }

    function test_entry_paused() public {
        vm.prank(guardian);
        escrow.pause();
        vm.expectRevert(Governed.EntriesPaused.selector);
        this.create(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
    }

    function test_entry_expiryWindow() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.expiry = uint64(block.timestamp + 7 days - 1);
        vm.expectRevert(GiftEscrow.BadExpiry.selector);
        this.create(p, _legs1(address(nvda), 1e18), 180e6);
        p.expiry = uint64(block.timestamp + 90 days + 1);
        vm.expectRevert(GiftEscrow.BadExpiry.selector);
        this.create(p, _legs1(address(nvda), 1e18), 180e6);
        p.expiry = uint64(block.timestamp + 7 days);
        this.create(p, _legs1(address(nvda), 1e18), 180e6);
        p.expiry = uint64(block.timestamp + 90 days);
        this.create(p, _legs1(address(nvda), 1e18), 180e6);
    }

    function test_entry_notBeforeBeforeExpiry() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.notBefore = p.expiry;
        vm.expectRevert(GiftEscrow.BadNotBefore.selector);
        this.create(p, _legs1(address(nvda), 1e18), 180e6);
    }

    function test_entry_caps() public {
        nvda.mint(sender, 2000e18);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.AbovePerGiftCap.selector, address(nvda), 1000e18 + 1));
        this.create(_params(claimKey), _legs1(address(nvda), 1000e18 + 1), 1000e6);
    }

    function test_entry_openTotalCap() public {
        nvda.mint(sender, 20_000e18);
        for (uint256 i; i < 10; ++i) {
            this.create(_params(claimKey), _legs1(address(nvda), 1000e18), 1000e6);
        }
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.AboveOpenTotal.selector, address(nvda), 10_000e18 + 1));
        this.create(_params(claimKey), _legs1(address(nvda), 1), 10e6);
    }

    function test_entry_giftAmountMinAndMax_dustAt10() public {
        this.create(_params(claimKey), _legs1(address(nvda), 0.0556e18), 10e6);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.GiftAmount.selector, 10e6 - 1));
        this.create(_params(claimKey), _legs1(address(nvda), 0.0556e18), 10e6 - 1);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.GiftAmount.selector, 1000e6 + 1));
        this.create(_params(claimKey), _legs1(address(nvda), 1e18), 1000e6 + 1);
    }

    function test_entry_duplicateAndTooManyLegs() public {
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](2);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: 1e18});
        legs[1] = IGiftEscrow.Leg({token: address(nvda), raw: 1e18});
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.DuplicateToken.selector, address(nvda)));
        this.create(_params(claimKey), legs, 360e6);
        IGiftEscrow.Leg[] memory six = new IGiftEscrow.Leg[](6);
        vm.expectRevert(GiftEscrow.BadLegs.selector);
        this.create(_params(claimKey), six, 360e6);
    }

    function test_entryPermit_rules() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 1e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 180e6, false);

        // wrong signer
        EntryPermits.EntryPermit memory bad = ep;
        bad.signature = _sign(OTHER_PK, escrow.entryPermitDigest(ep));
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.PermitSigner.selector);
        escrow.createGift(p, legs, bad, permit, sig);

        // someone else uses the sender's permit
        vm.prank(stranger);
        vm.expectRevert(GiftEscrow.PermitSender.selector);
        escrow.createGift(p, legs, ep, permit, sig);

        // different legs
        IGiftEscrow.Leg[] memory more = _legs1(address(nvda), 2e18);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.PermitLegs.selector);
        escrow.createGift(p, more, ep, permit, sig);

        // expired
        vm.warp(ep.validUntil + 1);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.PermitExpired.selector);
        escrow.createGift(p, legs, ep, permit, sig);
    }

    function test_entryPermit_nonceOnce() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 1e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 180e6, false);
        vm.prank(sender);
        escrow.createGift(p, legs, ep, permit, sig);
        (, IST.PermitBatchTransferFrom memory permit2_, bytes memory sig2) = _stockGiftArgs(p, legs, 180e6, false);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.PermitNonceUsed.selector);
        escrow.createGift(p, legs, ep, permit2_, sig2);
    }

    function test_entryPermit_guardRequired() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 2e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 360e6, true);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.GuardRequired.selector);
        escrow.createGift(p, legs, ep, permit, sig);

        p.guard = guardSigner;
        (ep, permit, sig) = _stockGiftArgs(p, legs, 360e6, true);
        vm.prank(sender);
        escrow.createGift(p, legs, ep, permit, sig);
    }

    function test_permit2Witness_bindsClaimKey() public {
        // a copied Permit2 signature cannot pay for a gift with another claim key
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 1e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 180e6, false);
        p.claimKey = vm.addr(OTHER_PK);
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGift(p, legs, ep, permit, sig);
    }

    // ================================================================= claim

    function test_claimKeep_anyoneCanSubmit() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.prank(stranger);
        escrow.claim(a, sig, "", _noOrder());
        assertEq(nvda.balanceOf(recipient), 1e18);
        assertEq(escrow.openRaw(address(nvda)), 0);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.CLAIMED));
    }

    function test_claim_voucherWorksOnce() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        escrow.claim(a, sig, "", _noOrder());
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CLAIMED));
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_wrongRecipient() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        a.recipient = stranger; // a front-runner swaps the recipient
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_frontRunOnlyResubmits() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        // a watcher copies the pending transaction and sends it first: the stock still goes to the recipient
        vm.prank(stranger);
        escrow.claim(a, sig, "", _noOrder());
        assertEq(nvda.balanceOf(recipient), 1e18);
        assertEq(nvda.balanceOf(stranger), 0);
    }

    function test_claim_replayAcrossGifts() public {
        uint256 a1 = _gift();
        uint256 a2 = _gift(); // same claimKey (e.g. monthly gifts)
        GiftEscrow.ClaimArgs memory a = _keepArgs(a1, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        a.giftId = a2;
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_replayAcrossChains() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.chainId(4663);
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_replayAcrossContracts() public {
        // a second deployment with the same gift id
        GiftEscrow other = new GiftEscrow(
            registry, router, fees, IST(permit2), address(splitter), d.giftExpiryMin, d.giftExpiryMax, d.extendLimit, d.executeBuyLimit
        );
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sigHere = _claimSig(a, claimPk);
        assertTrue(other.claimDigest(a) != escrow.claimDigest(a));
        (address signer,) = _recover(other.claimDigest(a), sigHere);
        assertTrue(signer != claimKey);
    }

    function test_claim_expiredDeadline() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.warp(a.deadline + 1);
        vm.expectRevert(GiftEscrow.DeadlinePassed.selector);
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_beforeNotBefore() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.notBefore = uint64(block.timestamp + 3 days);
        uint256 id = _createStockGift(p, _legs1(address(nvda), 1e18), 180e6);
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        a.deadline = block.timestamp + 4 days;
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.TooEarly.selector);
        escrow.claim(a, sig, "", _noOrder());
        vm.warp(p.notBefore);
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_claim_atExpiryRefused_refundAllowed() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        a.deadline = block.timestamp + 60 days;
        bytes memory sig = _claimSig(a, claimPk);
        vm.warp(block.timestamp + 30 days);
        vm.expectRevert(GiftEscrow.Expired.selector);
        escrow.claim(a, sig, "", _noOrder());
        escrow.refundExpired(id);
    }

    function test_claim_missingGuard() public {
        uint256 id = _guardedGift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.BadGuardSignature.selector);
        escrow.claim(a, sig, "", _noOrder());
        // the guard alone cannot claim: it has no link secret
        bytes memory guardSig = _claimSig(a, guardPk);
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, guardSig, guardSig, _noOrder());
        escrow.claim(a, sig, guardSig, _noOrder());
        assertEq(nvda.balanceOf(recipient), 1e18);
    }

    function test_claim_guardApprovalReusedForOtherRecipient() public {
        uint256 id = _guardedGift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory guardOk = _claimSig(a, guardPk);
        GiftEscrow.ClaimArgs memory b = _keepArgs(id, stranger);
        bytes memory linkB = _claimSig(b, claimPk);
        vm.expectRevert(GiftEscrow.BadGuardSignature.selector);
        escrow.claim(b, linkB, guardOk, _noOrder());
    }

    function test_claim_guardApprovalReusedForOtherGift() public {
        uint256 id1 = _guardedGift();
        uint256 id2 = _guardedGift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id1, recipient);
        bytes memory guardFor1 = _claimSig(a, guardPk);
        GiftEscrow.ClaimArgs memory b = _keepArgs(id2, recipient);
        bytes memory linkB = _claimSig(b, claimPk);
        vm.expectRevert(GiftEscrow.BadGuardSignature.selector);
        escrow.claim(b, linkB, guardFor1, _noOrder());
    }

    function test_claim_sellLimitChangedBySubmitter() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _spendArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        a.sellLimit = 0; // the submitter tries to choose the recipient's slippage
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, sig, "", op);
    }

    /// Audit 2026-12-13: the link signature covers the order hash, so only the OrderPermit for that order may be used.
    ///   Before the fix, a submitter holding the voucher could pass a valid permit for another order of the same
    ///   recipient and amount, and the card went to that order's email.
    function test_claim_orderPermitForAnotherOrderRefused() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _spendArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        ICardRedeemer.OrderPermit memory other = _orderPermit(keccak256("another order"), recipient, a.cardUsdg);
        vm.prank(stranger);
        vm.expectRevert(GiftEscrow.OrderHashMismatch.selector);
        escrow.claim(a, sig, "", other);
        // control: the permit for the signed order works
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        vm.prank(stranger);
        escrow.claim(a, sig, "", op);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.CLAIMED));
    }

    function test_claim_zeroRecipient() public {
        uint256 id = _gift();
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, address(0));
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.BadRecipient.selector);
        escrow.claim(a, sig, "", _noOrder());
    }

    // ================================================================= cancel, refund, extend

    function test_cancel_senderOnlyAndAlreadyClaimed() public {
        uint256 id = _gift();
        vm.prank(stranger);
        vm.expectRevert(GiftEscrow.NotSender.selector);
        escrow.cancel(id);
        _claimKeep(id, recipient);
        vm.prank(sender);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CLAIMED));
        escrow.cancel(id);
    }

    function test_cancel_returnsStock_thenClaimRefused() public {
        uint256 id = _gift();
        uint256 before = nvda.balanceOf(sender);
        vm.prank(sender);
        escrow.cancel(id);
        assertEq(nvda.balanceOf(sender), before + 1e18);
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CANCELLED));
        escrow.claim(a, sig, "", _noOrder());
    }

    function test_refund_onlyAfterExpiry_byAnyone() public {
        uint256 id = _gift();
        vm.warp(block.timestamp + 30 days - 1);
        vm.expectRevert(GiftEscrow.NotExpired.selector);
        escrow.refundExpired(id);
        vm.warp(block.timestamp + 1);
        uint256 before = nvda.balanceOf(sender);
        vm.prank(stranger);
        escrow.refundExpired(id);
        assertEq(nvda.balanceOf(sender), before + 1e18);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.REFUNDED));
        escrow.refundExpired(id);
    }

    /// Spec values by clock jump (N-009 line 3): the shortest (7 days) and longest (90 days) expiry, both sides.
    function test_spec_expiry7and90days_byClockJump() public {
        uint256[2] memory lengths = [uint256(7 days), uint256(90 days)];
        for (uint256 i; i < 2; ++i) {
            uint256 t0 = vm.getBlockTimestamp();
            GiftEscrow.CreateParams memory p = _params(claimKey);
            p.expiry = uint64(t0 + lengths[i]);
            uint256 id = _createStockGift(p, _legs1(address(nvda), 1e18), 180e6);
            vm.warp(t0 + lengths[i] - 1);
            vm.expectRevert(GiftEscrow.NotExpired.selector);
            escrow.refundExpired(id);
            vm.warp(t0 + lengths[i]);
            escrow.refundExpired(id);
            assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.REFUNDED));
        }
    }

    function test_extend_limits() public {
        uint256 id = _gift();
        uint64 created = uint64(block.timestamp);
        vm.prank(stranger);
        vm.expectRevert(GiftEscrow.NotSender.selector);
        escrow.extend(id, created + 60 days);
        vm.startPrank(sender);
        vm.expectRevert(GiftEscrow.BadExpiry.selector);
        escrow.extend(id, created + 180 days + 1);
        escrow.extend(id, created + 180 days);
        vm.expectRevert(GiftEscrow.BadExpiry.selector);
        escrow.extend(id, created + 100 days); // never shorter
        vm.stopPrank();
        assertEq(escrow.gift(id).expiry, created + 180 days);
    }

    function test_extend_afterExpiryWhileStillOpen() public {
        // a gift that expired during a sequencer outage can still be extended before anyone refunds it
        uint256 id = _gift();
        uint64 created = uint64(block.timestamp);
        vm.warp(block.timestamp + 31 days);
        vm.prank(sender);
        escrow.extend(id, created + 60 days);
        _claimKeep(id, recipient);
    }

    function test_pause_neverBlocksExits() public {
        uint256 a = _gift();
        uint256 b = _gift();
        uint256 c = _gift();
        vm.prank(guardian);
        escrow.pause();
        _claimKeep(a, recipient);
        vm.prank(sender);
        escrow.cancel(b);
        vm.warp(block.timestamp + 30 days);
        escrow.refundExpired(c);
    }

    // ================================================================= refusals (coverage, audit 2026-12-13)

    function test_extendAndExecuteBuy_wrongState() public {
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 0.1e18), 18e6);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.OPEN));
        escrow.executeBuy(id);
        _claimKeep(id, recipient);
        vm.prank(sender);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CLAIMED));
        escrow.extend(id, uint64(block.timestamp + 40 days));
    }

    /// @notice The Permit2 batch must end with the USDG fee leg, one more than the gift's legs.
    function test_createGift_permitMustEndWithUsdgFee() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 0.1e18);
        (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 18e6, false);
        permit.permitted[1].token = address(spy);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.BadLegs.selector);
        escrow.createGift(p, legs, ep, permit, sig);
        (ep, permit, sig) = _stockGiftArgs(p, legs, 18e6, false);
        ISignatureTransfer.TokenPermissions[] memory shortList = new ISignatureTransfer.TokenPermissions[](1);
        shortList[0] = permit.permitted[0];
        permit.permitted = shortList;
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.BadLegs.selector);
        escrow.createGift(p, legs, ep, permit, sig);
    }

    function test_usdgGift_permitTokenAndUsdCap() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        GiftEscrow.BuyLeg[] memory legs = _buyLegs1(address(nvda), 50e6, nvdaPool);
        (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitTransferFrom memory permit, bytes memory sig) =
            _usdgGiftArgs(p, legs, false);
        permit.permitted.token = address(nvda);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.BadLegs.selector);
        escrow.createGiftWithUsdg(p, legs, false, ep, permit, sig);
        (, permit, sig) = _usdgGiftArgs(p, legs, false);
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 50e6;
        EntryPermits.EntryPermit memory low =
            _entryPermit(sender, EntryPermits.legsHash(tokens, amounts), 50e6 - 1, false, address(escrow));
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.AboveUsdCap.selector);
        escrow.createGiftWithUsdg(p, legs, false, low, permit, sig);
    }

    /// @notice The sell order of a card claim: one to all legs, each once, one pool each; a fixed card sells one leg.
    function test_claimSpend_sellOrderRules() public {
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](2);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: 0.2e18});
        legs[1] = IGiftEscrow.Leg({token: address(spy), raw: 0.05e18});
        uint256 id = _createStockGift(_params(claimKey), legs, 100e6);
        uint256[5][6] memory cases;
        // [sellOrder length, first index, second index, pools length, card is fixed]
        cases[0] = [uint256(0), 0, 0, 0, 0]; // no leg
        cases[1] = [uint256(3), 0, 1, 3, 0]; // more legs than the gift
        cases[2] = [uint256(1), 0, 0, 2, 0]; // pools do not match
        cases[3] = [uint256(1), 5, 0, 1, 0]; // no such leg
        cases[4] = [uint256(2), 1, 1, 2, 0]; // the same leg twice
        cases[5] = [uint256(2), 0, 1, 2, 1]; // a fixed card amount from two legs
        for (uint256 c; c < cases.length; ++c) {
            GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
            a.cardUsdg = cases[c][4] == 1 ? 20e6 : type(uint256).max;
            a.orderHash = keccak256(abi.encode("order", c));
            a.sellOrder = new uint256[](cases[c][0]);
            if (cases[c][0] > 0) a.sellOrder[0] = cases[c][1];
            if (cases[c][0] > 1) a.sellOrder[1] = cases[c][2];
            a.sellPools = new bytes32[](cases[c][3]);
            a.fallbackKeep = true;
            ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
            bytes memory sig = _claimSig(a, claimPk);
            vm.expectRevert(GiftEscrow.BadSellOrder.selector);
            escrow.claim(a, sig, "", op);
        }
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
    }

    // ================================================================= multiplier fuzz

    function testFuzz_multiplier_neverChangesRawNorBlocksExits(uint256 m1, uint256 m2, uint8 which) public {
        m1 = bound(m1, 1, 1e24);
        m2 = bound(m2, 1, 1e24);
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 0.3e18), 54e6);
        nvda.updateMultiplier(m1, block.timestamp);
        assertEq(escrow.giftLegs(id)[0].raw, 0.3e18);
        nvda.updateMultiplier(m2, block.timestamp + 1 hours);
        vm.warp(block.timestamp + 2 hours);
        assertEq(escrow.giftLegs(id)[0].raw, 0.3e18);
        assertEq(nvda.balanceOfUI(address(escrow)), 0.3e18 * m2 / 1e18);
        uint256 w = which % 3;
        if (w == 0) {
            _claimKeep(id, recipient);
            assertEq(nvda.balanceOf(recipient), 0.3e18);
        } else if (w == 1) {
            vm.prank(sender);
            escrow.cancel(id);
        } else {
            vm.warp(block.timestamp + 30 days);
            escrow.refundExpired(id);
        }
    }

    /// @notice Backend 3.2 worked example (a): 0.300 raw NVDA, multiplier 1.000 to 1.004, $180: worth $54.22.
    function test_workedExample_dividendReinvested() public {
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 0.3e18), 54e6);
        nvda.updateMultiplier(1.004e18, block.timestamp);
        assertEq(escrow.giftLegs(id)[0].raw, 0.3e18);
        assertEq(nvda.balanceOfUI(address(escrow)), 0.3012e18);
        // a feed that embeds the multiplier reads $180.72 per raw token
        uint256 raw = escrow.giftLegs(id)[0].raw;
        uint256 valueMilliCents = raw * 1807200 / 1e18; // $180.72 per raw token, in 1/1000 cents
        assertEq(valueMilliCents, 542160); // $54.216, which the spec rounds to $54.22
    }

    // ================================================================= helpers

    function create(GiftEscrow.CreateParams memory p, IGiftEscrow.Leg[] memory legs, uint256 usdCap)
        external
        returns (uint256)
    {
        return _createStockGift(p, legs, usdCap);
    }

    function _gift() internal returns (uint256) {
        return _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
    }

    function _guardedGift() internal returns (uint256 id) {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.guard = guardSigner;
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 1e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 180e6, false);
        vm.prank(sender);
        id = escrow.createGift(p, legs, ep, permit, sig);
    }

    function _spendArgs(uint256 id, address to) internal view returns (GiftEscrow.ClaimArgs memory a) {
        a = _keepArgs(id, to);
        a.cardUsdg = escrow.SPEND_ALL();
        a.orderHash = keccak256(abi.encode("order", id));
        a.sellOrder = new uint256[](1);
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = nvdaPool;
        a.sellLimit = 170e6;
        a.fallbackKeep = true;
    }

    function _recover(bytes32 digest, bytes memory sig) internal pure returns (address, bool) {
        bytes32 r;
        bytes32 s;
        uint8 v;
        assembly {
            r := mload(add(sig, 32))
            s := mload(add(sig, 64))
            v := byte(0, mload(add(sig, 96)))
        }
        return (ecrecover(digest, v, r, s), true);
    }

    // ------------------------------------------------------------------ S-035: a required guard is the email-code guard

    function _setGuardSigner(address gs) internal {
        vm.prank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, 1000e6, gs);
    }

    function test_s035_guardRequired_refusesSendersOwnKeyAndStrangers() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 2e18);
        address[3] memory wrong = [sender, stranger, vm.addr(OTHER_PK)];
        for (uint256 i; i < wrong.length; ++i) {
            p.guard = wrong[i]; // a key the sender holds co-signs with no email code: refused above the line
            (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
                _stockGiftArgs(p, legs, 360e6, true);
            vm.prank(sender);
            vm.expectRevert(GiftEscrow.GuardRequired.selector);
            escrow.createGift(p, legs, ep, permit, sig);
        }
        p.guard = guardSigner;
        (EntryPermits.EntryPermit memory ok, IST.PermitBatchTransferFrom memory okPermit, bytes memory okSig) =
            _stockGiftArgs(p, legs, 360e6, true);
        vm.prank(sender);
        escrow.createGift(p, legs, ok, okPermit, okSig);
    }

    function test_s035_noGuardSignerSet_noGuardedGift() public {
        _setGuardSigner(address(0));
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 2e18);
        address[2] memory tries = [address(0), guardSigner];
        for (uint256 i; i < tries.length; ++i) {
            p.guard = tries[i];
            (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
                _stockGiftArgs(p, legs, 360e6, true);
            vm.prank(sender);
            vm.expectRevert(GiftEscrow.GuardRequired.selector);
            escrow.createGift(p, legs, ep, permit, sig);
        }
    }

    function test_s035_belowTheLine_guardStaysOptional() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 1e18);
        p.guard = sender; // below the guard line the spec asks for no guard: any choice stands, as before
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 180e6, false);
        vm.prank(sender);
        escrow.createGift(p, legs, ep, permit, sig);
    }

    function testFuzz_s035_anyOtherGuardRefused(address g) public {
        vm.assume(g != guardSigner);
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.guard = g;
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), 2e18);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 360e6, true);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.GuardRequired.selector);
        escrow.createGift(p, legs, ep, permit, sig);
    }
}
