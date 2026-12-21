// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SpecConstants} from "./libraries/SpecConstants.sol";

/// @title FeeSplitter
/// @notice Backend 3.7. Every fee lands here. `distribute()` is callable by anyone and splits the USDG held by the fixed
///         constants 8000 / 1000 / 500 / 500 bps to operations, the treasury multisig, the perks pool and the Burner,
///         with rounding dust to operations. The four destinations and portions cannot be changed.
contract FeeSplitter {
    using SafeERC20 for IERC20;

    IERC20 public immutable usdg;
    address public immutable operations;
    address public immutable treasury;
    address public immutable perksPool;
    address public immutable burner;

    event Distributed(uint256 total, uint256 operations, uint256 treasury, uint256 perksPool, uint256 burner);

    error ZeroAddress();

    constructor(IERC20 usdg_, address operations_, address treasury_, address perksPool_, address burner_) {
        if (
            address(usdg_) == address(0) || operations_ == address(0) || treasury_ == address(0)
                || perksPool_ == address(0) || burner_ == address(0)
        ) revert ZeroAddress();
        usdg = usdg_;
        operations = operations_;
        treasury = treasury_;
        perksPool = perksPool_;
        burner = burner_;
    }

    // slither-disable-next-line incorrect-equality
    function distribute() external returns (uint256 total) {
        total = usdg.balanceOf(address(this));
        if (total == 0) return 0;
        (uint256 o, uint256 t, uint256 p, uint256 b) = split(total);
        usdg.safeTransfer(treasury, t);
        usdg.safeTransfer(perksPool, p);
        usdg.safeTransfer(burner, b);
        usdg.safeTransfer(operations, o);
        emit Distributed(total, o, t, p, b);
    }

    /// @notice The four parts of `total`; they sum to `total` exactly, dust to operations.
    function split(uint256 total) public pure returns (uint256 o, uint256 t, uint256 p, uint256 b) {
        t = total * SpecConstants.SPLIT_TREASURY_BPS / SpecConstants.BPS;
        p = total * SpecConstants.SPLIT_PERKS_BPS / SpecConstants.BPS;
        b = total * SpecConstants.SPLIT_BURNER_BPS / SpecConstants.BPS;
        o = total - t - p - b;
    }
}
