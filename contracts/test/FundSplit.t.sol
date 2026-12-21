// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {FundSplit} from "../script/FundSplit.s.sol";

contract FundSplitTest is Test {
    FundSplit s;
    address[] roles;
    uint256[] targets;

    function setUp() public {
        s = new FundSplit();
        roles.push(makeAddr("a"));
        roles.push(makeAddr("b"));
        targets.push(0.005 ether);
        targets.push(0.001 ether);
        vm.deal(roles[1], 0.0004 ether);
    }

    function test_refusesAnyChainButTestnet() public {
        vm.chainId(4663);
        vm.expectRevert(abi.encodeWithSelector(FundSplit.NotTestnet.selector, 4663));
        s.run(roles, targets, 0.02 ether);
    }

    function test_plan_topsUpEachRoleToItsOwnTarget() public view {
        (uint256[] memory sends, uint256 total) = s.plan(roles, targets);
        assertEq(sends[0], 0.005 ether);
        assertEq(sends[1], 0.0006 ether);
        assertEq(total, 0.0056 ether);
    }

    function test_plan_secondRunSendsNothing() public {
        vm.deal(roles[0], 0.005 ether);
        vm.deal(roles[1], 1 ether);
        (, uint256 total) = s.plan(roles, targets);
        assertEq(total, 0);
    }

    function test_plan_refusesMismatchedLists() public {
        targets.pop();
        vm.expectRevert(FundSplit.LengthMismatch.selector);
        s.plan(roles, targets);
    }

    function test_refusesBelowKeep() public {
        vm.chainId(46630);
        vm.deal(address(this), 0.025 ether);
        vm.expectRevert(abi.encodeWithSelector(FundSplit.DeployerTooLow.selector, 0.025 ether, 0.0256 ether));
        s.run(roles, targets, 0.02 ether);
    }
}
