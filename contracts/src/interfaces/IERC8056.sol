// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice The Stock Token surface Giftavo reads: ERC-8056 multiplier fields and the advisory oracle pause flag.
interface IERC8056 {
    function decimals() external view returns (uint8);
    function uiMultiplier() external view returns (uint256);
    function newUIMultiplier() external view returns (uint256);
    function effectiveAt() external view returns (uint256);
    function balanceOfUI(address account) external view returns (uint256);
    function oraclePaused() external view returns (bool);
}
