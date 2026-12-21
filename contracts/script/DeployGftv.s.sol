// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {GFTV} from "../src/token/GFTV.sol";
import {PerksLock} from "../src/token/PerksLock.sol";
import {DeploySettings} from "./DeploySettings.sol";

/// @notice A8: $GFTV and PerksLock, from the token's own fresh deployer (Overview 8: "a fresh deployer with a new
///         multisig"). The whole fixed supply goes to the $GFTV multisig; the token has no admin and no mint. Total supply
///         is TO CONFIRM (SPEC_NOTES S-007): on mainnet GFTV_SUPPLY must be given; on test chains a labelled placeholder
///         is used. Run through scripts/deploy/gftv.sh with the giftavo-gftv-deployer keystore.
contract DeployGftv is Script {
    uint256 internal constant TESTNET_PLACEHOLDER_SUPPLY = 1_000_000_000e18;

    function run() external {
        uint256 supply;
        if (block.chainid == DeploySettings.MAINNET) {
            require(vm.envOr("CONFIRM_MAINNET", uint256(0)) == DeploySettings.MAINNET, "CONFIRM_MAINNET=4663 required");
            supply = vm.envUint("GFTV_SUPPLY"); // no default on mainnet
        } else {
            require(block.chainid == DeploySettings.TESTNET || block.chainid == DeploySettings.ANVIL, "unknown chain");
            supply = vm.envOr("GFTV_SUPPLY", TESTNET_PLACEHOLDER_SUPPLY);
        }
        address holder = vm.envAddress("GFTV_SAFE");
        require(holder.code.length > 0, "GFTV_SAFE must be the multisig contract");

        vm.startBroadcast();
        GFTV token = new GFTV(holder, supply);
        PerksLock lock = new PerksLock(token);
        vm.stopBroadcast();

        string memory o = "gftv";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "gftv", address(token));
        vm.serializeAddress(o, "perksLock", address(lock));
        vm.serializeAddress(o, "holder", holder);
        string memory out = vm.serializeUint(o, "supply", supply);
        vm.writeJson(out, string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), "-gftv.json"));
        console2.log("GFTV", address(token));
        console2.log("PerksLock", address(lock));
    }
}
