// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice AggregatorV3 stand-in for a price feed or the L2 Sequencer Uptime Feed (answer 0 = up, startedAt = since).
contract MockFeed {
    address public immutable owner;
    uint8 public immutable decimals;
    string public description;
    uint80 public roundId;
    int256 public answer;
    uint256 public startedAt;
    uint256 public updatedAt;
    bool public broken;

    error NotOwner();
    error Broken();

    constructor(uint8 decimals_, string memory description_) {
        owner = msg.sender;
        decimals = decimals_;
        description = description_;
    }

    function set(int256 answer_, uint256 startedAt_, uint256 updatedAt_) external {
        if (msg.sender != owner) revert NotOwner();
        roundId += 1;
        answer = answer_;
        startedAt = startedAt_;
        updatedAt = updatedAt_;
    }

    /// @notice Makes every read revert (tests of "a feed that cannot be read").
    function setBroken(bool b) external {
        if (msg.sender != owner) revert NotOwner();
        broken = b;
    }

    function latestRoundData() external view returns (uint80, int256, uint256, uint256, uint80) {
        if (broken) revert Broken();
        return (roundId, answer, startedAt, updatedAt, roundId);
    }
}
