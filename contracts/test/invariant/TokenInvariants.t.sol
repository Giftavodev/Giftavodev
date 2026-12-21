// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {StdInvariant} from "forge-std/StdInvariant.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "../Base.t.sol";
import {GFTV} from "../../src/token/GFTV.sol";
import {PerksLock} from "../../src/token/PerksLock.sol";
import {Burner, IUniswapV3PoolBurn} from "../../src/token/Burner.sol";
import {V3LiquidityHelper} from "../utils/PoolHelpers.sol";

/// @notice Stateful invariants for the two token modules that hold value (audit 2026-12-13):
///   PerksLock holds exactly the sum of what is locked, and pays each holder back exactly their lock.
///   Burner: USDG leaves it only through its own pool swap, every GFTV it buys is burned in the same call, and GFTV
///   supply only goes down, by exactly what the burner burned.
contract TokenInvariantsTest is StdInvariant, Base {
    uint256 internal constant SUPPLY = 1_000_000_000e18;
    GFTV internal gftv;
    PerksLock internal lockup;
    IUniswapV3PoolBurn internal gPool;
    address[3] internal holders;
    mapping(address => uint256) internal paidBack;
    mapping(address => uint256) internal lockedIn;

    uint256 internal usdgIntoBurner;
    uint256 internal usdgSwapped;
    uint256 internal gftvBurned;
    string[] internal failures;

    function setUp() public override {
        super.setUp();
        gftv = new GFTV(address(this), SUPPLY);
        lockup = new PerksLock(gftv);
        V3LiquidityHelper h = new V3LiquidityHelper();
        gftv.transfer(address(h), 10_000_000e18);
        usdg.mint(address(h), 1_000_000e6);
        gPool = IUniswapV3PoolBurn(h.createAndSeed(v3Factory, address(gftv), address(usdg), 0.05e6, 1e18));
        vm.warp(vm.getBlockTimestamp() + 30 minutes);
        vm.prank(timelock);
        burner.setSettings(gftv, gPool, 30 minutes, 200, 1000e6);
        holders = [makeAddr("holder-a"), makeAddr("holder-b"), makeAddr("holder-c")];
        for (uint256 i; i < 3; ++i) {
            gftv.transfer(holders[i], 1_000_000e18);
            vm.prank(holders[i]);
            gftv.approve(address(lockup), type(uint256).max);
        }
        bytes4[] memory s = new bytes4[](4);
        s[0] = this.h_lock.selector;
        s[1] = this.h_unlock.selector;
        s[2] = this.h_feedBurner.selector;
        s[3] = this.h_buyAndBurn.selector;
        targetSelector(FuzzSelector({addr: address(this), selectors: s}));
        targetContract(address(this));
    }

    // ================================================================= invariants

    function invariant_tok_00_noFailures() public view {
        if (failures.length > 0) revert(failures[0]);
    }

    function invariant_tok_01_perksLockHoldsExactlyTheLocks() public view {
        uint256 sum;
        for (uint256 i; i < 3; ++i) {
            sum += lockup.lockedOf(holders[i]);
        }
        assertEq(gftv.balanceOf(address(lockup)), sum);
    }

    function invariant_tok_02_burnerUsdgOnlyIntoItsSwaps() public view {
        assertEq(usdg.balanceOf(address(burner)), usdgIntoBurner - usdgSwapped);
    }

    function invariant_tok_03_burnerKeepsNoGftvAndSupplyOnlyFalls() public view {
        assertEq(gftv.balanceOf(address(burner)), 0);
        assertEq(gftv.totalSupply(), SUPPLY - gftvBurned);
    }

    // ================================================================= handlers

    function h_lock(uint256 who, uint256 amount) public {
        address a = holders[who % 3];
        amount = bound(amount, 1, gftv.balanceOf(a) == 0 ? 1 : gftv.balanceOf(a));
        if (gftv.balanceOf(a) == 0) return;
        vm.prank(a);
        lockup.lock(amount);
        lockedIn[a] += amount;
    }

    function h_unlock(uint256 who) public {
        address a = holders[who % 3];
        uint256 locked = lockup.lockedOf(a);
        if (locked == 0) return;
        uint256 before = gftv.balanceOf(a);
        vm.prank(a);
        lockup.unlock();
        if (gftv.balanceOf(a) - before != locked) failures.push("PerksLock: unlock paid other than the lock");
        paidBack[a] += locked;
        if (paidBack[a] > lockedIn[a]) failures.push("PerksLock: paid back more than was locked");
    }

    /// The FeeSplitter's 5% arriving.
    function h_feedBurner(uint256 amount) public {
        amount = bound(amount, 0, 2000e6);
        usdg.mint(address(burner), amount);
        usdgIntoBurner += amount;
    }

    function h_buyAndBurn(uint256 amount, uint256 wait) public {
        vm.warp(vm.getBlockTimestamp() + bound(wait, 0, 1 hours));
        amount = bound(amount, 1, 1000e6);
        if (amount > usdg.balanceOf(address(burner))) return;
        uint256 supply = gftv.totalSupply();
        uint256 usdgBefore = usdg.balanceOf(address(burner));
        try burner.buyAndBurn(amount) returns (uint256 burned) {
            usdgSwapped += usdgBefore - usdg.balanceOf(address(burner));
            gftvBurned += burned;
            if (supply - gftv.totalSupply() != burned) failures.push("Burner: supply fell by other than the amount burned");
            if (usdgBefore - usdg.balanceOf(address(burner)) > amount) failures.push("Burner: spent more USDG than asked");
        } catch {}
    }
}
