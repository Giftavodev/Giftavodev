// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {CardRedeemer} from "../src/CardRedeemer.sol";
import {ICardRedeemer} from "../src/interfaces/ICardRedeemer.sol";
import {Governed} from "../src/Governed.sol";

/// @notice A5: immediate, queued, fulfil, reject, refund, caps; the claim spend path with fallbackKeep. Every revert
///         reason of the card leg falls back to Keep.
contract CardRedeemerTest is Base {
    uint256 internal constant SPEND_ALL = type(uint256).max;

    // ================================================================= immediate path

    function test_spendAll_instant_orderAndFulfil() public {
        uint256 id = _gift(0.5e18); // about $90
        GiftEscrow.ClaimArgs memory a = _spend(id, SPEND_ALL, 85e6);
        _claim(a);
        (address r, CardRedeemer.OrderState st,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(r, recipient);
        assertEq(uint8(st), uint8(CardRedeemer.OrderState.PENDING));
        assertApproxEqRel(held, 89.73e6, 0.002e18); // $90 less the pool fee
        assertEq(fee, held * 500 / 10_000);
        assertEq(nvda.balanceOf(recipient), 0);
        assertEq(redeemer.pendingUsdgTotal(), held);

        uint256 splitBefore = usdg.balanceOf(address(splitter));
        vm.prank(operator);
        redeemer.fulfil(1, keccak256("supplier-ref"));
        assertEq(usdg.balanceOf(settlement), held - fee);
        assertEq(usdg.balanceOf(address(splitter)) - splitBefore, fee);
        assertEq(redeemer.pendingUsdgTotal(), 0);
    }

    /// @notice Final audit C-L1 (2026-12-21): the sell pools are signed by the link. A submitter who swaps them for
    ///         another pool, which would make the sale fail and force the Keep fallback, is refused; the signed pools go.
    function test_sellPools_signedByTheLink() public {
        uint256 id = _gift(0.5e18);
        GiftEscrow.ClaimArgs memory a = _spend(id, SPEND_ALL, 85e6);
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        bytes memory sig = _claimSig(a, claimPk);
        GiftEscrow.ClaimArgs memory swapped = _spend(id, SPEND_ALL, 85e6);
        swapped.sellPools[0] = keccak256("another pool");
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(swapped, sig, "", op);
        assertTrue(escrow.claimDigest(swapped) != escrow.claimDigest(a));
        escrow.claim(a, sig, "", op);
        (address r, CardRedeemer.OrderState st,,,,) = redeemer.orders(1);
        assertEq(r, recipient);
        assertEq(uint8(st), uint8(CardRedeemer.OrderState.PENDING)); // the card leg ran: no Keep fallback
    }

    /// @notice Split (F5): a $20 card in the 5% tier raises $21.06 and the rest stays as stock in the same transaction.
    function test_split_fixedCard_unsoldStockDelivered() public {
        uint256 id = _gift(0.3e18);
        GiftEscrow.ClaimArgs memory a = _spend(id, 20e6, 0.3e18);
        _claim(a);
        (,,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(held, redeemer.grossFor(20e6));
        assertEq(held, 21_052_632); // 20 x 10000 / 9500, rounded up
        assertEq(held - fee, 20e6);
        // about 0.1173 raw sold (with the pool fee), the rest delivered
        assertApproxEqRel(nvda.balanceOf(recipient), 0.3e18 - 0.1173e18, 0.003e18);
        assertEq(nvda.balanceOf(address(redeemer)), 0);
        assertEq(nvda.balanceOf(address(escrow)), 0);
    }

    function test_split_signedMaxRawInEnforced() public {
        uint256 id = _gift(0.3e18);
        // the recipient allows at most 0.1 raw to be sold for a $20 card: not enough, so it falls back to Keep
        GiftEscrow.ClaimArgs memory a = _spend(id, 20e6, 0.1e18);
        _claim(a);
        assertEq(nvda.balanceOf(recipient), 0.3e18);
        assertEq(redeemer.nextOrderId(), 1);
    }

    // ================================================================= queued path

    function test_queued_aboveCap_cancelAnyTime() public {
        uint256 id = _gift(2e18); // about $360, above the $250 immediate-sale cap
        _claim(_spend(id, SPEND_ALL, 300e6));
        (CardRedeemer.Queued memory q, ICardRedeemer.SellLeg[] memory legs) = redeemer.queued(1);
        assertEq(uint8(q.state), uint8(CardRedeemer.QueueState.QUEUED));
        assertEq(q.releaseAt, vm.getBlockTimestamp() + 24 hours);
        assertEq(legs[0].raw, 2e18);
        assertEq(redeemer.queuedRaw(address(nvda)), 2e18);

        // before release, execute is refused; the recipient can leave as stock
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, SPEND_ALL);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.execute(1, fresh);
        vm.prank(stranger);
        vm.expectRevert(CardRedeemer.NotRecipient.selector);
        redeemer.cancelQueued(1);
        vm.prank(recipient);
        redeemer.cancelQueued(1);
        assertEq(nvda.balanceOf(recipient), 2e18);
        assertEq(redeemer.queuedRaw(address(nvda)), 0);
    }

    /// Spec value by clock jump: the 24 h queue releases at exactly 24 h, not a second before.
    function test_spec_queue24h_boundary() public {
        uint256 id = _gift(2e18);
        _claim(_spend(id, SPEND_ALL, 300e6));
        uint256 t = vm.getBlockTimestamp() + 24 hours - 1;
        vm.warp(t);
        nvdaFeed.set(180e8, t, t);
        seqFeed.set(0, t - 2 hours, t);
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, SPEND_ALL);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.execute(1, fresh);
        vm.warp(t + 1);
        nvdaFeed.set(180e8, t + 1, t + 1);
        fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, SPEND_ALL);
        redeemer.execute(1, fresh);
        (CardRedeemer.Queued memory q,) = redeemer.queued(1);
        assertTrue(q.state != CardRedeemer.QueueState.QUEUED);
    }

    function test_queued_executeAfterRelease_withFreshPermit() public {
        uint256 id = _gift(2e18);
        _claim(_spend(id, SPEND_ALL, 300e6));
        uint256 t = vm.getBlockTimestamp() + 24 hours;
        vm.warp(t);
        nvdaFeed.set(180e8, t, t);
        // the old permit's order hash cannot be used again, and a permit for any other order of the same recipient
        // and amount cannot sell this queue (it would route the card to that order's email)
        ICardRedeemer.OrderPermit memory stale = _orderPermit(keccak256(abi.encode("order", id)), recipient, SPEND_ALL);
        vm.expectRevert(CardRedeemer.BadPermit.selector);
        redeemer.execute(1, stale);
        ICardRedeemer.OrderPermit memory otherOrder = _orderPermit(keccak256("someone else's order"), recipient, SPEND_ALL);
        vm.prank(stranger);
        vm.expectRevert(CardRedeemer.BadPermit.selector);
        redeemer.execute(1, otherOrder);
        ICardRedeemer.OrderPermit memory wrongCard = _orderPermit(redeemer.executeOrderHash(1), recipient, 100e6);
        vm.expectRevert(CardRedeemer.BadPermit.selector);
        redeemer.execute(1, wrongCard);
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, SPEND_ALL);
        vm.prank(stranger);
        redeemer.execute(1, fresh);
        (CardRedeemer.Queued memory q,) = redeemer.queued(1);
        assertEq(uint8(q.state), uint8(CardRedeemer.QueueState.EXECUTED));
        (,,, uint256 held,,) = redeemer.orders(1);
        assertGt(held, 350e6);
        // once sold, there is nothing left to cancel
        vm.prank(recipient);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongQueueState.selector, CardRedeemer.QueueState.EXECUTED));
        redeemer.cancelQueued(1);
    }

    function test_queued_cancelAfterReleaseWhileUnsold() public {
        uint256 id = _gift(2e18);
        _claim(_spend(id, SPEND_ALL, 300e6));
        vm.warp(vm.getBlockTimestamp() + 3 days);
        vm.prank(recipient);
        redeemer.cancelQueued(1);
        assertEq(nvda.balanceOf(recipient), 2e18);
    }

    // ================================================================= endings

    function test_reject_fullUsdgNoFee() public {
        uint256 id = _gift(0.5e18);
        _claim(_spend(id, SPEND_ALL, 85e6));
        (,,, uint256 held,,) = redeemer.orders(1);
        vm.prank(stranger);
        vm.expectRevert(CardRedeemer.NotOperator.selector);
        redeemer.reject(1);
        vm.prank(operator);
        redeemer.reject(1);
        assertEq(usdg.balanceOf(recipient), held);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongOrderState.selector, CardRedeemer.OrderState.REJECTED));
        redeemer.fulfil(1, bytes32(0));
    }

    function test_refund_afterTimeoutByAnyone() public {
        uint256 id = _gift(0.5e18);
        _claim(_spend(id, SPEND_ALL, 85e6));
        (,,, uint256 held,,) = redeemer.orders(1);
        vm.warp(vm.getBlockTimestamp() + 2 hours - 1);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.refund(1);
        vm.warp(vm.getBlockTimestamp() + 1);
        vm.prank(stranger);
        redeemer.refund(1);
        assertEq(usdg.balanceOf(recipient), held);
        vm.prank(operator);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongOrderState.selector, CardRedeemer.OrderState.REFUNDED));
        redeemer.fulfil(1, bytes32(0));
    }

    function test_fulfilCap_rolling24h() public {
        vm.prank(timelock);
        redeemer.setSettings(orderSigner, operator, settlement, 250e6, 150e6);
        uint256 a = _gift(0.5e18);
        uint256 b = _gift(0.5e18);
        _claim(_spend(a, SPEND_ALL, 85e6));
        _claim(_spend(b, SPEND_ALL, 85e6));
        vm.startPrank(operator);
        redeemer.fulfil(1, bytes32(0));
        vm.expectRevert(CardRedeemer.AboveFulfilCap.selector);
        redeemer.fulfil(2, bytes32(0));
        // 23 hours later the first is still inside the window
        vm.warp(vm.getBlockTimestamp() + 23 hours);
        vm.expectRevert(CardRedeemer.AboveFulfilCap.selector);
        redeemer.fulfil(2, bytes32(0));
        vm.warp(vm.getBlockTimestamp() + 2 hours + 1);
        redeemer.fulfil(2, bytes32(0));
        vm.stopPrank();
    }

    function test_pause_blocksNewOrdersOnly() public {
        uint256 a = _gift(0.5e18);
        uint256 b = _gift(2e18);
        _claim(_spend(a, SPEND_ALL, 85e6));
        _claim(_spend(b, SPEND_ALL, 300e6));
        vm.prank(guardian);
        redeemer.pause();
        // new orders: refused (the claim falls back to Keep)
        uint256 c = _gift(0.5e18);
        _claim(_spend(c, SPEND_ALL, 85e6));
        assertEq(nvda.balanceOf(recipient), 0.5e18);
        // endings and exits: never blocked
        vm.prank(recipient);
        redeemer.cancelQueued(1);
        vm.prank(operator);
        redeemer.reject(1);
    }

    // ================================================================= every revert reason falls back to Keep

    function test_fallbackKeep_onEveryRevertReason() public {
        for (uint256 reason; reason < 9; ++reason) {
            uint256 snap = vm.snapshotState();
            uint256 id = _gift(0.5e18);
            GiftEscrow.ClaimArgs memory a = _spend(id, SPEND_ALL, 85e6);
            ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
            _breakCardLeg(reason, a, op);
            bytes memory sig = _claimSig(a, claimPk);
            escrow.claim(a, sig, "", op);
            assertEq(nvda.balanceOf(recipient), 0.5e18, "all delivered as stock");
            assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.CLAIMED));
            assertEq(redeemer.nextOrderId(), 1, "no order");
            assertEq(nvda.allowance(address(escrow), address(redeemer)), 0);
            vm.revertToState(snap);
        }
    }

    function test_noFallback_revertsAndGiftStaysOpen() public {
        uint256 id = _gift(0.5e18);
        GiftEscrow.ClaimArgs memory a = _spend(id, SPEND_ALL, 85e6);
        a.fallbackKeep = false;
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        nvda.setOraclePaused(true);
        bytes memory sig = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.CardLegFailed.selector);
        escrow.claim(a, sig, "", op);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
    }

    /// @notice A submitter cannot starve the card leg into the Keep fallback: below the floor the claim reverts.
    function test_gasStarvation_cannotForceFallback() public {
        uint256 id = _gift(0.5e18);
        GiftEscrow.ClaimArgs memory a = _spend(id, SPEND_ALL, 85e6);
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        bytes memory sig = _claimSig(a, claimPk);
        (bool ok,) = address(escrow).call{gas: 2_000_000}(abi.encodeCall(escrow.claim, (a, sig, "", op)));
        assertFalse(ok);
        assertEq(uint8(escrow.giftState(id)), uint8(IGiftEscrow.State.OPEN));
        // with enough gas the card leg runs
        escrow.claim(a, sig, "", op);
        assertEq(redeemer.nextOrderId(), 2);
        assertEq(nvda.balanceOf(recipient), 0);
    }

    function test_onlyEscrowCallsRedeemFromClaim() public {
        ICardRedeemer.SellLeg[] memory legs = new ICardRedeemer.SellLeg[](1);
        vm.expectRevert(CardRedeemer.NotEscrow.selector);
        redeemer.redeemFromClaim(recipient, 1, legs, 0, _noOrder());
    }

    function test_bundleSellOrder() public {
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](2);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: 0.3e18});
        legs[1] = IGiftEscrow.Leg({token: address(spy), raw: 0.1e18});
        uint256 id = _createStockGift(_params(claimKey), legs, 124e6);
        // sell only SPY, keep NVDA
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        a.cardUsdg = SPEND_ALL;
        a.orderHash = keccak256("bundle");
        a.sellOrder = new uint256[](1);
        a.sellOrder[0] = 1;
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = spyPool;
        a.sellLimit = 65e6;
        a.fallbackKeep = true;
        _claim(a);
        assertEq(nvda.balanceOf(recipient), 0.3e18);
        assertEq(spy.balanceOf(recipient), 0);
        (,,, uint256 held,,) = redeemer.orders(1);
        assertApproxEqRel(held, 69.79e6, 0.002e18);
    }

    // ================================================================= redeemFromAccount (F12 and refunded USDG)

    function test_redeemFromAccount_usdgNoSale() public {
        usdg.mint(recipient, 100e6);
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256("acct"), recipient, 50e6);
        vm.startPrank(recipient);
        usdg.approve(address(redeemer), type(uint256).max);
        redeemer.redeemFromAccount(50e6, new ICardRedeemer.SellLeg[](0), 0, 0, op);
        vm.stopPrank();
        (,,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(held, 52_631_579);
        assertEq(held - fee, 50e6);
    }

    function test_redeemFromAccount_largeIsQueued() public {
        nvda.mint(recipient, 3e18);
        ICardRedeemer.SellLeg[] memory legs = new ICardRedeemer.SellLeg[](1);
        legs[0] = ICardRedeemer.SellLeg({token: address(nvda), raw: 3e18, poolId: nvdaPool});
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256("big"), recipient, SPEND_ALL);
        vm.startPrank(recipient);
        nvda.approve(address(redeemer), 3e18);
        redeemer.redeemFromAccount(SPEND_ALL, legs, 500e6, 0, op);
        vm.stopPrank();
        (CardRedeemer.Queued memory q,) = redeemer.queued(1);
        assertEq(uint8(q.state), uint8(CardRedeemer.QueueState.QUEUED));
    }

    function test_redeemFromAccount_usdgSpendAll_andPermitRules() public {
        usdg.mint(recipient, 200e6);
        vm.prank(recipient);
        usdg.approve(address(redeemer), type(uint256).max);
        ICardRedeemer.SellLeg[] memory none = new ICardRedeemer.SellLeg[](0);
        // spend everything of the USDG given: the fee comes out of it
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256("all"), recipient, SPEND_ALL);
        vm.prank(recipient);
        redeemer.redeemFromAccount(SPEND_ALL, none, 0, 100e6, op);
        (,,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(held, 100e6);
        assertEq(fee, 5e6);
        // zero USDG is refused
        op = _orderPermit(keccak256("zero"), recipient, SPEND_ALL);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.ZeroCard.selector);
        redeemer.redeemFromAccount(SPEND_ALL, none, 0, 0, op);
        // a permit for another recipient or another amount
        op = _orderPermit(keccak256("other"), stranger, 50e6);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.BadPermit.selector);
        redeemer.redeemFromAccount(50e6, none, 0, 0, op);
        // a used order hash
        op = _orderPermit(keccak256("all"), recipient, 50e6);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.OrderHashUsed.selector);
        redeemer.redeemFromAccount(50e6, none, 0, 0, op);
        // an expired permit
        op = _orderPermit(keccak256("late"), recipient, 50e6);
        vm.warp(vm.getBlockTimestamp() + 1 hours + 1);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.PermitExpired.selector);
        redeemer.redeemFromAccount(50e6, none, 0, 0, op);
    }

    function test_redeemFromAccount_legRules() public {
        nvda.mint(recipient, 1e18);
        spy.mint(recipient, 1e18);
        vm.startPrank(recipient);
        nvda.approve(address(redeemer), type(uint256).max);
        spy.approve(address(redeemer), type(uint256).max);
        vm.stopPrank();
        ICardRedeemer.SellLeg[] memory two = new ICardRedeemer.SellLeg[](2);
        two[0] = ICardRedeemer.SellLeg({token: address(nvda), raw: 0.1e18, poolId: nvdaPool});
        two[1] = ICardRedeemer.SellLeg({token: address(spy), raw: 0.1e18, poolId: spyPool});
        // a fixed card amount sells from one leg only
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256("two"), recipient, 20e6);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.BadLegs.selector);
        redeemer.redeemFromAccount(20e6, two, 0.1e18, 0, op);
        ICardRedeemer.SellLeg[] memory one = new ICardRedeemer.SellLeg[](1);
        one[0] = two[0];
        op = _orderPermit(keccak256("zero card"), recipient, 0);
        vm.prank(recipient);
        vm.expectRevert(CardRedeemer.ZeroCard.selector);
        redeemer.redeemFromAccount(0, one, 0.1e18, 0, op);
        // two legs, spend everything: both are sold
        op = _orderPermit(keccak256("both"), recipient, SPEND_ALL);
        vm.prank(recipient);
        redeemer.redeemFromAccount(SPEND_ALL, two, 1, 0, op);
        assertEq(nvda.balanceOf(address(redeemer)) + spy.balanceOf(address(redeemer)), 0);
        (,,, uint256 held,,) = redeemer.orders(1);
        assertGt(held, 0);
    }

    function test_queue_executeAndCancelRefusedOnceEnded() public {
        nvda.mint(recipient, 3e18);
        ICardRedeemer.SellLeg[] memory legs = new ICardRedeemer.SellLeg[](1);
        legs[0] = ICardRedeemer.SellLeg({token: address(nvda), raw: 3e18, poolId: nvdaPool});
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256("big2"), recipient, SPEND_ALL);
        vm.startPrank(recipient);
        nvda.approve(address(redeemer), 3e18);
        redeemer.redeemFromAccount(SPEND_ALL, legs, 500e6, 0, op);
        redeemer.cancelQueued(1);
        vm.stopPrank();
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, SPEND_ALL);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongQueueState.selector, CardRedeemer.QueueState.CANCELLED));
        redeemer.execute(1, fresh);
        vm.prank(recipient);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongQueueState.selector, CardRedeemer.QueueState.CANCELLED));
        redeemer.cancelQueued(1);
        // an order that does not exist cannot be fulfilled
        vm.prank(operator);
        vm.expectPartialRevert(CardRedeemer.WrongOrderState.selector);
        redeemer.fulfil(99, bytes32(0));
    }

    // ================================================================= helpers

    function _gift(uint256 raw) internal returns (uint256) {
        return _createStockGift(_params(claimKey), _legs1(address(nvda), raw), raw * 180 / 1e12);
    }

    function _spend(uint256 id, uint256 card, uint256 limit) internal view returns (GiftEscrow.ClaimArgs memory a) {
        a = _keepArgs(id, recipient);
        a.cardUsdg = card;
        a.orderHash = keccak256(abi.encode("order", id));
        a.sellOrder = new uint256[](1);
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = nvdaPool;
        a.sellLimit = limit;
        a.fallbackKeep = true;
    }

    function _claim(GiftEscrow.ClaimArgs memory a) internal {
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, a.cardUsdg);
        bytes memory sig = _claimSig(a, claimPk);
        escrow.claim(a, sig, "", op);
    }

    /// @dev Each way the card leg can fail.
    function _breakCardLeg(uint256 reason, GiftEscrow.ClaimArgs memory a, ICardRedeemer.OrderPermit memory op)
        internal
    {
        if (reason == 0) {
            nvda.setOraclePaused(true); // router guard 3
        } else if (reason == 1) {
            seqFeed.set(1, 0, vm.getBlockTimestamp()); // router guard 2
        } else if (reason == 2) {
            nvdaFeed.set(180e8, 1, 1); // router guard 5: STALE
        } else if (reason == 3) {
            nvdaFeed.set(200e8, vm.getBlockTimestamp(), vm.getBlockTimestamp()); // band, and the value estimate
        } else if (reason == 4) {
            a.sellLimit = 1000e6; // the sale raises less than the recipient's own limit
        } else if (reason == 5) {
            vm.prank(guardian);
            redeemer.pause(); // new orders paused
        } else if (reason == 6) {
            op.signature = _sign(0xBAD, redeemer.orderPermitDigest(op)); // OrderPermit from the wrong signer
        } else if (reason == 7) {
            nvda.updateMultiplier(1.01e18, vm.getBlockTimestamp()); // multiplier window
        } else {
            nvdaFeed.setBroken(true); // the feed cannot be read
        }
    }

    // ================================================================= S-034: USDG above instantCapUsdg waits too

    function _usdgRedeem(uint256 card, uint256 usdgIn, bytes32 h) internal {
        ICardRedeemer.OrderPermit memory op = _orderPermit(h, recipient, card);
        vm.prank(recipient);
        redeemer.redeemFromAccount(card, new ICardRedeemer.SellLeg[](0), 0, usdgIn, op);
    }

    function _fundRecipient(uint256 amount) internal {
        usdg.mint(recipient, amount);
        vm.prank(recipient);
        usdg.approve(address(redeemer), type(uint256).max);
    }

    function test_s034_usdgAboveCap_queued_thenExecutedWithFreshPermit() public {
        _fundRecipient(1000e6);
        uint256 before = usdg.balanceOf(recipient);
        _usdgRedeem(300e6, 0, keccak256("usdg big"));
        // no order yet: the USDG waits in the queue, its fee fixed now
        assertEq(redeemer.nextOrderId(), 1);
        (CardRedeemer.Queued memory q, ICardRedeemer.SellLeg[] memory legs) = redeemer.queued(1);
        assertEq(uint8(q.state), uint8(CardRedeemer.QueueState.QUEUED));
        assertEq(legs.length, 0);
        assertEq(q.usdgHeld - q.fee, 300e6);
        assertEq(before - usdg.balanceOf(recipient), q.usdgHeld);
        assertEq(redeemer.queuedUsdgTotal(), q.usdgHeld);
        assertEq(q.releaseAt, vm.getBlockTimestamp() + redeemer.queueDelay());
        // not before the queue delay
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, 300e6);
        vm.warp(q.releaseAt - 1);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.execute(1, fresh);
        // after it, with a fresh OrderPermit for this queue only (screening again), anyone executes
        vm.warp(q.releaseAt);
        fresh = _orderPermit(redeemer.executeOrderHash(1), recipient, 300e6);
        vm.prank(stranger);
        redeemer.execute(1, fresh);
        (,,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(held, q.usdgHeld);
        assertEq(fee, q.fee);
        assertEq(redeemer.queuedUsdgTotal(), 0);
        assertEq(redeemer.pendingUsdgTotal(), held);
        vm.prank(recipient);
        vm.expectRevert(abi.encodeWithSelector(CardRedeemer.WrongQueueState.selector, CardRedeemer.QueueState.EXECUTED));
        redeemer.cancelQueued(1);
    }

    function test_s034_usdgQueued_cancelAnyTime_evenPaused_allBack() public {
        _fundRecipient(1000e6);
        uint256 before = usdg.balanceOf(recipient);
        _usdgRedeem(SPEND_ALL, 400e6, keccak256("usdg all"));
        vm.prank(guardian);
        redeemer.pause();
        vm.prank(stranger);
        vm.expectRevert(CardRedeemer.NotRecipient.selector);
        redeemer.cancelQueued(1);
        vm.prank(recipient);
        redeemer.cancelQueued(1);
        assertEq(usdg.balanceOf(recipient), before);
        assertEq(redeemer.queuedUsdgTotal(), 0);
        assertEq(usdg.balanceOf(address(redeemer)), 0);
    }

    function test_s034_usdgAtOrBelowCap_stillInstant() public {
        _fundRecipient(1000e6);
        _usdgRedeem(250e6, 0, keccak256("at cap"));
        (,,, uint256 held, uint256 fee,) = redeemer.orders(1);
        assertEq(held - fee, 250e6);
        assertEq(redeemer.nextQueueId(), 1);
    }

    function testFuzz_s034_usdg_capDecidesQueueOrOrder(uint256 card) public {
        card = bound(card, 1e6, 900e6);
        _fundRecipient(1000e6);
        _usdgRedeem(card, 0, keccak256(abi.encode("fuzz", card)));
        bool queued = redeemer.nextQueueId() == 2;
        assertEq(queued, card > redeemer.instantCapUsdg());
        assertEq(redeemer.nextOrderId() == 2, !queued);
        // the redeemer holds exactly what open orders and queued conversions need
        assertEq(usdg.balanceOf(address(redeemer)), redeemer.pendingUsdgTotal() + redeemer.queuedUsdgTotal());
    }

    function testFuzz_s034_usdgSpendAll_capOnTheCardNotTheFee(uint256 usdgIn) public {
        usdgIn = bound(usdgIn, 2e6, 900e6);
        _fundRecipient(1000e6);
        _usdgRedeem(SPEND_ALL, usdgIn, keccak256(abi.encode("fuzz all", usdgIn)));
        uint256 fee = usdgIn * fees.cardFeeBps(usdgIn) / 10_000;
        assertEq(redeemer.nextQueueId() == 2, usdgIn - fee > redeemer.instantCapUsdg());
        assertEq(usdg.balanceOf(address(redeemer)), redeemer.pendingUsdgTotal() + redeemer.queuedUsdgTotal());
    }
}
