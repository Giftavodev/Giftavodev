// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {DeploySettings} from "./DeploySettings.sol";
import {PaymasterCore, IVerifyingPaymasterV06} from "./PaymasterCore.sol";

/// @notice Deploys the verifying paymaster (PaymasterCore) and makes its EntryPoint deposit; writes
///         deployments/<chain>-aa.json for the services.
///         Test chains: Env PAYMASTER_SIGNER, PAYMASTER_DEPOSIT (wei, default 0.003 ether, packages/config/testnet-gas.json).
///         Mainnet 4663 (RUNBOOKS section 1, after the core deploy): CONFIRM_MAINNET=4663 as for DeployMainnet, and
///         PAYMASTER_DEPOSIT given in wei (the preflight's "paymaster-deposit" figure; no default there) and ADMIN_SAFE
///         (the admin multisig): after the deposit the paymaster's ownership goes to it in the same run, so the deployer
///         owns nothing. On test chains ADMIN_SAFE is optional (unset: the deployer stays owner, as before).
contract DeployPaymaster is Script, PaymasterCore {
    function run() external {
        bool main = block.chainid == DeploySettings.MAINNET;
        address signer = vm.envAddress("PAYMASTER_SIGNER");
        uint256 dep = main ? vm.envOr("PAYMASTER_DEPOSIT", uint256(0)) : vm.envOr("PAYMASTER_DEPOSIT", uint256(0.003 ether));
        address newOwner = vm.envOr("ADMIN_SAFE", address(0));
        _checkPaymaster(block.chainid, vm.envOr("CONFIRM_MAINNET", uint256(0)), dep, newOwner);
        bytes memory creation = vm.getCode("out-aa06/VerifyingPaymaster.sol/VerifyingPaymaster.json");
        vm.startBroadcast();
        address pm = _deployPaymaster(creation, signer, dep, newOwner);
        vm.stopBroadcast();

        string memory o = "aa";
        vm.serializeAddress(o, "entryPoint", ENTRY_POINT_V06);
        vm.serializeAddress(o, "accountFactory", CSW_FACTORY_V1_1);
        vm.serializeString(o, "bundlerUrl", vm.envOr("BUNDLER_URL", string("")));
        string memory out = vm.serializeAddress(o, "paymaster", pm);
        vm.writeJson(out, string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), "-aa.json"));
        console2.log("paymaster", pm);
        console2.log("paymaster owner", IVerifyingPaymasterV06(pm).owner());
    }
}
