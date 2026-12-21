// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Governed} from "../Governed.sol";
import {IGovernance} from "../interfaces/IGovernance.sol";

interface IUniswapV3PoolBurn {
    function token0() external view returns (address);
    function token1() external view returns (address);
    function observe(uint32[] calldata secondsAgos)
        external
        view
        returns (int56[] memory tickCumulatives, uint160[] memory secondsPerLiquidityCumulativeX128s);
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
}

/// @title Burner
/// @notice Backend 3.7. Receives the 5% burn portion from the FeeSplitter. `buyAndBurn` swaps USDG for GFTV on its
///         pool, checks the result against the pool's time-weighted price, with a size cap per call, then burns.
///         Until the token and its pool exist, the USDG accumulates here. There is no withdrawal.
contract Burner is Governed, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint160 internal constant MIN_SQRT_PRICE_PLUS_ONE = 4295128740;
    uint160 internal constant MAX_SQRT_PRICE_MINUS_ONE = 1461446703485210103287273052203988822378723970341;

    IERC20 public immutable usdg;
    IERC20 public gftv;
    IUniswapV3PoolBurn public pool;
    uint32 public twapWindow;
    uint256 public maxDeviationBps;
    uint256 public maxUsdgPerCall;

    event SettingsChanged(address gftv, address pool, uint32 twapWindow, uint256 maxDeviationBps, uint256 maxUsdgPerCall);
    event Burned(uint256 usdgIn, uint256 gftvBurned);

    error NotReady();
    error BadPool();
    error SizeCap();
    error BelowTwap(uint256 out, uint256 minOut);
    error NotPool();
    error ZeroAmount();

    constructor(IGovernance governance_, IERC20 usdg_) Governed(governance_) {
        if (address(usdg_) == address(0)) revert ZeroAddress();
        usdg = usdg_;
    }

    /// @notice The timelock sets the token, its pool and the check, once the token exists.
    function setSettings(
        IERC20 gftv_,
        IUniswapV3PoolBurn pool_,
        uint32 twapWindow_,
        uint256 maxDeviationBps_,
        uint256 maxUsdgPerCall_
    ) external onlyTimelock {
        (address a, address b) = (pool_.token0(), pool_.token1());
        if (!((a == address(usdg) && b == address(gftv_)) || (a == address(gftv_) && b == address(usdg)))) {
            revert BadPool();
        }
        if (twapWindow_ == 0 || maxDeviationBps_ >= 10_000) revert BadPool();
        gftv = gftv_;
        pool = pool_;
        twapWindow = twapWindow_;
        maxDeviationBps = maxDeviationBps_;
        maxUsdgPerCall = maxUsdgPerCall_;
        emit SettingsChanged(address(gftv_), address(pool_), twapWindow_, maxDeviationBps_, maxUsdgPerCall_);
    }

    /// @notice Anyone. Buys GFTV with `usdgIn` (at most the cap per call) and burns all of it.
    // slither-disable-next-line reentrancy-balance,unused-return
    function buyAndBurn(uint256 usdgIn) external nonReentrant returns (uint256 burned) {
        if (address(pool) == address(0)) revert NotReady();
        if (usdgIn == 0) revert ZeroAmount();
        if (usdgIn > maxUsdgPerCall) revert SizeCap();
        uint256 minOut = twapQuote(usdgIn) * (10_000 - maxDeviationBps) / 10_000;
        bool zeroForOne = pool.token0() == address(usdg);
        uint256 before = gftv.balanceOf(address(this));
        pool.swap(
            address(this),
            zeroForOne,
            int256(usdgIn),
            zeroForOne ? MIN_SQRT_PRICE_PLUS_ONE : MAX_SQRT_PRICE_MINUS_ONE,
            ""
        );
        burned = gftv.balanceOf(address(this)) - before;
        if (burned < minOut) revert BelowTwap(burned, minOut);
        ERC20Burnable(address(gftv)).burn(burned);
        emit Burned(usdgIn, burned);
    }

    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external {
        if (msg.sender != address(pool)) revert NotPool();
        if (amount0Delta > 0) IERC20(pool.token0()).safeTransfer(msg.sender, uint256(amount0Delta));
        if (amount1Delta > 0) IERC20(pool.token1()).safeTransfer(msg.sender, uint256(amount1Delta));
    }

    /// @notice GFTV out for `usdgIn` at the pool's time-weighted average price over `twapWindow`.
    // slither-disable-next-line unused-return
    function twapQuote(uint256 usdgIn) public view returns (uint256) {
        uint32[] memory ago = new uint32[](2);
        ago[0] = twapWindow;
        (int56[] memory cum,) = pool.observe(ago);
        int56 delta = cum[1] - cum[0];
        int24 tick = int24(delta / int56(uint56(twapWindow)));
        if (delta < 0 && delta % int56(uint56(twapWindow)) != 0) tick--;
        // price = token1 per token0 = 1.0001^tick; r = 1.0001^|tick| keeps full precision in both directions
        uint256 r = priceX18(tick < 0 ? -tick : tick);
        bool mul = (pool.token0() == address(usdg)) == (tick >= 0);
        return mul ? Math.mulDiv(usdgIn, r, 1e18) : Math.mulDiv(usdgIn, 1e18, r);
    }

    /// @notice 1.0001^tick in 18-decimal fixed point, by repeated squaring.
    function priceX18(int24 tick) public pure returns (uint256) {
        uint256 n = tick < 0 ? uint256(-int256(tick)) : uint256(int256(tick));
        uint256 result = 1e18;
        uint256 base = 1.0001e18;
        while (n > 0) {
            if (n & 1 == 1) result = Math.mulDiv(result, base, 1e18);
            n >>= 1;
            if (n > 0) base = Math.mulDiv(base, base, 1e18);
        }
        return tick < 0 ? Math.mulDiv(1e18, 1e18, result) : result;
    }
}
