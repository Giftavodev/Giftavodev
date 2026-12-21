// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

/// @title FundSplit
/// @notice Testnet only. Tops up each gas-using Giftavo role from the deployer to its own target in wei, and refuses if
///         the deployer would be left with less than `keep` wei. Roles already at or above their target are skipped, so
///         a second run sends nothing. Run through scripts/wallets/fund-split.sh, which passes the role addresses and
///         the targets from packages/config/testnet-gas.json.
contract FundSplit is Script {
    uint256 internal constant TESTNET = 46630;

    error NotTestnet(uint256 chainId);
    error DeployerTooLow(uint256 balance, uint256 needed);

    error LengthMismatch();

    function run(address[] calldata roles, uint256[] calldata targets, uint256 keep) external {
        if (block.chainid != TESTNET) revert NotTestnet(block.chainid);
        (uint256[] memory sends, uint256 total) = plan(roles, targets);
        address from = msg.sender;
        if (from.balance < total + keep) revert DeployerTooLow(from.balance, total + keep);
        vm.startBroadcast(from);
        for (uint256 i; i < roles.length; ++i) {
            if (sends[i] == 0) continue;
            (bool ok,) = roles[i].call{value: sends[i]}("");
            require(ok, "send failed");
            console2.log("sent", roles[i], sends[i]);
        }
        vm.stopBroadcast();
        console2.log("total sent", total, "deployer left", from.balance);
    }

    /// @notice What each role needs to reach its target.
    function plan(address[] calldata roles, uint256[] calldata targets)
        public
        view
        returns (uint256[] memory sends, uint256 total)
    {
        if (roles.length != targets.length) revert LengthMismatch();
        sends = new uint256[](roles.length);
        for (uint256 i; i < roles.length; ++i) {
            uint256 b = roles[i].balance;
            if (b < targets[i]) {
                sends[i] = targets[i] - b;
                total += sends[i];
            }
        }
    }
}
