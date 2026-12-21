// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Governed} from "./Governed.sol";
import {IGovernance} from "./interfaces/IGovernance.sol";
import {IFeeSchedule} from "./interfaces/IFeeSchedule.sol";
import {IPerksLock} from "./interfaces/IPerksLock.sol";
import {SpecConstants} from "./libraries/SpecConstants.sol";

/// @title FeeSchedule
/// @notice Backend 3.7, Overview 8. Flat gift fee by amount tier, spread in bps, card fee tiers in bps, and discount
///         tiers read from PerksLock. Changes go through the timelock; every value is checked against the hard-coded
///         ceilings, so a fee can be lowered freely and never raised past them.
contract FeeSchedule is IFeeSchedule, Governed {
    /// @notice A flat-fee tier applies to gifts below `belowUsdg` (the last tier has type(uint256).max).
    struct FlatTier {
        uint256 belowUsdg;
        uint256 feeUsdg;
    }

    /// @notice A card-fee tier applies to amounts up to and including `upToUsdg`.
    struct CardTier {
        uint256 upToUsdg;
        uint256 bps;
    }

    /// @notice A holder who has locked at least `minLocked` GFTV gets this tier's discount (Overview 8).
    struct DiscountTier {
        uint256 minLocked;
        bool waiveFlatFee;
        bool halveSpread;
    }

    IPerksLock public perksLock;
    FlatTier[] internal _flat;
    CardTier[] internal _card;
    DiscountTier[] internal _discount;
    uint256 public spreadBps;

    event FeesChanged();
    event PerksLockSet(address perksLock);

    error AboveCeiling();
    error BadTiers();

    constructor(IGovernance governance_, FlatTier[] memory flat, uint256 spreadBps_, CardTier[] memory card)
        Governed(governance_)
    {
        _setFees(flat, spreadBps_, card);
    }

    function setFees(FlatTier[] calldata flat, uint256 spreadBps_, CardTier[] calldata card) external onlyTimelock {
        _setFees(flat, spreadBps_, card);
    }

    /// @notice Discount tiers, sorted by `minLocked` ascending. The highest tier reached applies.
    function setDiscounts(DiscountTier[] calldata tiers) external onlyTimelock {
        delete _discount;
        for (uint256 i; i < tiers.length; ++i) {
            if (i > 0 && tiers[i].minLocked <= tiers[i - 1].minLocked) revert BadTiers();
            _discount.push(tiers[i]);
        }
        emit FeesChanged();
    }

    function setPerksLock(IPerksLock perksLock_) external onlyTimelock {
        perksLock = perksLock_;
        emit PerksLockSet(address(perksLock_));
    }

    function flatTiers() external view returns (FlatTier[] memory) {
        return _flat;
    }

    function cardTiers() external view returns (CardTier[] memory) {
        return _card;
    }

    function discountTiers() external view returns (DiscountTier[] memory) {
        return _discount;
    }

    function flatFee(address sender, uint256 giftUsdg) external view returns (uint256 fee) {
        (bool waive,) = _discountOf(sender);
        if (waive) return 0;
        for (uint256 i; i < _flat.length; ++i) {
            if (giftUsdg < _flat[i].belowUsdg) return _flat[i].feeUsdg;
        }
        return _flat[_flat.length - 1].feeUsdg;
    }

    function spreadFee(address sender, uint256 purchaseUsdg) external view returns (uint256) {
        (, bool halve) = _discountOf(sender);
        uint256 bps = halve ? spreadBps / 2 : spreadBps;
        return purchaseUsdg * bps / SpecConstants.BPS;
    }

    function cardFeeBps(uint256 amountUsdg) external view returns (uint256) {
        for (uint256 i; i < _card.length; ++i) {
            if (amountUsdg <= _card[i].upToUsdg) return _card[i].bps;
        }
        return _card[_card.length - 1].bps;
    }

    function _discountOf(address sender) internal view returns (bool waive, bool halve) {
        if (address(perksLock) == address(0) || _discount.length == 0) return (false, false);
        uint256 locked = perksLock.lockedOf(sender);
        for (uint256 i = _discount.length; i > 0; --i) {
            DiscountTier storage t = _discount[i - 1];
            if (locked >= t.minLocked) return (t.waiveFlatFee, t.halveSpread);
        }
    }

    function _setFees(FlatTier[] memory flat, uint256 spreadBps_, CardTier[] memory card) internal {
        if (flat.length == 0 || card.length == 0) revert BadTiers();
        if (spreadBps_ > SpecConstants.SPREAD_CEILING_BPS) revert AboveCeiling();
        delete _flat;
        delete _card;
        for (uint256 i; i < flat.length; ++i) {
            if (flat[i].feeUsdg > SpecConstants.FLAT_FEE_CEILING_USDG) revert AboveCeiling();
            if (i > 0 && flat[i].belowUsdg <= flat[i - 1].belowUsdg) revert BadTiers();
            _flat.push(flat[i]);
        }
        for (uint256 i; i < card.length; ++i) {
            if (card[i].bps > SpecConstants.CARD_FEE_CEILING_BPS) revert AboveCeiling();
            if (i > 0 && card[i].upToUsdg <= card[i - 1].upToUsdg) revert BadTiers();
            _card.push(card[i]);
        }
        spreadBps = spreadBps_;
        emit FeesChanged();
    }
}
