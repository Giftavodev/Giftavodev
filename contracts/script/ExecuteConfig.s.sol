// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {DeploySettings} from "./DeploySettings.sol";

/// @notice Second step of a deploy, after the timelock delay: runs the scheduled first configuration, then hands off.
///         The deployer gives up its proposer, executor and canceller roles and the timelock admin role, so the admin
///         multisig is the only proposer and executor and nobody holds the admin role. On mainnet it refuses to run
///         unless CONFIRM_MAINNET=4663.
contract ExecuteConfig is Script {
    using stdJson for string;

    function run() external {
        if (block.chainid == DeploySettings.MAINNET) {
            require(vm.envOr("CONFIRM_MAINNET", uint256(0)) == DeploySettings.MAINNET, "CONFIRM_MAINNET=4663 required");
        }
        string memory j = vm.readFile(string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json"));
        TimelockController t = TimelockController(payable(j.readAddress(".timelock")));
        address[] memory targets = j.readAddressArray(".batchTargets");
        bytes[] memory payloads = j.readBytesArray(".batchPayloads");
        bytes32 salt = j.readBytes32(".batchSalt");
        uint256[] memory values = new uint256[](targets.length);
        bytes32 id = t.hashOperationBatch(targets, values, payloads, bytes32(0), salt);
        require(t.isOperationReady(id) || t.isOperationDone(id), "batch not ready yet: wait for the timelock delay");

        vm.startBroadcast();
        address deployer = msg.sender;
        if (!t.isOperationDone(id)) t.executeBatch(targets, values, payloads, bytes32(0), salt);
        if (t.hasRole(t.PROPOSER_ROLE(), deployer)) t.revokeRole(t.PROPOSER_ROLE(), deployer);
        if (t.hasRole(t.EXECUTOR_ROLE(), deployer)) t.revokeRole(t.EXECUTOR_ROLE(), deployer);
        if (t.hasRole(t.CANCELLER_ROLE(), deployer)) t.revokeRole(t.CANCELLER_ROLE(), deployer);
        if (t.hasRole(t.DEFAULT_ADMIN_ROLE(), deployer)) t.renounceRole(t.DEFAULT_ADMIN_ROLE(), deployer);
        vm.stopBroadcast();
        console2.log("configuration executed; deployer holds no timelock role");
    }
}
