// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {GFTV} from "../src/token/GFTV.sol";
import {Burner, IUniswapV3PoolBurn} from "../src/token/Burner.sol";
import {MockUSDG} from "../test/mocks/MockUSDG.sol";
import {V3LiquidityHelper, IV3Factory} from "../test/utils/PoolHelpers.sol";

/// @notice Local fork only (chain 31337): gives the Burner a $GFTV/USDG pool so the keepers' burn job can run in the
///         service tests. On testnet and mainnet the $GFTV pool is the owner's (docs/TOKEN.md); this never runs there.
///         Runs as the local admin, which is the timelock's proposer and executor on the fork (0 s delay).
contract LocalBurnPool is Script {
    using stdJson for string;

    function run() external {
        require(block.chainid == 31337, "local fork only");
        string memory j = vm.readFile(string.concat(vm.projectRoot(), "/deployments/31337.json"));
        address deployer = vm.envAddress("DEPLOYER");
        address admin = vm.envAddress("ADMIN");
        MockUSDG usdg = MockUSDG(j.readAddress(".usdg"));
        Burner burner = Burner(j.readAddress(".burner"));
        TimelockController t = TimelockController(payable(j.readAddress(".timelock")));

        vm.startBroadcast(deployer);
        V3LiquidityHelper h = new V3LiquidityHelper();
        GFTV g = new GFTV(address(h), 10_000_000e18);
        usdg.mint(address(h), 1_000_000e6);
        address pool = h.createAndSeed(IV3Factory(j.readAddress(".v3Factory")), address(g), address(usdg), 0.1e6, 1e17);
        vm.stopBroadcast();

        bytes memory call =
            abi.encodeCall(Burner.setSettings, (IERC20(address(g)), IUniswapV3PoolBurn(pool), 60, 500, 1000e6));
        vm.startBroadcast(admin);
        t.schedule(address(burner), 0, call, bytes32(0), keccak256("local burn pool"), 0);
        t.execute(address(burner), 0, call, bytes32(0), keccak256("local burn pool"));
        vm.stopBroadcast();
    }
}
