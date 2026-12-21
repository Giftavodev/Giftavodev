// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Testnet and test stand-in for USDG: 6 decimals, as on chain 4663 (chain-facts T7).
contract MockUSDG is ERC20 {
    address public immutable owner;

    error NotOwner();

    constructor() ERC20("Mock USDG", "USDG") {
        owner = msg.sender;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != owner) revert NotOwner();
        _mint(to, amount);
    }
}
