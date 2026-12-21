// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Base} from "./Base.t.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {CardRedeemer} from "../src/CardRedeemer.sol";
import {Burner} from "../src/token/Burner.sol";
import {Governed} from "../src/Governed.sol";
import {ICardRedeemer} from "../src/interfaces/ICardRedeemer.sol";
import {ICanonicalStockRegistry} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "../src/interfaces/ISwapRouter.sol";

/// @notice Deploy-time refusals: no contract is built with a zero address in a role, and wiring happens once.
contract ConstructorsTest is Base {
    function test_escrow_zeroAddressesRefused() public {
        ISignatureTransfer p2 = ISignatureTransfer(permit2);
        vm.expectRevert(Governed.ZeroAddress.selector);
        new GiftEscrow(registry, ISwapRouter(address(0)), fees, p2, address(splitter), 7 days, 90 days, 180 days, 5 days);
        vm.expectRevert(Governed.ZeroAddress.selector);
        new GiftEscrow(registry, router, fees, p2, address(0), 7 days, 90 days, 180 days, 5 days);
        vm.expectRevert(Governed.ZeroAddress.selector);
        new GiftEscrow(ICanonicalStockRegistry(address(0)), router, fees, p2, address(splitter), 7 days, 90 days, 180 days, 5 days);
    }

    function test_escrow_wireOnceByDeployerOnly() public {
        GiftEscrow e =
            new GiftEscrow(registry, router, fees, ISignatureTransfer(permit2), address(splitter), 7 days, 90 days, 180 days, 5 days);
        vm.expectRevert(Governed.ZeroAddress.selector);
        e.wire(ICardRedeemer(address(0)), address(0), address(0));
        vm.prank(stranger);
        vm.expectRevert(GiftEscrow.AlreadyWired.selector);
        e.wire(redeemer, address(0), address(0));
        e.wire(redeemer, address(0), address(0));
        vm.expectRevert(GiftEscrow.AlreadyWired.selector);
        e.wire(redeemer, address(0), address(0));
    }

    function test_redeemer_zeroAddressesRefused() public {
        vm.expectRevert(Governed.ZeroAddress.selector);
        new CardRedeemer(registry, router, fees, address(splitter), address(0), 24 hours, 2 hours);
        vm.expectRevert(Governed.ZeroAddress.selector);
        new CardRedeemer(registry, router, fees, address(0), address(escrow), 24 hours, 2 hours);
    }

    function test_burner_zeroUsdgRefused() public {
        vm.expectRevert(Governed.ZeroAddress.selector);
        new Burner(registry, IERC20(address(0)));
    }

    function test_redeemer_fulfilOperatorOnly() public {
        vm.prank(stranger);
        vm.expectRevert(CardRedeemer.NotOperator.selector);
        redeemer.fulfil(1, bytes32(0));
    }
}
