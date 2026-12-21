// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeployMainnet} from "../script/DeployMainnet.s.sol";
import {DeployTestnet} from "../script/DeployTestnet.s.sol";
import {DeployGftv} from "../script/DeployGftv.s.sol";
import {ExecuteConfig} from "../script/ExecuteConfig.s.sol";
import {DeploySettings} from "../script/DeploySettings.sol";

/// @notice The deploy scripts refuse the wrong chain, and every mainnet path refuses without CONFIRM_MAINNET=4663.
///         Nothing here touches a network: the chain id is set locally.
contract DeployScriptsTest is Test {
    function test_mainnetScript_refusesOtherChains() public {
        DeployMainnet s = new DeployMainnet();
        vm.chainId(DeploySettings.TESTNET);
        vm.expectRevert(bytes("mainnet script: chain 4663 only"));
        s.run();
    }

    function test_testnetScript_refusesMainnet() public {
        DeployTestnet s = new DeployTestnet();
        vm.chainId(DeploySettings.MAINNET);
        vm.expectRevert(bytes("testnet only"));
        s.run();
    }

    /// @dev One test for every CONFIRM_MAINNET case: the variable is process-wide, so it is set and reset here only.
    function test_mainnetPaths_needConfirmation() public {
        vm.chainId(DeploySettings.MAINNET);
        vm.setEnv("CONFIRM_MAINNET", "0");

        DeployMainnet m = new DeployMainnet();
        vm.expectRevert(DeploySettings.MainnetNotConfirmed.selector);
        m.run();

        DeployGftv g = new DeployGftv();
        vm.expectRevert(bytes("CONFIRM_MAINNET=4663 required"));
        g.run();

        ExecuteConfig e = new ExecuteConfig();
        vm.expectRevert(bytes("CONFIRM_MAINNET=4663 required"));
        e.run();

        // confirmed, the mainnet deploy still refuses to invent what the spec leaves open: no role, feed or cap given
        vm.setEnv("CONFIRM_MAINNET", "4663");
        vm.expectRevert();
        m.run();
        vm.setEnv("CONFIRM_MAINNET", "0");
    }
}
