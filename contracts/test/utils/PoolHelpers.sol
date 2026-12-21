// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";

interface IV3Factory {
    function createPool(address a, address b, uint24 fee) external returns (address);
    function getPool(address a, address b, uint24 fee) external view returns (address);
}

interface IV3Pool {
    function initialize(uint160 sqrtPriceX96) external;
    function mint(address recipient, int24 tickLower, int24 tickUpper, uint128 amount, bytes calldata data)
        external
        returns (uint256, uint256);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function increaseObservationCardinalityNext(uint16 n) external;
}

library PriceMath {
    /// @notice sqrt(price) in Q64.96 for a stock (18 decimals) priced at `usdgPerToken` USDG units (6 decimals).
    function sqrtPriceX96(address stock, address usdg, uint256 usdgPerToken) internal pure returns (uint160) {
        // price is token1 per token0, in raw units
        if (stock < usdg) return uint160(Math.sqrt(Math.mulDiv(usdgPerToken, 1 << 192, 1e18)));
        return uint160(Math.sqrt(Math.mulDiv(1e18, 1 << 192, usdgPerToken)));
    }
}

/// @notice Test and testnet helper: creates a v3 pool and adds full-range liquidity from its own balance.
contract V3LiquidityHelper {
    int24 internal constant MIN_TICK_3000 = -887220;
    int24 internal constant MAX_TICK_3000 = 887220;

    function createAndSeed(IV3Factory factory, address stock, address usdg, uint256 usdgPerToken, uint128 liquidity)
        external
        returns (address pool)
    {
        pool = factory.getPool(stock, usdg, 3000);
        if (pool == address(0)) {
            pool = factory.createPool(stock, usdg, 3000);
            IV3Pool(pool).initialize(PriceMath.sqrtPriceX96(stock, usdg, usdgPerToken));
            IV3Pool(pool).increaseObservationCardinalityNext(16);
        }
        IV3Pool(pool).mint(address(this), MIN_TICK_3000, MAX_TICK_3000, liquidity, "");
    }

    function uniswapV3MintCallback(uint256 owed0, uint256 owed1, bytes calldata) external {
        if (owed0 > 0) IERC20(IV3Pool(msg.sender).token0()).transfer(msg.sender, owed0);
        if (owed1 > 0) IERC20(IV3Pool(msg.sender).token1()).transfer(msg.sender, owed1);
    }
}

/// @notice Test helper: initializes a v4 pool and adds full-range liquidity from its own balance.
contract V4LiquidityHelper is IUnlockCallback {
    IPoolManager public immutable manager;

    constructor(IPoolManager manager_) {
        manager = manager_;
    }

    function createAndSeed(PoolKey memory key, uint160 sqrtPriceX96, int256 liquidity) external {
        manager.initialize(key, sqrtPriceX96);
        manager.unlock(abi.encode(key, liquidity));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        require(msg.sender == address(manager));
        (PoolKey memory key, int256 liquidity) = abi.decode(data, (PoolKey, int256));
        int24 lo = (-887272 / key.tickSpacing) * key.tickSpacing;
        int24 hi = (887272 / key.tickSpacing) * key.tickSpacing;
        (BalanceDelta d,) = manager.modifyLiquidity(
            key, IPoolManager.ModifyLiquidityParams({tickLower: lo, tickUpper: hi, liquidityDelta: liquidity, salt: 0}), ""
        );
        _pay(key.currency0, d.amount0());
        _pay(key.currency1, d.amount1());
        return "";
    }

    function _pay(Currency c, int128 amount) internal {
        if (amount >= 0) return;
        manager.sync(c);
        IERC20(Currency.unwrap(c)).transfer(address(manager), uint256(uint128(-amount)));
        manager.settle();
    }
}
