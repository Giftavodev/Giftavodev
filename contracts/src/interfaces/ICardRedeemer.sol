// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Backend 3.4. Turns stock into a paid card order: fulfilled, or refunded.
interface ICardRedeemer {
    struct OrderPermit {
        bytes32 orderHash;
        address recipient;
        uint256 cardUsdg;
        uint256 validUntil;
        bytes signature;
    }

    struct SellLeg {
        address token;
        uint256 raw;
        bytes32 poolId;
    }

    /// @notice GiftEscrow only. Pulls the spend part from the escrow during the call.
    function redeemFromClaim(
        address recipient,
        uint256 cardUsdg,
        SellLeg[] calldata legs,
        uint256 sellLimit,
        OrderPermit calldata permit
    ) external;
}
