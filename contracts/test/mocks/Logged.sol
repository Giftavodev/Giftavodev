// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {MockStockToken} from "./MockStockToken.sol";
import {MockUSDG} from "./MockUSDG.sol";

/// @notice Test only: the mocks plus a record of every transfer out of a watched address. The invariant suites etch
///         this code over the fixture's tokens (same immutables, storage appended), then check each recorded receiver.
struct Flow {
    address from;
    address to;
    uint256 amount;
}

contract LoggedStockToken is MockStockToken {
    mapping(address => bool) public watched;
    Flow[] internal _flows;

    constructor() MockStockToken("", "") {}

    function watch(address a) external {
        watched[a] = true;
    }

    function flowCount() external view returns (uint256) {
        return _flows.length;
    }

    function flowAt(uint256 i) external view returns (Flow memory) {
        return _flows[i];
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (watched[from] && to != address(0) && value > 0) _flows.push(Flow(from, to, value));
    }
}

contract LoggedUSDG is MockUSDG {
    mapping(address => bool) public watched;
    Flow[] internal _flows;

    function watch(address a) external {
        watched[a] = true;
    }

    function flowCount() external view returns (uint256) {
        return _flows.length;
    }

    function flowAt(uint256 i) external view returns (Flow memory) {
        return _flows[i];
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (watched[from] && to != address(0) && value > 0) _flows.push(Flow(from, to, value));
    }
}
