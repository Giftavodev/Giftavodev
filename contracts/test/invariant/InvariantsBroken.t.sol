// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "../Base.t.sol";
import {ICanonicalStockRegistry} from "../../src/interfaces/ICanonicalStockRegistry.sol";
import {GiftEscrow} from "../../src/GiftEscrow.sol";
import {IGiftEscrow} from "../../src/interfaces/IGiftEscrow.sol";
import {CardRedeemer} from "../../src/CardRedeemer.sol";
import {ICardRedeemer} from "../../src/interfaces/ICardRedeemer.sol";
import {GroupGift} from "../../src/GroupGift.sol";
import {EntryPermits} from "../../src/libraries/EntryPermits.sol";
import {MockStockToken} from "../mocks/MockStockToken.sol";

/// @notice Backend section 11, invariant 5: with every pause flag set, every feed reverting and the SwapRouter
///         bricked, claim (keep), cancel, refundExpired, withdrawContribution, cancelQueued and refund still succeed.
///         The fuzzer also changes the multiplier at will and moves time.
contract InvariantsBrokenTest is StdInvariant, Base {
    uint256 internal constant SPEND_ALL = type(uint256).max;
    uint256 internal constant ALICE_PK = 0xA1;
    uint256 internal constant BOB_PK = 0xB0;
    address[2] internal people;
    uint256[] internal gifts;
    uint256[] internal pots;
    string[] internal failures;
    uint256 public exitsDone;

    function setUp() public override {
        super.setUp();
        people = [vm.addr(ALICE_PK), vm.addr(BOB_PK)];
        for (uint256 i; i < 2; ++i) {
            usdg.mint(people[i], 10_000e6);
            vm.prank(people[i]);
            usdg.approve(permit2, type(uint256).max);
        }

        // ---------------------------------------------------------- live state, while everything works
        for (uint256 i; i < 6; ++i) {
            MockStockToken t = i % 2 == 0 ? nvda : spy;
            gifts.push(_createStockGift(_params(claimKey), _legs1(address(t), (i + 1) * 0.1e18), 1000e6));
        }
        gifts.push(_createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 50e6, nvdaPool), true)); // PENDING_BUY
        gifts.push(_createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 80e6, nvdaV4Pool), false));
        for (uint256 i; i < 3; ++i) {
            pots.push(_pot());
            _contribute(pots[i], ALICE_PK, 40e6);
            _contribute(pots[i], BOB_PK, 25e6);
        }
        // a QUEUED card request (above the immediate-sale cap) and a PENDING order
        uint256 big = _createStockGift(_params(claimKey), _legs1(address(nvda), 2e18), 1000e6);
        uint256 small = _createStockGift(_params(claimKey), _legs1(address(nvda), 0.5e18), 1000e6);
        _spend(big);
        _spend(small);
        // a QUEUED conversion from USDG above the cap (S-034): its USDG goes back by cancelQueued in any state
        address holder = makeAddr("usdg holder");
        usdg.mint(holder, 400e6);
        vm.startPrank(holder);
        usdg.approve(address(redeemer), 400e6);
        redeemer.redeemFromAccount(
            300e6, new ICardRedeemer.SellLeg[](0), 0, 0, _orderPermit(keccak256("broken usdg queue"), holder, 300e6)
        );
        vm.stopPrank();
        require(redeemer.nextQueueId() == 3 && redeemer.nextOrderId() == 2, "setup: card state");

        // ---------------------------------------------------------- break everything
        vm.startPrank(guardian);
        escrow.pause();
        redeemer.pause();
        group.pause();
        recurring.pause();
        registry.buyPause(address(nvda));
        registry.buyPause(address(spy));
        vm.stopPrank();
        // the exchange calendar set to "always closed" (no open hour, plus a closure over the whole run): SPEC_NOTES N-010
        ICanonicalStockRegistry.Closure[] memory always = new ICanonicalStockRegistry.Closure[](1);
        always[0] = ICanonicalStockRegistry.Closure({start: 0, end: type(uint64).max});
        vm.startPrank(timelock);
        registry.setCalendar(address(nvda), 0, always);
        registry.setCalendar(address(spy), 0, always);
        vm.stopPrank();
        require(!registry.isOpen(address(nvda), block.timestamp), "setup: calendar closed");
        nvda.setOraclePaused(true);
        spy.setOraclePaused(true);
        nvdaFeed.setBroken(true);
        spyFeed.setBroken(true);
        seqFeed.setBroken(true);
        vm.etch(address(router), hex"60006000fd"); // every call to the router reverts

        bytes4[] memory s = new bytes4[](8);
        s[0] = this.h_claimKeep.selector;
        s[1] = this.h_cancel.selector;
        s[2] = this.h_refundExpired.selector;
        s[3] = this.h_withdrawContribution.selector;
        s[4] = this.h_cancelQueued.selector;
        s[5] = this.h_refundOrder.selector;
        s[6] = this.h_warp.selector;
        s[7] = this.h_multiplier.selector;
        targetSelector(FuzzSelector({addr: address(this), selectors: s}));
        targetContract(address(this));
    }

    function invariant_05_exitsAlwaysWork() public view {
        if (failures.length > 0) revert(failures[0]);
    }

    function invariant_05_stillBroken() public view {
        assertTrue(escrow.paused() && redeemer.paused() && group.paused() && recurring.paused());
        assertEq(address(router).code, hex"60006000fd");
        assertFalse(registry.isOpen(address(nvda), block.timestamp) || registry.isOpen(address(spy), block.timestamp));
    }

    // ================================================================= exits

    function h_claimKeep(uint256 seed, bool other) public {
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN || block.timestamp >= g.expiry) return;
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, other ? stranger : recipient);
        bytes memory sig = _claimSig(a, claimPk);
        try escrow.claim(a, sig, "", _noOrder()) {
            exitsDone++;
        } catch {
            failures.push("inv5: claim (keep) reverted");
        }
    }

    function h_cancel(uint256 seed) public {
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN && g.state != IGiftEscrow.State.PENDING_BUY) return;
        vm.prank(g.sender);
        try escrow.cancel(id) {
            exitsDone++;
        } catch {
            failures.push("inv5: cancel reverted");
        }
    }

    function h_refundExpired(uint256 seed) public {
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN && g.state != IGiftEscrow.State.PENDING_BUY) return;
        if (block.timestamp < g.expiry) return;
        vm.prank(stranger);
        try escrow.refundExpired(id) {
            exitsDone++;
        } catch {
            failures.push("inv5: refundExpired reverted");
        }
    }

    function h_withdrawContribution(uint256 seed, bool bob) public {
        uint256 potId = pots[seed % pots.length];
        address who = people[bob ? 1 : 0];
        if (group.contribution(potId, who) == 0) return;
        vm.prank(who);
        try group.withdrawContribution(potId) {
            exitsDone++;
        } catch {
            failures.push("inv5: withdrawContribution reverted");
        }
    }

    function h_cancelQueued(bool usdgQueue) public {
        uint256 id = usdgQueue ? 2 : 1;
        (CardRedeemer.Queued memory q,) = redeemer.queued(id);
        if (q.state != CardRedeemer.QueueState.QUEUED) return;
        uint256 before = usdg.balanceOf(q.recipient);
        vm.prank(q.recipient);
        try redeemer.cancelQueued(id) {
            exitsDone++;
            if (usdg.balanceOf(q.recipient) - before != q.usdgHeld) failures.push("inv5: queued USDG not all returned");
        } catch {
            failures.push("inv5: cancelQueued reverted");
        }
    }

    function h_refundOrder() public {
        (, CardRedeemer.OrderState st, uint64 createdAt,,,) = redeemer.orders(1);
        if (st != CardRedeemer.OrderState.PENDING || block.timestamp < createdAt + redeemer.refundTimeout()) return;
        vm.prank(stranger);
        try redeemer.refund(1) {
            exitsDone++;
        } catch {
            failures.push("inv5: order refund reverted");
        }
    }

    function h_warp(uint256 secs) public {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 20 days));
    }

    function h_multiplier(uint256 seed, uint256 m, uint256 shift) public {
        MockStockToken t = seed % 2 == 0 ? nvda : spy;
        t.updateMultiplier(bound(m, 0.5e18, 3e18), vm.getBlockTimestamp() - 3 days + bound(shift, 0, 6 days));
    }

    // ================================================================= setup helpers

    function _spend(uint256 id) internal {
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, recipient);
        a.cardUsdg = SPEND_ALL;
        a.orderHash = keccak256(abi.encode("broken", id));
        a.sellOrder = new uint256[](1);
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = nvdaPool;
        a.fallbackKeep = false;
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, recipient, SPEND_ALL);
        bytes memory sig = _claimSig(a, claimPk);
        escrow.claim(a, sig, "", op);
    }

    function _pot() internal returns (uint256) {
        GroupGift.TargetLeg[] memory t = new GroupGift.TargetLeg[](1);
        t[0] = GroupGift.TargetLeg({token: address(nvda), weightBps: 10_000, poolId: nvdaPool});
        address[] memory tokens = new address[](1);
        tokens[0] = address(nvda);
        uint256[] memory w = new uint256[](1);
        w[0] = 10_000;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(people[0], EntryPermits.legsHash(tokens, w), 1000e6, false, address(group));
        vm.prank(people[0]);
        return group.createPot(
            GroupGift.PotParams({
                claimKey: claimKey,
                closeAt: uint64(block.timestamp + 3 days),
                giftExpiry: 30 days,
                guard: address(0)
            }),
            t,
            ep
        );
    }

    function _contribute(uint256 potId, uint256 pk, uint256 amount) internal {
        address who = vm.addr(pk);
        EntryPermits.EntryPermit memory ep =
            _entryPermit(who, keccak256(abi.encode(potId, amount)), amount, false, address(group));
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: address(usdg), amount: amount}),
            nonce: nonce++,
            deadline: block.timestamp + 1 hours
        });
        bytes memory sig = _plainPermitSig(pk, permit, address(group));
        vm.prank(who);
        group.contribute(potId, amount, ep, permit, sig);
    }
}
