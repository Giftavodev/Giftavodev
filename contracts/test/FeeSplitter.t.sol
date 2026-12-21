// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {FeeSplitter} from "../src/FeeSplitter.sol";
import {MockUSDG} from "./mocks/MockUSDG.sol";

/// @notice Backend 3.7: the splitter on its own. Every constructor refusal, distribute with nothing held, the exact
///         split with dust to operations, and that anyone may call distribute.
contract FeeSplitterTest is Test {
    MockUSDG internal usdg;
    address internal constant OPS = address(0xA1);
    address internal constant TREASURY = address(0xA2);
    address internal constant PERKS = address(0xA3);
    address internal constant BURNER = address(0xA4);
    FeeSplitter internal s;

    function setUp() public {
        usdg = new MockUSDG();
        s = new FeeSplitter(IERC20(address(usdg)), OPS, TREASURY, PERKS, BURNER);
    }

    function _make(address u, address o, address t, address p, address b) internal returns (FeeSplitter) {
        return new FeeSplitter(IERC20(u), o, t, p, b);
    }

    function test_constructor_refusesEachZeroAddress() public {
        address u = address(usdg);
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        _make(address(0), OPS, TREASURY, PERKS, BURNER);
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        _make(u, address(0), TREASURY, PERKS, BURNER);
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        _make(u, OPS, address(0), PERKS, BURNER);
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        _make(u, OPS, TREASURY, address(0), BURNER);
        vm.expectRevert(FeeSplitter.ZeroAddress.selector);
        _make(u, OPS, TREASURY, PERKS, address(0));
    }

    function test_constructor_keepsTheFourDestinations() public view {
        assertEq(address(s.usdg()), address(usdg));
        assertEq(s.operations(), OPS);
        assertEq(s.treasury(), TREASURY);
        assertEq(s.perksPool(), PERKS);
        assertEq(s.burner(), BURNER);
    }

    function test_distribute_nothingHeld_returnsZeroAndMovesNothing() public {
        vm.recordLogs();
        assertEq(s.distribute(), 0);
        assertEq(vm.getRecordedLogs().length, 0); // no Distributed event, no transfer
        assertEq(usdg.balanceOf(OPS), 0);
    }

    function test_distribute_splits8000_1000_500_500_anyoneMayCall() public {
        usdg.mint(address(s), 1_000_003); // 3 units of dust
        vm.expectEmit(address(s));
        emit FeeSplitter.Distributed(1_000_003, 800_003, 100_000, 50_000, 50_000);
        vm.prank(address(0xBEEF));
        assertEq(s.distribute(), 1_000_003);
        assertEq(usdg.balanceOf(OPS), 800_003); // dust to operations
        assertEq(usdg.balanceOf(TREASURY), 100_000);
        assertEq(usdg.balanceOf(PERKS), 50_000);
        assertEq(usdg.balanceOf(BURNER), 50_000);
        assertEq(usdg.balanceOf(address(s)), 0);
        assertEq(s.distribute(), 0); // a second call finds nothing
    }

    function testFuzz_split_sumsExactly(uint256 total) public view {
        total = bound(total, 0, type(uint128).max);
        (uint256 o, uint256 t, uint256 p, uint256 b) = s.split(total);
        assertEq(o + t + p + b, total);
        assertEq(t, total / 10);
        assertEq(p, total / 20);
        assertEq(b, total / 20);
        assertGe(o, total * 8 / 10);
    }
}
