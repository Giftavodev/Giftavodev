// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IPerksLock} from "../interfaces/IPerksLock.sol";

/// @title PerksLock
/// @notice Backend 3.7. Lock GFTV for a perks tier (FeeSchedule reads the amount). `unlock` is immediate, returns the
///         whole lock and ends the tier. It pays nothing out and has no admin.
contract PerksLock is IPerksLock, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    IERC20 public immutable gftv;
    mapping(address => uint256) public override lockedOf;

    event Locked(address indexed account, uint256 amount, uint256 total);
    event Unlocked(address indexed account, uint256 amount);

    error ZeroAmount();

    constructor(IERC20 gftv_) {
        gftv = gftv_;
    }

    function lock(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 b = gftv.balanceOf(address(this));
        gftv.safeTransferFrom(msg.sender, address(this), amount);
        uint256 got = gftv.balanceOf(address(this)) - b;
        lockedOf[msg.sender] += got;
        emit Locked(msg.sender, got, lockedOf[msg.sender]);
    }

    function unlock() external nonReentrant {
        uint256 amount = lockedOf[msg.sender];
        if (amount == 0) revert ZeroAmount();
        lockedOf[msg.sender] = 0;
        gftv.safeTransfer(msg.sender, amount);
        emit Unlocked(msg.sender, amount);
    }
}
