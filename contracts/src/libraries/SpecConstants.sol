// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title SpecConstants
/// @notice The values the spec fixes as hard-coded constants (Backend 3.7, Overview 8). They are never deploy settings
///         and no role can change them. Fee schedules may lower fees freely and never past these ceilings.
library SpecConstants {
    /// @notice Flat gift fee ceiling: $2.00 in USDG units (6 decimals on chain 4663, chain-facts T7).
    uint256 internal constant FLAT_FEE_CEILING_USDG = 2_000_000;
    /// @notice Swap spread ceiling: 1.00%.
    uint256 internal constant SPREAD_CEILING_BPS = 100;
    /// @notice Card conversion fee ceiling: 8.00% of the USDG raised.
    uint256 internal constant CARD_FEE_CEILING_BPS = 800;

    /// @notice Fee split, fixed: operations, treasury multisig, perks pool, Burner. Sums to 10_000.
    uint256 internal constant SPLIT_OPERATIONS_BPS = 8000;
    uint256 internal constant SPLIT_TREASURY_BPS = 1000;
    uint256 internal constant SPLIT_PERKS_BPS = 500;
    uint256 internal constant SPLIT_BURNER_BPS = 500;

    uint256 internal constant BPS = 10_000;
}
