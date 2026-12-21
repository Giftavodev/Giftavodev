// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Testnet and test stand-in for an issuer Stock Token: an 18-decimal ERC-20 with the ERC-8056 multiplier
///         fields and the advisory oracle pause flag. The owner (a test or the testnet deployer) changes them at will.
contract MockStockToken is ERC20 {
    address public immutable owner;
    uint256 internal _oldMultiplier = 1e18;
    uint256 public newUIMultiplier = 1e18;
    uint256 public effectiveAt;
    bool public oraclePaused;

    event UIMultiplierUpdated(uint256 oldMultiplier, uint256 newMultiplier, uint256 effectiveAt);

    error NotOwner();

    constructor(string memory name, string memory symbol) ERC20(name, symbol) {
        owner = msg.sender;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    /// @notice Schedules a new multiplier from `effectiveAt_` (a past time applies it at once).
    function updateMultiplier(uint256 newMultiplier, uint256 effectiveAt_) external onlyOwner {
        _oldMultiplier = uiMultiplier();
        newUIMultiplier = newMultiplier;
        effectiveAt = effectiveAt_;
        emit UIMultiplierUpdated(_oldMultiplier, newMultiplier, effectiveAt_);
    }

    function setOraclePaused(bool p) external onlyOwner {
        oraclePaused = p;
    }

    function uiMultiplier() public view returns (uint256) {
        return block.timestamp >= effectiveAt ? newUIMultiplier : _oldMultiplier;
    }

    function balanceOfUI(address account) external view returns (uint256) {
        return balanceOf(account) * uiMultiplier() / 1e18;
    }

    function totalSupplyUI() external view returns (uint256) {
        return totalSupply() * uiMultiplier() / 1e18;
    }
}
