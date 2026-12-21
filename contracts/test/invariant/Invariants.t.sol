// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "../Base.t.sol";
import {GiftEscrow} from "../../src/GiftEscrow.sol";
import {IGiftEscrow} from "../../src/interfaces/IGiftEscrow.sol";
import {CardRedeemer} from "../../src/CardRedeemer.sol";
import {ICardRedeemer} from "../../src/interfaces/ICardRedeemer.sol";
import {GroupGift} from "../../src/GroupGift.sol";
import {RecurringGift} from "../../src/RecurringGift.sol";
import {FeeSchedule} from "../../src/FeeSchedule.sol";
import {ICanonicalStockRegistry} from "../../src/interfaces/ICanonicalStockRegistry.sol";
import {EntryPermits} from "../../src/libraries/EntryPermits.sol";
import {SpecConstants} from "../../src/libraries/SpecConstants.sol";
import {MockStockToken} from "../mocks/MockStockToken.sol";
import {LoggedStockToken, LoggedUSDG, Flow} from "../mocks/Logged.sol";

/// @notice Backend section 11, invariants 1 to 4 and 6 to 12. The fuzzer calls the `h_*` actions below in random order
///         with random inputs, as every role: senders, recipients, contributors, the operator, guardians, the timelock and
///         strangers. It changes the mock ERC-8056 multiplier at will (`h_multiplier`). After every call each
///         `invariant_*` function is checked. Invariant 5 (everything broken) is its own suite: InvariantsBroken.t.sol.
contract InvariantsTest is StdInvariant, Base {
    uint256 internal constant SPEND_ALL = type(uint256).max;
    uint256 internal constant ALICE_PK = 0xA1;
    uint256 internal constant BOB_PK = 0xB0;
    uint256 internal constant CAROL_PK = 0xCA;
    uint256 internal constant FULFIL_CAP = 1500e6;

    address internal recipient2 = makeAddr("recipient-2");
    address[3] internal people;
    uint256[3] internal peoplePk;
    address internal vault = makeAddr("vault");

    // ---------------------------------------------------------------- ghosts
    string[] internal failures;
    uint256[] internal gifts;
    mapping(uint256 => IGiftEscrow.State) internal lastState;
    mapping(uint256 => uint256) internal exits;
    mapping(uint256 => uint256[]) internal rawAtOpen;
    mapping(uint256 => CardRedeemer.OrderState) internal lastOrder;
    mapping(uint256 => CardRedeemer.QueueState) internal lastQueue;
    uint256[] internal fulfilT;
    uint256[] internal fulfilAmt;
    uint256[] internal pots;
    mapping(uint256 => mapping(address => mapping(uint256 => uint256))) internal pulled; // pot => who => leg => raw
    uint256[] internal plans;
    mapping(uint256 => mapping(uint256 => uint256)) internal planSucc;
    mapping(uint256 => mapping(uint256 => bool)) internal planFail;
    uint256 internal orderNonce;

    function setUp() public override {
        super.setUp();
        // swap in the logging token code, keeping each token's storage and owner
        vm.etch(address(nvda), address(new LoggedStockToken()).code);
        vm.etch(address(spy), address(new LoggedStockToken()).code);
        vm.etch(address(usdg), address(new LoggedUSDG()).code);
        address[4] memory holders = [address(escrow), address(redeemer), address(group), address(recurring)];
        for (uint256 i; i < 4; ++i) {
            LoggedStockToken(address(nvda)).watch(holders[i]);
            LoggedStockToken(address(spy)).watch(holders[i]);
            LoggedUSDG(address(usdg)).watch(holders[i]);
        }

        peoplePk = [ALICE_PK, BOB_PK, CAROL_PK];
        for (uint256 i; i < 3; ++i) {
            people[i] = vm.addr(peoplePk[i]);
            usdg.mint(people[i], 100_000e6);
            vm.prank(people[i]);
            usdg.approve(permit2, type(uint256).max);
        }
        vm.prank(sender);
        IAllowanceTransfer(permit2).approve(address(usdg), address(recurring), type(uint160).max, type(uint48).max);
        vm.prank(timelock);
        redeemer.setSettings(orderSigner, operator, settlement, 250e6, FULFIL_CAP);

        bytes4[] memory s = new bytes4[](28);
        s[0] = this.h_createStock.selector;
        s[1] = this.h_createUsdg.selector;
        s[2] = this.h_executeBuy.selector;
        s[3] = this.h_claimKeep.selector;
        s[4] = this.h_claimSpend.selector;
        s[5] = this.h_cancel.selector;
        s[6] = this.h_refundExpired.selector;
        s[7] = this.h_extend.selector;
        s[8] = this.h_warp.selector;
        s[9] = this.h_multiplier.selector;
        s[10] = this.h_admin.selector;
        s[11] = this.h_fulfil.selector;
        s[12] = this.h_reject.selector;
        s[13] = this.h_refundOrder.selector;
        s[14] = this.h_cancelQueued.selector;
        s[15] = this.h_executeQueued.selector;
        s[16] = this.h_distribute.selector;
        s[17] = this.h_createPot.selector;
        s[18] = this.h_contribute.selector;
        s[19] = this.h_withdrawContribution.selector;
        s[20] = this.h_finalize.selector;
        s[21] = this.h_pullReturned.selector;
        s[22] = this.h_createPlan.selector;
        s[23] = this.h_run.selector;
        s[24] = this.h_toggleSenderFunds.selector;
        s[25] = this.h_strangerTries.selector;
        s[26] = this.h_redeemUsdg.selector;
        s[27] = this.h_guardedWithOtherKey.selector;
        targetSelector(FuzzSelector({addr: address(this), selectors: s}));
        targetContract(address(this));
    }

    // ================================================================= invariants

    function invariant_00_noFailures() public view {
        if (failures.length > 0) {
            revert(failures[0]);
        }
    }

    /// 1. The escrow holds at least the raw of OPEN gifts per token, and the USDG of PENDING_BUY gifts.
    function invariant_01_escrowSolvent() public view {
        uint256 openNvda;
        uint256 openSpy;
        uint256 pending;
        for (uint256 i; i < gifts.length; ++i) {
            IGiftEscrow.State s = escrow.giftState(gifts[i]);
            if (s == IGiftEscrow.State.OPEN) {
                IGiftEscrow.Leg[] memory legs = escrow.giftLegs(gifts[i]);
                for (uint256 j; j < legs.length; ++j) {
                    if (legs[j].token == address(nvda)) openNvda += legs[j].raw;
                    else openSpy += legs[j].raw;
                }
            } else if (s == IGiftEscrow.State.PENDING_BUY) {
                pending += escrow.gift(gifts[i]).pendingUsdg;
            }
        }
        assertGe(nvda.balanceOf(address(escrow)), openNvda, "inv1 nvda");
        assertGe(spy.balanceOf(address(escrow)), openSpy, "inv1 spy");
        assertGe(usdg.balanceOf(address(escrow)), pending, "inv1 usdg");
        assertEq(escrow.openRaw(address(nvda)), openNvda, "inv1 openRaw nvda");
        assertEq(escrow.pendingUsdgTotal(), pending, "inv1 pending total");
    }

    /// 2. A gift leaves OPEN exactly once, to exactly one end state.
    function invariant_02_leavesOpenOnce() public view {
        for (uint256 i; i < gifts.length; ++i) {
            assertLe(exits[gifts[i]], 1, "inv2");
        }
    }

    /// 3 and 6. Gift legs only ever go to a recipient, the CardRedeemer, the sender or the source contract; and no
    ///          sequence of calls by any role moves gift money anywhere else.
    function invariant_03_06_onlyAllowedReceivers() public view {
        _checkFlows(LoggedStockToken(address(nvda)).flowCount(), address(nvda), true);
        _checkFlows(LoggedStockToken(address(spy)).flowCount(), address(spy), true);
        _checkFlows(LoggedUSDG(address(usdg)).flowCount(), address(usdg), false);
    }

    /// 4. A multiplier change never changes a stored raw amount (and the exits are checked as they happen).
    function invariant_04_rawNeverChanges() public view {
        for (uint256 i; i < gifts.length; ++i) {
            uint256[] storage want = rawAtOpen[gifts[i]];
            if (want.length == 0) continue;
            IGiftEscrow.Leg[] memory legs = escrow.giftLegs(gifts[i]);
            for (uint256 j; j < legs.length; ++j) {
                assertEq(legs[j].raw, want[j], "inv4");
            }
        }
    }

    /// 7. CardRedeemer: holds what PENDING orders and QUEUED requests need; each ends once; 24-hour volume within cap.
    function invariant_07_redeemer() public view {
        uint256 held;
        for (uint256 id = 1; id < redeemer.nextOrderId(); ++id) {
            (, CardRedeemer.OrderState st,, uint256 h,,) = redeemer.orders(id);
            if (st == CardRedeemer.OrderState.PENDING) held += h;
        }
        assertEq(redeemer.pendingUsdgTotal(), held, "inv7 total");
        uint256 qn;
        uint256 qs;
        uint256 qu; // USDG of queued conversions from USDG (S-034)
        for (uint256 id = 1; id < redeemer.nextQueueId(); ++id) {
            (CardRedeemer.Queued memory q, ICardRedeemer.SellLeg[] memory legs) = redeemer.queued(id);
            if (q.state != CardRedeemer.QueueState.QUEUED) continue;
            qu += q.usdgHeld;
            for (uint256 j; j < legs.length; ++j) {
                if (legs[j].token == address(nvda)) qn += legs[j].raw;
                else qs += legs[j].raw;
            }
        }
        assertEq(redeemer.queuedUsdgTotal(), qu, "inv7 queued usdg total");
        assertGe(usdg.balanceOf(address(redeemer)), held + qu, "inv7 usdg");
        assertGe(nvda.balanceOf(address(redeemer)), qn, "inv7 nvda");
        assertGe(spy.balanceOf(address(redeemer)), qs, "inv7 spy");
        for (uint256 i; i < fulfilT.length; ++i) {
            uint256 sum;
            for (uint256 j; j < fulfilT.length; ++j) {
                if (fulfilT[j] >= fulfilT[i] && fulfilT[j] < fulfilT[i] + 24 hours) sum += fulfilAmt[j];
            }
            assertLe(sum, FULFIL_CAP, "inv7 cap");
        }
    }

    /// 8 is checked on every distribute (h_distribute) to the unit; here: the splitter never keeps a balance after it.
    /// 9. The router holds no tokens and no allowances after every call.
    function invariant_09_routerEmpty() public view {
        assertEq(usdg.balanceOf(address(router)), 0, "inv9 usdg");
        assertEq(nvda.balanceOf(address(router)), 0, "inv9 nvda");
        assertEq(spy.balanceOf(address(router)), 0, "inv9 spy");
        address[3] memory spenders = [address(poolManager), address(uint160(uint256(nvdaPool))), address(uint160(uint256(spyPool)))];
        for (uint256 i; i < 3; ++i) {
            assertEq(usdg.allowance(address(router), spenders[i]), 0, "inv9 allowance");
            assertEq(nvda.allowance(address(router), spenders[i]), 0, "inv9 allowance");
            assertEq(spy.allowance(address(router), spenders[i]), 0, "inv9 allowance");
        }
    }

    /// 10. GroupGift: contributors' pulls sum to what came back; nobody takes more than pro-rata plus the dust.
    function invariant_10_potShares() public view {
        for (uint256 i; i < pots.length; ++i) {
            (GroupGift.Pot memory p,) = group.getPot(pots[i]);
            if (p.state != GroupGift.PotState.FINALIZED) continue;
            IGiftEscrow.State s = escrow.giftState(p.giftId);
            if (s != IGiftEscrow.State.CANCELLED && s != IGiftEscrow.State.REFUNDED) continue;
            IGiftEscrow.Leg[] memory legs = escrow.giftLegs(p.giftId);
            for (uint256 j; j < legs.length; ++j) {
                uint256 sum;
                for (uint256 k; k < 3; ++k) {
                    uint256 got = pulled[pots[i]][people[k]][j];
                    sum += got;
                    uint256 c = group.contribution(pots[i], people[k]);
                    assertLe(got, legs[j].raw * c / p.finalTotal + p.finalContributors, "inv10 part");
                }
                assertLe(sum, legs[j].raw, "inv10 sum");
                if (p.pulledCount == p.finalContributors) assertEq(sum, legs[j].raw, "inv10 all");
            }
        }
    }

    /// 11. RecurringGift: one success per period at most; pulled within the limit.
    function invariant_11_plans() public view {
        for (uint256 i; i < plans.length; ++i) {
            (RecurringGift.Plan memory p,) = recurring.getPlan(plans[i]);
            assertLe(p.pulled, p.totalLimit, "inv11 limit");
            for (uint256 k; k <= p.count; ++k) {
                assertLe(planSucc[plans[i]][k], 1, "inv11 once");
            }
        }
    }

    /// 12. Fees charged never exceed the hard-coded ceilings.
    function invariant_12_feeCeilings() public view {
        uint256[4] memory xs = [uint256(10e6), 24e6, 100e6, 1000e6];
        for (uint256 i; i < 4; ++i) {
            assertLe(fees.flatFee(sender, xs[i]), SpecConstants.FLAT_FEE_CEILING_USDG, "inv12 flat");
            assertLe(fees.spreadFee(sender, xs[i]), xs[i] * SpecConstants.SPREAD_CEILING_BPS / 10_000, "inv12 spread");
            assertLe(fees.cardFeeBps(xs[i]), SpecConstants.CARD_FEE_CEILING_BPS, "inv12 card");
        }
    }

    // ================================================================= gift actions

    function h_createStock(uint256 seed, uint256 usd) public track {
        _fresh();
        _funded();
        bool isNvda = seed % 2 == 0;
        MockStockToken t = isNvda ? nvda : spy;
        uint256 price = isNvda ? 180 : 700;
        usd = bound(usd, 10, 900);
        uint256 raw = usd * 1e18 / price + 1e12;
        t.mint(sender, raw);
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(t), raw), usd * 1e6 + 1e6);
        gifts.push(id);
    }

    function h_createUsdg(uint256 seed, uint256 usd, bool atOpen) public track {
        if (!atOpen) _fresh(); // "buy at the open" is also tried on whatever the feeds say
        _funded();
        usd = bound(usd, 10, 900);
        uint256 k = seed % 3;
        GiftEscrow.BuyLeg[] memory legs =
            _buyLegs1(k == 2 ? address(spy) : address(nvda), usd * 1e6, k == 0 ? nvdaPool : k == 1 ? nvdaV4Pool : spyPool);
        uint256 before = usdg.balanceOf(address(splitter));
        uint256 id = _createUsdgGift(_params(claimKey), legs, atOpen);
        gifts.push(id);
        uint256 charged = usdg.balanceOf(address(splitter)) - before;
        if (charged > SpecConstants.FLAT_FEE_CEILING_USDG + usd * 1e6 * SpecConstants.SPREAD_CEILING_BPS / 10_000) {
            failures.push("inv12: a gift was charged above the ceilings");
        }
    }

    function h_executeBuy(uint256 seed) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        vm.prank(stranger);
        try escrow.executeBuy(id) {} catch {}
    }

    function h_claimKeep(uint256 seed, bool second) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN || block.timestamp < g.notBefore || block.timestamp >= g.expiry) return;
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, second ? recipient2 : recipient);
        bytes memory sig = _claimSig(a, claimPk);
        vm.prank(stranger);
        try escrow.claim(a, sig, "", _noOrder()) {}
        catch {
            failures.push("inv4/5: claim (keep) reverted");
        }
    }

    function h_claimSpend(uint256 seed, uint256 card, bool second) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN || block.timestamp < g.notBefore || block.timestamp >= g.expiry) return;
        IGiftEscrow.Leg[] memory legs = escrow.giftLegs(id);
        address to = second ? recipient2 : recipient;
        GiftEscrow.ClaimArgs memory a = _keepArgs(id, to);
        a.cardUsdg = card % 3 == 0 ? SPEND_ALL : bound(card, 10e6, 400e6);
        a.orderHash = keccak256(abi.encode("inv-order", orderNonce++));
        a.sellOrder = new uint256[](1);
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = legs[0].token == address(nvda) ? (card % 2 == 0 ? nvdaPool : nvdaV4Pool) : spyPool;
        a.sellLimit = a.cardUsdg == SPEND_ALL ? 0 : legs[0].raw;
        a.fallbackKeep = true;
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, to, a.cardUsdg);
        bytes memory sig = _claimSig(a, claimPk);
        vm.prank(stranger);
        try escrow.claim{gas: 20_000_000}(a, sig, "", op) {}
        catch {
            failures.push("claim with fallbackKeep reverted");
        }
    }

    function h_cancel(uint256 seed) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN && g.state != IGiftEscrow.State.PENDING_BUY) return;
        if (g.source == IGiftEscrow.Source.PLAN) return; // a plan's period gift has no cancel path of its own
        vm.prank(g.sender);
        try escrow.cancel(id) {}
        catch {
            failures.push("inv4/5: cancel by the sender reverted");
        }
    }

    function h_refundExpired(uint256 seed) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        if (g.state != IGiftEscrow.State.OPEN && g.state != IGiftEscrow.State.PENDING_BUY) return;
        if (block.timestamp < g.expiry) return;
        vm.prank(stranger);
        try escrow.refundExpired(id) {}
        catch {
            failures.push("inv4/5: refundExpired reverted");
        }
    }

    function h_extend(uint256 seed, uint256 by) public track {
        if (gifts.length == 0) return;
        uint256 id = gifts[seed % gifts.length];
        GiftEscrow.Gift memory g = escrow.gift(id);
        vm.prank(g.sender);
        try escrow.extend(id, uint64(g.expiry + bound(by, 1, 60 days))) {} catch {}
    }

    // ================================================================= world actions

    function h_warp(uint256 secs, bool refresh) public track {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 4 days));
        if (refresh) _fresh();
    }

    function _funded() internal {
        uint256 v = usdg.balanceOf(vault);
        if (v > 0) {
            vm.prank(vault);
            usdg.transfer(sender, v);
        }
    }

    /// @dev Fresh feed rounds at the fixed prices (the pools stay near them: deep liquidity, small trades).
    function _fresh() internal {
        uint256 t = vm.getBlockTimestamp();
        nvdaFeed.set(180e8, t, t);
        spyFeed.set(700e8, t, t);
        seqFeed.set(0, 1_700_000_000, t);
    }

    function h_multiplier(uint256 seed, uint256 m, uint256 shift) public track {
        MockStockToken t = seed % 2 == 0 ? nvda : spy;
        uint256 now_ = vm.getBlockTimestamp();
        uint256 at = now_ - 3 days + bound(shift, 0, 6 days);
        t.updateMultiplier(bound(m, 0.5e18, 3e18), at);
    }

    function h_admin(uint8 op, uint256 seed) public track {
        op = op % 14;
        MockStockToken t = seed % 2 == 0 ? nvda : spy;
        address[4] memory c = [address(escrow), address(redeemer), address(group), address(recurring)];
        if (op < 4) {
            vm.prank(guardian);
            (bool ok,) = c[op].call(abi.encodeWithSignature("pause()"));
            ok;
        } else if (op < 8) {
            vm.prank(timelock);
            (bool ok,) = c[op - 4].call(abi.encodeWithSignature("unpause()"));
            ok;
        } else if (op == 8) {
            vm.prank(guardian);
            try registry.buyPause(address(t)) {} catch {}
        } else if (op == 9) {
            vm.prank(timelock);
            registry.setStatus(address(t), ICanonicalStockRegistry.Status.ACTIVE);
        } else if (op == 10) {
            FeeSchedule.FlatTier[] memory f = new FeeSchedule.FlatTier[](2);
            f[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: bound(seed, 0, 3e6)});
            f[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: bound(seed >> 8, 0, 3e6)});
            FeeSchedule.CardTier[] memory ct = new FeeSchedule.CardTier[](1);
            ct[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: bound(seed >> 16, 0, 1200)});
            vm.prank(timelock);
            try fees.setFees(f, bound(seed >> 32, 0, 150), ct) {} catch {}
        } else if (op == 11) {
            t.setOraclePaused(!t.oraclePaused());
        } else if (op == 12) {
            vm.prank(timelock);
            redeemer.setSettings(orderSigner, operator, settlement, bound(seed, 0, 1000e6), FULFIL_CAP);
        } else {
            // a guardian and the timelock try every exit for themselves: none may move gift money to them
            _strangerExits(seed % 2 == 0 ? guardian : timelock, seed);
        }
    }

    function h_strangerTries(uint256 seed) public track {
        _strangerExits(stranger, seed);
    }

    function _strangerExits(address who, uint256 seed) internal {
        if (gifts.length > 0) {
            uint256 id = gifts[seed % gifts.length];
            vm.prank(who);
            try escrow.cancel(id) {} catch {}
            GiftEscrow.ClaimArgs memory a = _keepArgs(id, who);
            bytes memory bad = _claimSig(a, uint256(keccak256(abi.encode(who))));
            vm.prank(who);
            try escrow.claim(a, bad, "", _noOrder()) {} catch {}
        }
        if (redeemer.nextQueueId() > 1) {
            vm.prank(who);
            try redeemer.cancelQueued(1 + seed % (redeemer.nextQueueId() - 1)) {} catch {}
        }
        if (pots.length > 0) {
            vm.prank(who);
            try group.withdrawContribution(pots[seed % pots.length]) {} catch {}
            vm.prank(who);
            try group.pullReturned(pots[seed % pots.length]) {} catch {}
        }
        if (plans.length > 0) {
            vm.prank(who);
            try recurring.cancelPlan(plans[seed % plans.length]) {} catch {}
        }
    }

    // ================================================================= card actions

    function h_fulfil(uint256 seed) public track {
        uint256 n = redeemer.nextOrderId();
        if (n == 1) return;
        uint256 id = 1 + seed % (n - 1);
        (,,, uint256 held, uint256 fee,) = redeemer.orders(id);
        vm.prank(operator);
        try redeemer.fulfil(id, bytes32(seed)) {
            fulfilT.push(block.timestamp);
            fulfilAmt.push(held - fee);
        } catch {}
    }

    function h_reject(uint256 seed) public track {
        uint256 n = redeemer.nextOrderId();
        if (n == 1) return;
        vm.prank(operator);
        try redeemer.reject(1 + seed % (n - 1)) {} catch {}
    }

    function h_refundOrder(uint256 seed) public track {
        uint256 n = redeemer.nextOrderId();
        if (n == 1) return;
        uint256 id = 1 + seed % (n - 1);
        (, CardRedeemer.OrderState st, uint64 createdAt,,,) = redeemer.orders(id);
        if (st != CardRedeemer.OrderState.PENDING || block.timestamp < createdAt + redeemer.refundTimeout()) return;
        vm.prank(stranger);
        try redeemer.refund(id) {}
        catch {
            failures.push("inv5: order refund after the timeout reverted");
        }
    }

    function h_cancelQueued(uint256 seed) public track {
        uint256 n = redeemer.nextQueueId();
        if (n == 1) return;
        uint256 id = 1 + seed % (n - 1);
        (CardRedeemer.Queued memory q,) = redeemer.queued(id);
        if (q.state != CardRedeemer.QueueState.QUEUED) return;
        vm.prank(q.recipient);
        try redeemer.cancelQueued(id) {}
        catch {
            failures.push("inv5: cancelQueued by the recipient reverted");
        }
    }

    /// S-035: a gift that needs a guard names any key but the registry's guard signer: it must never be created.
    function h_guardedWithOtherKey(uint256 seed, address g) public track {
        if (g == guardSigner) g = sender;
        _fresh();
        _funded();
        uint256 raw = 2e18 + seed % 1e18;
        nvda.mint(sender, raw);
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.guard = g;
        IGiftEscrow.Leg[] memory legs = _legs1(address(nvda), raw);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 1000e6, true);
        vm.prank(sender);
        try escrow.createGift(p, legs, ep, permit, sig) returns (uint256 id) {
            gifts.push(id);
            failures.push("S-035: a guarded gift was created with a guard other than the guard signer");
        } catch {}
    }

    /// A holder converts USDG they already have (refunded USDG, F12): above instantCapUsdg it is queued (S-034).
    function h_redeemUsdg(uint256 seed, uint256 card, bool spendAll) public track {
        address who = seed % 2 == 0 ? recipient : recipient2;
        card = bound(card, 1e6, 900e6);
        uint256 gross = card * 2; // more than any fee needs
        usdg.mint(who, gross);
        ICardRedeemer.OrderPermit memory op =
            _orderPermit(keccak256(abi.encode("usdg", seed, card, redeemer.nextQueueId(), redeemer.nextOrderId())), who, spendAll ? SPEND_ALL : card);
        vm.startPrank(who);
        usdg.approve(address(redeemer), gross);
        try redeemer.redeemFromAccount(spendAll ? SPEND_ALL : card, new ICardRedeemer.SellLeg[](0), 0, card, op) {} catch {}
        usdg.approve(address(redeemer), 0);
        vm.stopPrank();
    }

    function h_executeQueued(uint256 seed) public track {
        uint256 n = redeemer.nextQueueId();
        if (n == 1) return;
        uint256 id = 1 + seed % (n - 1);
        (CardRedeemer.Queued memory q,) = redeemer.queued(id);
        if (q.state != CardRedeemer.QueueState.QUEUED) return;
        ICardRedeemer.OrderPermit memory op =
            _orderPermit(redeemer.executeOrderHash(id), q.recipient, q.cardUsdg);
        vm.prank(stranger);
        try redeemer.execute(id, op) {} catch {}
    }

    /// 8. FeeSplitter: outputs sum to the input and match 8000 / 1000 / 500 / 500 to the unit, dust to operations.
    function h_distribute(uint256 extra) public track {
        usdg.mint(address(splitter), bound(extra, 0, 1000e6));
        uint256 total = usdg.balanceOf(address(splitter));
        address[4] memory to = [operations, treasury, perksPool, address(burner)];
        uint256[4] memory before;
        for (uint256 i; i < 4; ++i) {
            before[i] = usdg.balanceOf(to[i]);
        }
        vm.prank(stranger);
        splitter.distribute();
        uint256 t = total * 1000 / 10_000;
        uint256 p = total * 500 / 10_000;
        if (
            usdg.balanceOf(treasury) - before[1] != t || usdg.balanceOf(perksPool) - before[2] != p
                || usdg.balanceOf(address(burner)) - before[3] != p
                || usdg.balanceOf(operations) - before[0] != total - t - 2 * p
                || usdg.balanceOf(address(splitter)) != 0
        ) failures.push("inv8: split not exact");
    }

    // ================================================================= pot actions

    function h_createPot(uint256 closeIn) public track {
        _fresh();
        GroupGift.TargetLeg[] memory t = new GroupGift.TargetLeg[](2);
        t[0] = GroupGift.TargetLeg({token: address(nvda), weightBps: 6000, poolId: nvdaPool});
        t[1] = GroupGift.TargetLeg({token: address(spy), weightBps: 4000, poolId: spyPool});
        address[] memory tokens = new address[](2);
        tokens[0] = address(nvda);
        tokens[1] = address(spy);
        uint256[] memory w = new uint256[](2);
        w[0] = 6000;
        w[1] = 4000;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(people[0], EntryPermits.legsHash(tokens, w), 1000e6, false, address(group));
        vm.prank(people[0]);
        uint256 id = group.createPot(
            GroupGift.PotParams({
                claimKey: claimKey,
                closeAt: uint64(block.timestamp + bound(closeIn, 1 hours, 10 days)),
                giftExpiry: 30 days,
                guard: address(0)
            }),
            t,
            ep
        );
        pots.push(id);
    }

    function h_contribute(uint256 seed, uint256 who, uint256 amount) public track {
        if (pots.length == 0) return;
        uint256 potId = pots[seed % pots.length];
        uint256 k = who % 3;
        amount = bound(amount, 5e6, 400e6);
        EntryPermits.EntryPermit memory ep =
            _entryPermit(people[k], keccak256(abi.encode(potId, amount)), amount, false, address(group));
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: address(usdg), amount: amount}),
            nonce: nonce++,
            deadline: block.timestamp + 1 hours
        });
        bytes memory sig = _plainPermitSig(peoplePk[k], permit, address(group));
        vm.prank(people[k]);
        group.contribute(potId, amount, ep, permit, sig);
    }

    function h_withdrawContribution(uint256 seed, uint256 who) public track {
        if (pots.length == 0) return;
        uint256 potId = pots[seed % pots.length];
        address p = people[who % 3];
        (GroupGift.Pot memory pot,) = group.getPot(potId);
        if (pot.state != GroupGift.PotState.OPEN || group.contribution(potId, p) == 0) return;
        vm.prank(p);
        try group.withdrawContribution(potId) {}
        catch {
            failures.push("inv5: withdrawContribution reverted");
        }
    }

    function h_finalize(uint256 seed) public track {
        if (pots.length == 0) return;
        if (seed % 2 == 0) _fresh();
        uint256 potId = pots[seed % pots.length];
        vm.prank(people[0]);
        try group.finalize(potId) returns (uint256 giftId) {
            gifts.push(giftId);
        } catch {}
    }

    function h_pullReturned(uint256 seed, uint256 who) public track {
        if (pots.length == 0) return;
        uint256 potId = pots[seed % pots.length];
        address p = people[who % 3];
        uint256 n0 = nvda.balanceOf(p);
        uint256 s0 = spy.balanceOf(p);
        vm.prank(p);
        try group.pullReturned(potId) {
            pulled[potId][p][0] += nvda.balanceOf(p) - n0;
            pulled[potId][p][1] += spy.balanceOf(p) - s0;
        } catch {}
    }

    // ================================================================= plan actions

    function h_createPlan(uint256 count, uint256 limitPeriods) public track {
        uint8 c = uint8(bound(count, 1, 6));
        uint256 per = 50e6 + 1.25e6;
        RecurringGift.RotationLeg[] memory r = new RecurringGift.RotationLeg[](2);
        r[0] = RecurringGift.RotationLeg({token: address(nvda), poolId: nvdaPool});
        r[1] = RecurringGift.RotationLeg({token: address(spy), poolId: spyPool});
        address[] memory tokens = new address[](2);
        tokens[0] = address(nvda);
        tokens[1] = address(spy);
        uint256[] memory amounts = new uint256[](2);
        amounts[0] = 50e6;
        amounts[1] = 50e6;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(sender, EntryPermits.legsHash(tokens, amounts), 50e6, false, address(recurring));
        vm.prank(sender);
        uint256 id = recurring.createPlan(
            RecurringGift.PlanParams({
                claimKey: claimKey,
                period: uint64(d.planPeriodMin),
                count: c,
                usdgPerPeriod: 50e6,
                totalLimit: per * bound(limitPeriods, 0, c) + 1,
                giftExpiry: 30 days,
                guard: address(0)
            }),
            r,
            ep
        );
        plans.push(id);
    }

    function h_run(uint256 seed, uint256 repeats) public track {
        if (plans.length == 0) return;
        uint256 planId = plans[seed % plans.length];
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        if (p.state != RecurringGift.PlanState.ACTIVE) return;
        if (seed % 2 == 0) _fresh();
        uint256 period = (block.timestamp - p.start) / p.period;
        repeats = bound(repeats, 1, 3); // repeating inside one period
        for (uint256 i; i < repeats; ++i) {
            EntryPermits.EntryPermit memory ep =
                _entryPermit(sender, keccak256(abi.encode(planId, period)), 50e6, false, address(recurring));
            uint256 next = escrow.nextGiftId();
            vm.prank(stranger);
            try recurring.run(planId, 0, ep) returns (bool ran) {
                if (ran) {
                    planSucc[planId][period] += 1;
                    if (escrow.nextGiftId() > next) gifts.push(next);
                } else {
                    planFail[planId][period] = true;
                }
            } catch {}
            (RecurringGift.Plan memory after_,) = recurring.getPlan(planId);
            if (after_.state == RecurringGift.PlanState.ENDED) {
                bool twoInARow = period > 0 && planFail[planId][period] && planFail[planId][period - 1]
                    && planSucc[planId][period - 1] == 0;
                if (!twoInARow) failures.push("inv11: a plan ended without two periods in a row without USDG");
                break;
            }
        }
    }

    /// The sender's USDG moves out and back, so pulls fail and succeed.
    function h_toggleSenderFunds() public track {
        uint256 b = usdg.balanceOf(sender);
        if (b > 0) {
            vm.prank(sender);
            usdg.transfer(vault, b);
        } else {
            uint256 v = usdg.balanceOf(vault);
            vm.prank(vault);
            usdg.transfer(sender, v);
        }
    }

    // ================================================================= tracking

    /// @dev After every action: state transitions (invariant 2), raw at open (invariant 4), orders and queue (7).
    modifier track() {
        _;
        for (uint256 i; i < gifts.length; ++i) {
            uint256 id = gifts[i];
            IGiftEscrow.State s = escrow.giftState(id);
            IGiftEscrow.State was = lastState[id];
            if (s == was) continue;
            bool wasLive = was == IGiftEscrow.State.NONE || was == IGiftEscrow.State.OPEN
                || was == IGiftEscrow.State.PENDING_BUY;
            if (!wasLive) failures.push("inv2: an ended gift changed state");
            if (s == IGiftEscrow.State.CLAIMED || s == IGiftEscrow.State.CANCELLED || s == IGiftEscrow.State.REFUNDED) {
                exits[id] += 1;
            }
            if (s == IGiftEscrow.State.OPEN) {
                IGiftEscrow.Leg[] memory legs = escrow.giftLegs(id);
                for (uint256 j; j < legs.length; ++j) {
                    rawAtOpen[id].push(legs[j].raw);
                }
            }
            lastState[id] = s;
        }
        for (uint256 id = 1; id < redeemer.nextOrderId(); ++id) {
            (, CardRedeemer.OrderState st,,,,) = redeemer.orders(id);
            if (st != lastOrder[id]) {
                if (lastOrder[id] != CardRedeemer.OrderState.NONE && lastOrder[id] != CardRedeemer.OrderState.PENDING) {
                    failures.push("inv7: an order ended twice");
                }
                lastOrder[id] = st;
            }
        }
        for (uint256 id = 1; id < redeemer.nextQueueId(); ++id) {
            (CardRedeemer.Queued memory q,) = redeemer.queued(id);
            if (q.state != lastQueue[id]) {
                if (lastQueue[id] != CardRedeemer.QueueState.NONE && lastQueue[id] != CardRedeemer.QueueState.QUEUED) {
                    failures.push("inv7: a queued request ended twice");
                }
                lastQueue[id] = q.state;
            }
        }
    }

    function _checkFlows(uint256 n, address token, bool stock) internal view {
        for (uint256 i; i < n; ++i) {
            Flow memory f = stock ? LoggedStockToken(token).flowAt(i) : LoggedUSDG(token).flowAt(i);
            assertTrue(_allowed(f.from, f.to, stock), "inv3/6: gift money went to a disallowed address");
        }
    }

    function _allowed(address from, address to, bool stock) internal view returns (bool) {
        bool isRecipient = to == recipient || to == recipient2;
        bool isPerson = to == people[0] || to == people[1] || to == people[2];
        if (from == address(escrow)) {
            if (stock) {
                return isRecipient || to == address(redeemer) || to == sender || to == address(group)
                    || to == address(recurring);
            }
            return to == address(router) || to == address(splitter) || to == sender;
        }
        if (from == address(redeemer)) {
            if (stock) return to == address(router) || isRecipient;
            return to == settlement || to == address(splitter) || isRecipient || to == address(router);
        }
        if (from == address(group)) {
            if (stock) return to == address(escrow) || isPerson;
            return to == address(router) || to == address(splitter) || isPerson;
        }
        if (from == address(recurring)) {
            if (stock) return to == address(escrow) || to == sender;
            return to == address(router) || to == address(splitter);
        }
        return true;
    }

}
