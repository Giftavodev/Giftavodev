// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IGovernance} from "./interfaces/IGovernance.sol";

/// @notice Shared roles (Backend 3.8): the timelock loosens, a guardian tightens. Pause stops entries only: every
///         contract applies `whenNotPaused` to its create functions and never to an exit.
abstract contract Governed {
    IGovernance public immutable governance;
    bool public paused;

    event Paused(address indexed by);
    event Unpaused();

    error NotTimelock();
    error NotGuardian();
    error EntriesPaused();
    error ZeroAddress();

    constructor(IGovernance governance_) {
        if (address(governance_) == address(0)) revert ZeroAddress();
        governance = governance_;
    }

    modifier onlyTimelock() {
        if (msg.sender != governance.timelock()) revert NotTimelock();
        _;
    }

    modifier onlyGuardian() {
        if (!governance.isGuardian(msg.sender)) revert NotGuardian();
        _;
    }

    modifier whenNotPaused() {
        if (paused) revert EntriesPaused();
        _;
    }

    /// @notice A guardian stops new entries at once.
    function pause() external onlyGuardian {
        paused = true;
        emit Paused(msg.sender);
    }

    /// @notice Only the timelock resumes them.
    function unpause() external onlyTimelock {
        paused = false;
        emit Unpaused();
    }
}
