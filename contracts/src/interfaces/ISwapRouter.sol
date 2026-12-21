// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Backend 3.3. The adapter between Giftavo contracts and Uniswap pools.
interface ISwapRouter {
    enum Regime {
        LIVE,
        HELD,
        STALE
    }

    function buyExactIn(address token, uint256 usdgIn, uint256 minRawOut, bytes32 poolId) external returns (uint256 rawOut);
    function sellExactIn(address token, uint256 rawIn, uint256 minUsdgOut, bytes32 poolId) external returns (uint256 usdgOut);
    function sellForExactOut(address token, uint256 usdgOut, uint256 maxRawIn, bytes32 poolId) external returns (uint256 rawIn);
    function regime(address token) external view returns (Regime);
    function referencePrice(address token) external view returns (uint256 usdPerRaw18);
}
