// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Who governs: the timelock (behind the admin multisig) and the guardian hot keys. Kept by the registry and
///         read by every other Giftavo contract.
interface IGovernance {
    function timelock() external view returns (address);
    function isGuardian(address account) external view returns (bool);
}
