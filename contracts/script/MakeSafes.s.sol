// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {DeploySettings} from "./DeploySettings.sol";
import {SafeCore} from "./SafeCore.sol";

/// @title MakeSafes
/// @notice The multisigs, from Safe's canonical 1.4.1 contracts (SafeCore), each 2 of 3 (owner decision N-024).
///         Testnet 46630, `run`: the admin multisig (behind the timelock, Backend 3.8), the treasury multisig
///         (FeeSplitter 10%) and the new multisig the $GFTV token launches with (Overview 8), of giftavo-admin-1/2/3.
///         Mainnet 4663, `runMainnet` with CONFIRM_MAINNET=4663 (as the core deploy): the five the deploy needs, all of
///         the same three owners: admin, treasury, operations (80%), perks pool (5%) and settlement (card payouts).
///         Sent by the deployer, which gets no power over any of them. Deterministic: a Safe that already exists at its
///         address is left alone, so a second run creates nothing.
contract MakeSafes is Script, SafeCore {
    error NotTestnet(uint256 chainId);

    function run(address[] calldata signers) external returns (address admin, address treasury, address gftv) {
        if (block.chainid != DeploySettings.TESTNET) revert NotTestnet(block.chainid);
        _requireSafeContracts();
        bytes memory init = _safeInit(signers);
        vm.startBroadcast();
        admin = _makeSafe(init, _safeSalt(block.chainid, "admin"));
        treasury = _makeSafe(init, _safeSalt(block.chainid, "treasury"));
        gftv = _makeSafe(init, _safeSalt(block.chainid, "gftv"));
        vm.stopBroadcast();
        console2.log("admin multisig   ", admin);
        console2.log("treasury multisig", treasury);
        console2.log("gftv multisig    ", gftv);
    }

    /// @notice The mainnet names, in the order they are made.
    function mainnetNames() public pure returns (string[5] memory) {
        return ["admin", "treasury", "operations", "perks-pool", "settlement"];
    }

    function runMainnet(address[] calldata owners) external returns (address[5] memory safes) {
        if (block.chainid != DeploySettings.MAINNET) revert DeploySettings.WrongChain(block.chainid);
        if (vm.envOr("CONFIRM_MAINNET", uint256(0)) != DeploySettings.MAINNET) revert DeploySettings.MainnetNotConfirmed();
        _requireThreeOwners(owners);
        _requireSafeContracts();
        bytes memory init = _safeInit(owners);
        string[5] memory names = mainnetNames();
        vm.startBroadcast();
        for (uint256 i; i < 5; ++i) safes[i] = _makeSafe(init, _safeSalt(block.chainid, names[i]));
        vm.stopBroadcast();
        for (uint256 i; i < 5; ++i) console2.log(string.concat(names[i], " multisig"), safes[i]);
    }
}
