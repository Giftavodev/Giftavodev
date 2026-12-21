// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IGovernance} from "./IGovernance.sol";

/// @notice Backend 3.1. The single source of truth for which tokens are real and how to price them.
interface ICanonicalStockRegistry is IGovernance {
    enum Status {
        NONE,
        ACTIVE,
        BUY_PAUSED,
        RETIRED
    }

    enum Venue {
        NONE,
        V3,
        V4
    }

    /// @notice A Uniswap v4 pool key, encoded exactly as v4's PoolKey (so its hash is the v4 PoolId).
    struct V4Key {
        address currency0;
        address currency1;
        uint24 fee;
        int24 tickSpacing;
        address hooks;
    }

    /// @notice An allowlisted pool: a v3 pool address, or a v4 pool key (hook address included).
    struct Pool {
        Venue venue;
        address v3Pool;
        V4Key v4Key;
    }

    /// @notice A closed period of the token's exchange calendar (SPEC_NOTES S-008), unix seconds, end exclusive.
    struct Closure {
        uint64 start;
        uint64 end;
    }

    struct TokenConfig {
        address feed;
        uint8 feedDecimals;
        bool multiplierEmbedded;
        uint32 heartbeat;
        uint32 liveMaxAge;
        address pauseFlagSource;
        uint256 maxRawPerGift;
        uint256 maxRawOpenTotal;
        uint256 maxUsdgPerSwap;
        bytes32 evidenceHash;
        /// @dev Exchange calendar: bit h set means hour-of-week h is open (UTC, h = 0 is Monday 00:00).
        uint256 openHours;
    }

    function usdg() external view returns (address);
    function status(address token) external view returns (Status);
    function isCanonical(address token) external view returns (bool);
    function requireGiftable(address token) external view;
    function config(address token) external view returns (TokenConfig memory);
    function pool(address token, bytes32 poolId) external view returns (Pool memory);
    function isOpen(address token, uint256 timestamp) external view returns (bool);
    function sequencerFeed() external view returns (address);
    function liveBandBps() external view returns (uint256);
    function heldBandBps() external view returns (uint256);
    function policySigner() external view returns (address);
    function giftUsdgMin() external view returns (uint256);
    function giftUsdgMax() external view returns (uint256);
    function guardSigner() external view returns (address);
}
