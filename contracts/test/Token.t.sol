// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Base} from "./Base.t.sol";
import {GFTV} from "../src/token/GFTV.sol";
import {PerksLock} from "../src/token/PerksLock.sol";
import {Burner, IUniswapV3PoolBurn} from "../src/token/Burner.sol";
import {Governed} from "../src/Governed.sol";
import {V3LiquidityHelper} from "./utils/PoolHelpers.sol";

/// @notice Swaps on a v3 pool directly: an outside trader moving the spot price.
contract Trader {
    function swap(IUniswapV3PoolBurn pool, bool zeroForOne, int256 amount) external {
        pool.swap(address(this), zeroForOne, amount, zeroForOne ? 4295128740 : 1461446703485210103287273052203988822378723970341, "");
    }

    function uniswapV3SwapCallback(int256 a0, int256 a1, bytes calldata) external {
        IUniswapV3PoolBurn p = IUniswapV3PoolBurn(msg.sender);
        if (a0 > 0) IERC20(p.token0()).transfer(msg.sender, uint256(a0));
        if (a1 > 0) IERC20(p.token1()).transfer(msg.sender, uint256(a1));
    }
}

/// @notice A8: GFTV (fixed supply, no mint), PerksLock (unlock at once), Burner (size cap, TWAP check, burns all).
contract TokenTest is Base {
    uint256 internal constant SUPPLY = 1_000_000_000e18;
    GFTV internal gftv;
    PerksLock internal lockup;
    IUniswapV3PoolBurn internal gPool;

    function setUp() public override {
        super.setUp();
        gftv = new GFTV(address(this), SUPPLY);
        lockup = new PerksLock(gftv);
        V3LiquidityHelper h = new V3LiquidityHelper();
        gftv.transfer(address(h), 10_000_000e18);
        usdg.mint(address(h), 1_000_000e6);
        gPool = IUniswapV3PoolBurn(h.createAndSeed(v3Factory, address(gftv), address(usdg), 0.05e6, 1e18)); // $0.05, about $220k each side
        vm.warp(vm.getBlockTimestamp() + 30 minutes); // build a TWAP history
        vm.prank(timelock);
        burner.setSettings(gftv, gPool, 30 minutes, 200, 1000e6);
    }

    // ================================================================= GFTV

    function test_gftv_fixedSupplyNoMint() public {
        assertEq(gftv.name(), "Giftavo");
        assertEq(gftv.symbol(), "GFTV");
        assertEq(gftv.totalSupply(), SUPPLY);
        (bool ok,) = address(gftv).call(abi.encodeWithSignature("mint(address,uint256)", address(this), 1));
        assertFalse(ok);
        (ok,) = address(gftv).call(abi.encodeWithSignature("owner()"));
        assertFalse(ok);
    }

    // ================================================================= PerksLock

    function test_perksLock_lockAndInstantUnlock() public {
        gftv.transfer(sender, 5000e18);
        vm.startPrank(sender);
        gftv.approve(address(lockup), type(uint256).max);
        vm.expectRevert(PerksLock.ZeroAmount.selector);
        lockup.lock(0);
        lockup.lock(3000e18);
        lockup.lock(2000e18);
        assertEq(lockup.lockedOf(sender), 5000e18);
        lockup.unlock(); // no wait, no penalty, everything
        vm.stopPrank();
        assertEq(gftv.balanceOf(sender), 5000e18);
        assertEq(lockup.lockedOf(sender), 0);
        vm.prank(sender);
        vm.expectRevert(PerksLock.ZeroAmount.selector);
        lockup.unlock();
    }

    function testFuzz_perksLock_neverMoreThanLocked(uint256 a, uint256 b) public {
        a = bound(a, 0, 100_000_000e18);
        b = bound(b, 0, 100_000_000e18);
        gftv.transfer(sender, a);
        gftv.transfer(stranger, b);
        vm.startPrank(sender);
        gftv.approve(address(lockup), type(uint256).max);
        if (a > 0) lockup.lock(a);
        vm.stopPrank();
        vm.startPrank(stranger);
        gftv.approve(address(lockup), type(uint256).max);
        if (b > 0) lockup.lock(b);
        vm.stopPrank();
        assertEq(gftv.balanceOf(address(lockup)), a + b);
        if (a > 0) {
            vm.prank(sender);
            lockup.unlock();
        }
        assertEq(gftv.balanceOf(address(lockup)), b);
    }

    // ================================================================= Burner

    function test_burner_buysAndBurnsAll() public {
        usdg.mint(address(burner), 500e6);
        uint256 quote = burner.twapQuote(100e6);
        assertApproxEqRel(quote, 2000e18, 0.001e18); // $100 at $0.05
        vm.prank(stranger); // anyone
        uint256 burned = burner.buyAndBurn(100e6);
        assertApproxEqRel(burned, 2000e18 * 997 / 1000, 0.003e18);
        assertEq(gftv.totalSupply(), SUPPLY - burned);
        assertEq(gftv.balanceOf(address(burner)), 0);
        assertEq(usdg.balanceOf(address(burner)), 400e6);
    }

    function test_burner_sizeCap() public {
        usdg.mint(address(burner), 5000e6);
        vm.expectRevert(Burner.SizeCap.selector);
        burner.buyAndBurn(1000e6 + 1);
        vm.expectRevert(Burner.ZeroAmount.selector);
        burner.buyAndBurn(0);
        burner.buyAndBurn(1000e6);
    }

    function test_burner_refusesManipulatedSpot() public {
        usdg.mint(address(burner), 500e6);
        // a trader pushes the GFTV price up in the same block: the burner would get much less than the TWAP says
        Trader t = new Trader();
        usdg.mint(address(t), 500_000e6);
        bool usdgIs0 = gPool.token0() == address(usdg);
        t.swap(gPool, usdgIs0, int256(30_000e6));
        vm.expectPartialRevert(Burner.BelowTwap.selector);
        burner.buyAndBurn(100e6);
    }

    function test_burner_settingsOnlyTimelock_andRightPair() public {
        vm.prank(guardian);
        vm.expectRevert(Governed.NotTimelock.selector);
        burner.setSettings(gftv, gPool, 30 minutes, 200, 1000e6);
        IUniswapV3PoolBurn wrong = IUniswapV3PoolBurn(address(uint160(uint256(nvdaPool))));
        vm.prank(timelock);
        vm.expectRevert(Burner.BadPool.selector);
        burner.setSettings(gftv, wrong, 30 minutes, 200, 1000e6);
        vm.prank(timelock);
        vm.expectRevert(Burner.BadPool.selector);
        burner.setSettings(gftv, gPool, 0, 200, 1000e6);
    }

    function test_burner_notReadyBeforeSettings() public {
        Burner fresh = new Burner(registry, IERC20(address(usdg)));
        vm.expectRevert(Burner.NotReady.selector);
        fresh.buyAndBurn(1e6);
    }

    function test_burner_callbackOnlyFromPool() public {
        vm.expectRevert(Burner.NotPool.selector);
        burner.uniswapV3SwapCallback(1, 1, "");
    }

    function testFuzz_priceX18_matchesPowerLaw(int24 tick) public view {
        tick = int24(bound(tick, -400_000, 400_000));
        uint256 up = burner.priceX18(tick >= 0 ? tick : -tick);
        uint256 down = burner.priceX18(tick >= 0 ? -tick : tick);
        // p(t) x p(-t) = 1 to within rounding at this scale
        if (up < 1e30) assertApproxEqRel(up * down, 1e36, 1e12);
        assertGe(up, 1e18);
    }
}
