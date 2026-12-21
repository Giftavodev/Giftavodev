// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {DeploySettings} from "../script/DeploySettings.sol";
import {SpecConstants} from "../src/libraries/SpecConstants.sol";
import {PaymasterCore} from "../script/PaymasterCore.sol";

/// @dev External wrapper so reverts from the internal library can be caught.
contract SettingsHarness {
    function check(uint256 chainId, DeploySettings.Delays memory d, uint256 confirm) external pure {
        DeploySettings.check(chainId, d, confirm);
    }

    function forChain(uint256 chainId) external pure returns (DeploySettings.Delays memory) {
        return DeploySettings.forChain(chainId);
    }

    function checkCalendar(uint256 chainId, uint256 openHours, uint256 closures) external pure {
        DeploySettings.checkCalendar(chainId, openHours, closures);
    }
}

/// @dev External wrapper for the paymaster deploy guard.
contract PaymasterGuardHarness is PaymasterCore {
    function check(uint256 chainId, uint256 confirm, uint256 deposit, address newOwner) external view {
        _checkPaymaster(chainId, confirm, deposit, newOwner);
    }
}

contract DeploySettingsTest is Test {
    using stdJson for string;

    SettingsHarness h = new SettingsHarness();

    // ---- the exchange calendar as a deploy setting (N-031)

    /// The mainnet constant is the very bitmap packages/config/calendar.ts generates (the file the mainnet script reads).
    function test_calendar_specConstantMatchesTheGeneratedFile() public view {
        string memory f = vm.readFile(string.concat(vm.projectRoot(), "/calendar/us-equities-24x5.json"));
        assertEq(vm.parseUint(f.readString(".openHours")), DeploySettings.SPEC_OPEN_HOURS);
        assertGt(f.readStringArray(".closureStarts").length, 0);
    }

    function test_calendar_mainnetTakesOnlyTheSpecCalendar() public {
        h.checkCalendar(4663, DeploySettings.SPEC_OPEN_HOURS, 11);
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.MainnetCalendarNotSpec.selector, "session hours"));
        h.checkCalendar(4663, DeploySettings.ALWAYS_OPEN, 11);
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.MainnetCalendarNotSpec.selector, "holidays"));
        h.checkCalendar(4663, DeploySettings.SPEC_OPEN_HOURS, 0);
    }

    function testFuzz_calendar_mainnetRefusesAnyOtherSession(uint256 openHours) public {
        vm.assume(openHours != DeploySettings.SPEC_OPEN_HOURS);
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.MainnetCalendarNotSpec.selector, "session hours"));
        h.checkCalendar(4663, openHours, 11);
    }

    function test_calendar_testChainsAlwaysOpen() public {
        assertEq(DeploySettings.ALWAYS_OPEN >> 168, 0); // exactly the 168 hours of a week
        for (uint256 hr; hr < 168; ++hr) assertEq((DeploySettings.ALWAYS_OPEN >> hr) & 1, 1);
        h.checkCalendar(46630, DeploySettings.ALWAYS_OPEN, 0);
        h.checkCalendar(31337, DeploySettings.ALWAYS_OPEN, 0);
        vm.expectRevert(DeploySettings.TestCalendarNotAlwaysOpen.selector);
        h.checkCalendar(46630, DeploySettings.SPEC_OPEN_HOURS, 11);
        vm.expectRevert(DeploySettings.TestCalendarNotAlwaysOpen.selector);
        h.checkCalendar(46630, DeploySettings.ALWAYS_OPEN, 1);
    }

    function test_mainnetAcceptsSpecValuesWhenConfirmed() public view {
        h.check(4663, DeploySettings.mainnet(), 4663);
    }

    function test_mainnetRefusesWithoutConfirm() public {
        vm.expectRevert(DeploySettings.MainnetNotConfirmed.selector);
        h.check(4663, DeploySettings.mainnet(), 0);
        vm.expectRevert(DeploySettings.MainnetNotConfirmed.selector);
        h.check(4663, DeploySettings.mainnet(), 46630);
    }

    function test_mainnetRefusesTestDelays() public {
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.MainnetDelayNotSpec.selector, "timelock", 0, 48 hours));
        h.check(4663, DeploySettings.testChain(), 4663);
    }

    /// Every single field moved by one second is refused on mainnet.
    function testFuzz_mainnetRefusesAnyChangedField(uint8 field, bool up) public {
        field = uint8(bound(field, 0, 12));
        DeploySettings.Delays memory d = DeploySettings.mainnet();
        uint256[13] memory v = [d.timelock, d.queuedConversion, d.orderRefundTimeout, d.noIssueWindow, d.sequencerGrace, d.multiplierWindow, d.maxHeldAge, d.executeBuyLimit, d.potVoid, d.giftExpiryMin, d.giftExpiryMax, d.extendLimit, d.planPeriodMin];
        v[field] = up ? v[field] + 1 : v[field] - 1;
        d = DeploySettings.Delays(v[0], v[1], v[2], v[3], v[4], v[5], v[6], v[7], v[8], v[9], v[10], v[11], v[12]);
        vm.expectPartialRevert(DeploySettings.MainnetDelayNotSpec.selector);
        h.check(4663, d, 4663);
    }

    function test_testChainsAcceptShortDelays() public view {
        h.check(46630, DeploySettings.testChain(), 0);
        h.check(31337, DeploySettings.testChain(), 0);
    }

    function test_unknownChainRefused() public {
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.WrongChain.selector, 1));
        h.check(1, DeploySettings.testChain(), 0);
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.WrongChain.selector, 1));
        h.forChain(1);
    }

    function test_specValues() public pure {
        DeploySettings.Delays memory d = DeploySettings.mainnet();
        assertEq(d.timelock, 172_800);
        assertEq(d.queuedConversion, 86_400);
        assertEq(d.orderRefundTimeout, 7_200);
        assertEq(d.noIssueWindow, 1_800);
        assertEq(d.sequencerGrace, 3_600);
        assertEq(d.multiplierWindow, 1_800);
        assertEq(d.maxHeldAge, 360_000);
        assertEq(d.executeBuyLimit, 432_000);
        assertEq(d.potVoid, 604_800);
        assertEq(d.giftExpiryMin, 604_800);
        assertEq(d.giftExpiryMax, 7_776_000);
        assertEq(d.extendLimit, 15_552_000);
        assertEq(d.planPeriodMin, 2_419_200);
    }

    /// The no-issue window sits inside the refund window, and the expiry range is ordered, on every chain.
    function test_delaysAreOrdered() public pure {
        DeploySettings.Delays[2] memory all = [DeploySettings.mainnet(), DeploySettings.testChain()];
        for (uint256 i; i < 2; i++) {
            assertLt(all[i].noIssueWindow, all[i].orderRefundTimeout);
            assertLt(all[i].giftExpiryMin, all[i].giftExpiryMax);
            assertLt(all[i].giftExpiryMax, all[i].extendLimit);
        }
    }

    /// N-009 line 1: linked delays keep the mainnet proportions on every preset; the HELD window sits above the mock
    /// feeds' liveMaxAge (4500 s) on test chains.
    function test_linkedDelaysKeepProportions() public pure {
        DeploySettings.Delays[3] memory all =
            [DeploySettings.mainnet(), DeploySettings.testChain(), DeploySettings.manualTest()];
        for (uint256 i; i < 3; i++) {
            assertEq(all[i].noIssueWindow * 4, all[i].orderRefundTimeout);
            assertEq(all[i].executeBuyLimit * 7, all[i].giftExpiryMin * 5);
            assertEq(all[i].giftExpiryMin * 90, all[i].giftExpiryMax * 7);
            assertEq(all[i].extendLimit, all[i].giftExpiryMax * 2);
        }
        assertGt(DeploySettings.testChain().maxHeldAge, 4500);
        assertGt(DeploySettings.manualTest().maxHeldAge, 4500);
    }

    /// N-009 line 2: the manual preset gives a person at least two minutes for every delay but the timelock.
    function test_manualPresetIsMinutes() public pure {
        DeploySettings.Delays memory d = DeploySettings.manualTest();
        uint256[12] memory v = [
            d.queuedConversion, d.orderRefundTimeout, d.noIssueWindow, d.sequencerGrace, d.multiplierWindow,
            d.maxHeldAge, d.executeBuyLimit, d.potVoid, d.giftExpiryMin, d.giftExpiryMax, d.extendLimit, d.planPeriodMin
        ];
        for (uint256 i; i < v.length; i++) {
            assertGe(v[i], 2 minutes);
        }
    }

    function test_feeSplitSumsToWhole() public pure {
        assertEq(
            SpecConstants.SPLIT_OPERATIONS_BPS + SpecConstants.SPLIT_TREASURY_BPS + SpecConstants.SPLIT_PERKS_BPS
                + SpecConstants.SPLIT_BURNER_BPS,
            SpecConstants.BPS
        );
        assertEq(SpecConstants.FLAT_FEE_CEILING_USDG, 2e6);
        assertEq(SpecConstants.SPREAD_CEILING_BPS, 100);
        assertEq(SpecConstants.CARD_FEE_CEILING_BPS, 800);
    }

    // ---- the paymaster deploy: the same mainnet guard as the core deploy
    PaymasterGuardHarness pmh = new PaymasterGuardHarness();

    function test_paymaster_mainnetNeedsConfirmADepositAndTheMultisig() public {
        address ms = address(new SafeStandIn());
        pmh.check(4663, 4663, 0.002574 ether, ms);
        vm.expectRevert(DeploySettings.MainnetNotConfirmed.selector);
        pmh.check(4663, 0, 0.002574 ether, ms);
        vm.expectRevert(DeploySettings.MainnetNotConfirmed.selector);
        pmh.check(4663, 46630, 0.002574 ether, ms);
        vm.expectRevert(PaymasterCore.PaymasterDepositNotGiven.selector);
        pmh.check(4663, 4663, 0, ms);
        vm.expectRevert(PaymasterCore.PaymasterOwnerNotAMultisig.selector);
        pmh.check(4663, 4663, 0.002574 ether, address(0));
        vm.expectRevert(PaymasterCore.PaymasterOwnerNotAMultisig.selector);
        pmh.check(4663, 4663, 0.002574 ether, makeAddr("a plain wallet"));
    }

    function test_paymaster_testChainsAsBefore_unknownChainRefused() public {
        pmh.check(46630, 0, 0.003 ether, address(0));
        pmh.check(31337, 0, 0.003 ether, address(0));
        vm.expectRevert(abi.encodeWithSelector(DeploySettings.WrongChain.selector, 1));
        pmh.check(1, 4663, 1 ether, address(0));
    }
}

/// @dev Any contract stands in for the multisig in the guard test (the guard asks for code at the address).
contract SafeStandIn {}
