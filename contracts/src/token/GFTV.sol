// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";

/// @title GFTV
/// @notice Backend 3.7, Overview 8. Fixed supply, minted once to `holder` at deployment. No mint function, no transfer
///         tax, no admin. Holders may burn their own tokens (the Burner does).
contract GFTV is ERC20, ERC20Burnable {
    constructor(address holder, uint256 supply) ERC20("Giftavo", "GFTV") {
        _mint(holder, supply);
    }
}
