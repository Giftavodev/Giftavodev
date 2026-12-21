// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Backend 3.7. Fees in USDG units, always under the hard-coded ceilings.
interface IFeeSchedule {
    function flatFee(address sender, uint256 giftUsdg) external view returns (uint256);
    function spreadFee(address sender, uint256 purchaseUsdg) external view returns (uint256);
    function cardFeeBps(uint256 amountUsdg) external view returns (uint256);
}
