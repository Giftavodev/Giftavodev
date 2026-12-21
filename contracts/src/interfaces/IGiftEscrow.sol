// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Backend 3.2. Holds every unclaimed gift.
interface IGiftEscrow {
    enum Source {
        DIRECT,
        POT,
        PLAN
    }

    enum State {
        NONE,
        PENDING_BUY,
        OPEN,
        CLAIMED,
        CANCELLED,
        REFUNDED
    }

    struct Leg {
        address token;
        uint256 raw;
    }

    /// @notice A gift registered by GroupGift or RecurringGift, which has already moved the stock into the escrow.
    function createFromSource(
        address sender,
        address claimKey,
        Leg[] calldata legs,
        uint64 notBefore,
        uint64 expiry,
        address guard
    ) external returns (uint256 giftId);

    function giftState(uint256 giftId) external view returns (State);
    function giftLegs(uint256 giftId) external view returns (Leg[] memory);
    function giftSourceInfo(uint256 giftId) external view returns (Source source, address sourceContract, address sender);
}
