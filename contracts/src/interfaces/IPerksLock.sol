// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IPerksLock {
    function lockedOf(address account) external view returns (uint256);
}
