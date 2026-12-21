// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {SwapRouter} from "../src/SwapRouter.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {FeeSplitter} from "../src/FeeSplitter.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {CardRedeemer} from "../src/CardRedeemer.sol";
import {GroupGift} from "../src/GroupGift.sol";
import {RecurringGift} from "../src/RecurringGift.sol";
import {SpecConstants} from "../src/libraries/SpecConstants.sol";
import {DeploySettings} from "./DeploySettings.sol";

/// @notice Read-only post-deploy check (no broadcast). Compares the live chain with deployments/<chain>.json and the
///         spec: wiring, immutables, delays, timelock roles after hand-off, every scheduled activation, pool and setting,
///         fee ceilings and the fixed split. Prints one line per check and reverts on the first failure.
///         Usage: DEPLOYER=<address> forge script script/CheckDeploy.s.sol --rpc-url <rpc>
contract CheckDeploy is Script {
    using stdJson for string;

    uint256 internal passed;

    function run() external {
        string memory j = vm.readFile(string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json"));
        DeploySettings.Delays memory d = block.chainid == DeploySettings.MAINNET
            ? DeploySettings.mainnet()
            : DeploySettings.testPreset(j.readString(".preset"));
        address deployer = vm.envAddress("DEPLOYER");

        TimelockController t = TimelockController(payable(j.readAddress(".timelock")));
        CanonicalStockRegistry reg = CanonicalStockRegistry(j.readAddress(".registry"));
        SwapRouter router = SwapRouter(j.readAddress(".router"));
        FeeSchedule fees = FeeSchedule(j.readAddress(".fees"));
        FeeSplitter split = FeeSplitter(j.readAddress(".splitter"));
        GiftEscrow escrow = GiftEscrow(j.readAddress(".escrow"));
        CardRedeemer red = CardRedeemer(j.readAddress(".redeemer"));
        GroupGift group = GroupGift(j.readAddress(".group"));
        RecurringGift plan = RecurringGift(j.readAddress(".recurring"));
        address admin = j.readAddress(".adminSafe");

        // ------------------------------------------------------------ code everywhere
        string[10] memory names =
            ["timelock", "registry", "router", "fees", "splitter", "burner", "escrow", "redeemer", "group", "recurring"];
        for (uint256 i; i < names.length; ++i) {
            _ok(j.readAddress(string.concat(".", names[i])).code.length > 0, string.concat(names[i], " has code"));
        }
        _ok(admin.code.length > 0, "admin multisig is a contract");

        // ------------------------------------------------------------ timelock after hand-off
        _ok(t.getMinDelay() == d.timelock, "timelock delay is the chain's setting");
        _ok(t.hasRole(t.PROPOSER_ROLE(), admin) && t.hasRole(t.EXECUTOR_ROLE(), admin), "admin multisig proposes and executes");
        _ok(!t.hasRole(t.PROPOSER_ROLE(), deployer), "deployer is not a proposer");
        _ok(!t.hasRole(t.EXECUTOR_ROLE(), deployer), "deployer is not an executor");
        _ok(!t.hasRole(t.CANCELLER_ROLE(), deployer), "deployer is not a canceller");
        _ok(!t.hasRole(t.DEFAULT_ADMIN_ROLE(), deployer), "deployer is not timelock admin");
        _ok(!t.hasRole(t.DEFAULT_ADMIN_ROLE(), admin), "admin multisig is not timelock admin");
        _ok(!t.hasRole(t.EXECUTOR_ROLE(), address(0)), "execution is not open to anyone");

        // ------------------------------------------------------------ governance and wiring
        _ok(reg.timelock() == address(t), "registry timelock");
        _ok(reg.isGuardian(j.readAddress(".guardian1")) && reg.isGuardian(j.readAddress(".guardian2")), "guardians");
        _ok(reg.usdg() == j.readAddress(".usdg") && reg.v3Factory() == j.readAddress(".v3Factory"), "registry USDG and v3 factory");
        _ok(address(router.registry()) == address(reg) && address(router.poolManager()) == j.readAddress(".poolManager"), "router registry and PoolManager");
        _ok(router.sequencerGrace() == d.sequencerGrace, "router sequencer grace");
        _ok(router.multiplierWindow() == d.multiplierWindow, "router multiplier window");
        _ok(router.maxHeldAge() == d.maxHeldAge, "router maxHeldAge");
        _ok(router.wired(), "router wired");
        _ok(
            router.isCaller(address(escrow)) && router.isCaller(address(group)) && router.isCaller(address(plan))
                && router.isCaller(address(red)) && router.isCaller(j.readAddress(".burner")),
            "router callers: escrow, pot, plan, redeemer, burner"
        );
        _ok(
            address(escrow.cardRedeemer()) == address(red) && escrow.groupGift() == address(group)
                && escrow.recurringGift() == address(plan),
            "escrow wiring"
        );
        _ok(
            address(escrow.registry()) == address(reg) && address(escrow.router()) == address(router)
                && address(escrow.fees()) == address(fees) && address(escrow.permit2()) == j.readAddress(".permit2")
                && escrow.feeSplitter() == address(split),
            "escrow immutables"
        );
        _ok(
            escrow.expiryMin() == d.giftExpiryMin && escrow.expiryMax() == d.giftExpiryMax
                && escrow.extendLimit() == d.extendLimit && escrow.executeBuyLimit() == d.executeBuyLimit,
            "escrow delays"
        );
        _ok(red.escrow() == address(escrow) && red.feeSplitter() == address(split), "redeemer immutables");
        _ok(red.queueDelay() == d.queuedConversion && red.refundTimeout() == d.orderRefundTimeout, "redeemer delays");
        _ok(group.potVoid() == d.potVoid && plan.planPeriodMin() == d.planPeriodMin, "pot and plan delays");

        // ------------------------------------------------------------ fixed split and fee ceilings
        _ok(
            split.operations() == j.readAddress(".operations") && split.treasury() == j.readAddress(".treasury")
                && split.perksPool() == j.readAddress(".perksPool") && split.burner() == j.readAddress(".burner"),
            "splitter destinations"
        );
        (uint256 o, uint256 tr, uint256 p, uint256 b) = split.split(10_000);
        _ok(o == 8000 && tr == 1000 && p == 500 && b == 500, "split 8000 / 1000 / 500 / 500");
        _ok(fees.spreadBps() <= SpecConstants.SPREAD_CEILING_BPS, "spread within ceiling");
        FeeSchedule.FlatTier[] memory ft = fees.flatTiers();
        for (uint256 i; i < ft.length; ++i) {
            _ok(ft[i].feeUsdg <= SpecConstants.FLAT_FEE_CEILING_USDG, "flat fee tier within ceiling");
        }
        FeeSchedule.CardTier[] memory ct = fees.cardTiers();
        for (uint256 i; i < ct.length; ++i) {
            _ok(ct[i].bps <= SpecConstants.CARD_FEE_CEILING_BPS, "card fee tier within ceiling");
        }

        // ------------------------------------------------------------ every scheduled configuration is live
        address[] memory targets = j.readAddressArray(".batchTargets");
        bytes[] memory payloads = j.readBytesArray(".batchPayloads");
        _ok(
            t.isOperationDone(
                t.hashOperationBatch(targets, new uint256[](targets.length), payloads, bytes32(0), j.readBytes32(".batchSalt"))
            ),
            "first configuration executed"
        );
        for (uint256 i; i < payloads.length; ++i) {
            bytes4 sel = bytes4(payloads[i]);
            bytes memory args = _args(payloads[i]);
            if (sel == CanonicalStockRegistry.activate.selector) {
                (address token, R.TokenConfig memory c) = abi.decode(args, (address, R.TokenConfig));
                _ok(reg.status(token) == R.Status.ACTIVE, "token ACTIVE");
                _ok(keccak256(abi.encode(reg.config(token))) == keccak256(abi.encode(c)), "token config as scheduled");
            } else if (sel == CanonicalStockRegistry.addPool.selector) {
                (address token, R.Pool memory pl) = abi.decode(args, (address, R.Pool));
                bytes32 id = pl.venue == R.Venue.V3 ? bytes32(uint256(uint160(pl.v3Pool))) : keccak256(abi.encode(pl.v4Key));
                _ok(keccak256(abi.encode(reg.pool(token, id))) == keccak256(abi.encode(pl)), "pool allowlisted as scheduled");
            } else if (sel == CanonicalStockRegistry.setCalendar.selector) {
                (address token, uint256 openHours, R.Closure[] memory list) =
                    abi.decode(args, (address, uint256, R.Closure[]));
                _ok(reg.config(token).openHours == openHours, "calendar session hours as scheduled");
                _ok(
                    keccak256(abi.encode(reg.closures(token))) == keccak256(abi.encode(list)),
                    "calendar holidays as scheduled"
                );
            } else if (sel == CanonicalStockRegistry.setSettings.selector) {
                (address seq, uint256 live, uint256 held, address signer, uint256 mn, uint256 mx, address gs) =
                    abi.decode(args, (address, uint256, uint256, address, uint256, uint256, address));
                _ok(
                    reg.sequencerFeed() == seq && reg.liveBandBps() == live && reg.heldBandBps() == held
                        && reg.policySigner() == signer && reg.giftUsdgMin() == mn && reg.giftUsdgMax() == mx
                        && reg.guardSigner() == gs,
                    "registry settings as scheduled"
                );
                _ok(gs != address(0), "guard signer set (guarded gifts possible)");
            } else if (sel == CardRedeemer.setSettings.selector) {
                (address os, address op, address sw, uint256 ic, uint256 fc) =
                    abi.decode(args, (address, address, address, uint256, uint256));
                _ok(
                    red.orderSigner() == os && red.fulfilmentOperator() == op && red.settlementWallet() == sw
                        && red.instantCapUsdg() == ic && red.fulfilCap24h() == fc,
                    "redeemer settings as scheduled"
                );
            }
        }
        _ok(!escrow.paused() && !red.paused() && !group.paused() && !plan.paused(), "entries open (nothing paused)");
        console2.log(string.concat("check-deploy: PASS (", vm.toString(passed), " checks)"));
    }

    function _ok(bool cond, string memory what) internal {
        require(cond, string.concat("check-deploy FAIL: ", what));
        passed++;
        console2.log(string.concat("ok  ", what));
    }

    function _args(bytes memory payload) internal pure returns (bytes memory a) {
        a = new bytes(payload.length - 4);
        for (uint256 i; i < a.length; ++i) {
            a[i] = payload[i + 4];
        }
    }
}
