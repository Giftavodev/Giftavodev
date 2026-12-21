// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {DeploySettings} from "../script/DeploySettings.sol";

/// @notice The 48 h timelock at its exact spec value, by clock jump (SPEC_NOTES N-009 line 3): a registry change
///         scheduled by the admin multisig runs at exactly 48 h and not a second before; nobody can skip the wait.
contract SpecTimelockTest is Test {
    TimelockController internal timelock;
    CanonicalStockRegistry internal registry;
    address internal admin = makeAddr("admin multisig");
    address internal newGuardian = makeAddr("new guardian");

    function setUp() public {
        address[] memory a = new address[](1);
        a[0] = admin;
        timelock = new TimelockController(DeploySettings.mainnet().timelock, a, a, address(0));
        address[] memory g = new address[](1);
        g[0] = makeAddr("guardian");
        registry = new CanonicalStockRegistry(address(timelock), makeAddr("usdg"), makeAddr("v3 factory"), g);
    }

    function test_spec_timelock48h_boundary() public {
        assertEq(timelock.getMinDelay(), 48 hours);
        bytes memory call = abi.encodeCall(CanonicalStockRegistry.setGuardian, (newGuardian, true));

        // a shorter delay is refused
        vm.prank(admin);
        vm.expectRevert();
        timelock.schedule(address(registry), 0, call, bytes32(0), bytes32(0), 48 hours - 1);

        vm.prank(admin);
        timelock.schedule(address(registry), 0, call, bytes32(0), bytes32(0), 48 hours);
        uint256 t0 = vm.getBlockTimestamp();

        // the admin cannot bypass the timelock
        vm.prank(admin);
        vm.expectRevert(CanonicalStockRegistry.NotTimelock.selector);
        registry.setGuardian(newGuardian, true);

        vm.warp(t0 + 48 hours - 1);
        vm.prank(admin);
        vm.expectRevert();
        timelock.execute(address(registry), 0, call, bytes32(0), bytes32(0));

        vm.warp(t0 + 48 hours);
        vm.prank(admin);
        timelock.execute(address(registry), 0, call, bytes32(0), bytes32(0));
        assertTrue(registry.isGuardian(newGuardian));
    }
}
