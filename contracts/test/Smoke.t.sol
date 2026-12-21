// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Base} from "./Base.t.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";

contract SmokeTest is Base {
    function test_smoke_stockGiftKeep() public {
        uint256 id = _createStockGift(_params(claimKey), _legs1(address(nvda), 1e18), 180e6);
        _claimKeep(id, recipient);
        assertEq(nvda.balanceOf(recipient), 1e18);
    }

    function test_smoke_usdgGiftV3AndV4() public {
        uint256 a = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 54e6, nvdaPool), false);
        uint256 b = _createUsdgGift(_params(claimKey), _buyLegs1(address(nvda), 54e6, nvdaV4Pool), false);
        IGiftEscrow.Leg[] memory la = escrow.giftLegs(a);
        IGiftEscrow.Leg[] memory lb = escrow.giftLegs(b);
        emit log_named_uint("v3 raw", la[0].raw);
        emit log_named_uint("v4 raw", lb[0].raw);
        assertGt(la[0].raw, 0.29e18);
        assertGt(lb[0].raw, 0.29e18);
    }
}
