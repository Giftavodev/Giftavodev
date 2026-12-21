// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {SwapRouter} from "../src/SwapRouter.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {FeeSplitter} from "../src/FeeSplitter.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {CardRedeemer} from "../src/CardRedeemer.sol";
import {GroupGift} from "../src/GroupGift.sol";
import {RecurringGift} from "../src/RecurringGift.sol";
import {Burner} from "../src/token/Burner.sol";
import {IPerksLock} from "../src/interfaces/IPerksLock.sol";
import {DeploySettings} from "./DeploySettings.sol";

/// @notice Shared by the testnet and mainnet deploy scripts. Deploys the Lane A contracts, wires them once, and schedules
///         the first configuration on the timelock as one batch. The deployer holds the proposer and executor roles
///         only until `ExecuteConfig` runs the batch after the timelock delay and hands off: from then on the admin
///         multisig is the only proposer and executor, and the deployer holds nothing (SPEC_NOTES S-015).
abstract contract DeployCore is Script {
    struct Roles {
        address adminSafe; // proposer and executor on the timelock
        address treasury; // FeeSplitter 1000
        address operations; // FeeSplitter 8000
        address perksPool; // FeeSplitter 500
        address settlement; // card settlement wallet
        address guardian1;
        address guardian2;
        address policySigner;
        address guardSigner; // the email-code guard (S-035)
        address orderSigner;
        address fulfilmentOperator;
        address perksLock; // zero until $GFTV exists
    }

    struct External {
        address usdg;
        address permit2;
        address v3Factory;
        address poolManager;
        address sequencerFeed;
    }

    /// @dev Numbers the spec leaves to the timelock (working numbers where the spec gives them).
    struct Numbers {
        uint256 liveBandBps;
        uint256 heldBandBps;
        uint256 giftUsdgMin;
        uint256 giftUsdgMax;
        uint256 instantCapUsdg;
        uint256 fulfilCap24h;
        uint256 minContribution;
        uint256 spreadBps;
        FeeSchedule.FlatTier[] flat;
        FeeSchedule.CardTier[] card;
    }

    struct Listing {
        string ticker;
        address token;
        R.TokenConfig cfg;
        R.Pool[] pools;
    }

    struct Core {
        address timelock;
        address registry;
        address router;
        address fees;
        address splitter;
        address burner;
        address escrow;
        address redeemer;
        address group;
        address recurring;
    }

    struct Batch {
        address[] targets;
        uint256[] values;
        bytes[] payloads;
        bytes32 salt;
        uint256 readyAt;
    }

    /// @dev Deploys and wires. Called inside a broadcast by the deployer.
    function _deployCore(
        address deployer,
        DeploySettings.Delays memory d,
        Roles memory roles,
        External memory ext,
        Numbers memory n
    ) internal returns (Core memory c) {
        address[] memory proposers = new address[](2);
        proposers[0] = roles.adminSafe;
        proposers[1] = deployer; // removed by ExecuteConfig
        address[] memory executors = new address[](2);
        executors[0] = roles.adminSafe;
        executors[1] = deployer; // removed by ExecuteConfig
        c.timelock = address(new TimelockController(d.timelock, proposers, executors, deployer));

        address[] memory guardians = new address[](2);
        guardians[0] = roles.guardian1;
        guardians[1] = roles.guardian2;
        CanonicalStockRegistry registry = new CanonicalStockRegistry(c.timelock, ext.usdg, ext.v3Factory, guardians);
        c.registry = address(registry);
        SwapRouter router =
            new SwapRouter(registry, IPoolManager(ext.poolManager), d.sequencerGrace, d.multiplierWindow, d.maxHeldAge);
        c.router = address(router);
        FeeSchedule fees = new FeeSchedule(registry, n.flat, n.spreadBps, n.card);
        c.fees = address(fees);
        Burner burner = new Burner(registry, IERC20(ext.usdg));
        c.burner = address(burner);
        c.splitter = address(
            new FeeSplitter(IERC20(ext.usdg), roles.operations, roles.treasury, roles.perksPool, address(burner))
        );
        GiftEscrow escrow = new GiftEscrow(
            registry,
            router,
            fees,
            ISignatureTransfer(ext.permit2),
            c.splitter,
            d.giftExpiryMin,
            d.giftExpiryMax,
            d.extendLimit,
            d.executeBuyLimit
        );
        c.escrow = address(escrow);
        CardRedeemer redeemer =
            new CardRedeemer(registry, router, fees, c.splitter, address(escrow), d.queuedConversion, d.orderRefundTimeout);
        c.redeemer = address(redeemer);
        c.group = address(
            new GroupGift(
                registry, escrow, router, fees, ISignatureTransfer(ext.permit2), c.splitter, d.potVoid, n.minContribution
            )
        );
        c.recurring = address(
            new RecurringGift(registry, escrow, router, fees, IAllowanceTransfer(ext.permit2), c.splitter, d.planPeriodMin)
        );

        // set-once wiring by the deployer; neither can ever change again
        escrow.wire(redeemer, c.group, c.recurring);
        address[] memory callers = new address[](5);
        callers[0] = c.escrow;
        callers[1] = c.group;
        callers[2] = c.recurring;
        callers[3] = c.redeemer;
        callers[4] = c.burner;
        router.wire(callers);
    }

    /// @dev The first configuration, as one timelock batch.
    /// @notice The exchange calendar of the launch feeds (SPEC_NOTES N-010): Chainlink's US_Equities_24/5 session as a
    ///         weekly bitmap of UTC hours, and the NYSE holidays as closures. Generated by packages/config/calendar.ts.
    function _calendar() internal view returns (uint256 openHours, R.Closure[] memory holidays) {
        string memory f = vm.readFile(string.concat(vm.projectRoot(), "/calendar/us-equities-24x5.json"));
        openHours = vm.parseUint(stdJson.readString(f, ".openHours"));
        string[] memory starts = stdJson.readStringArray(f, ".closureStarts");
        string[] memory ends = stdJson.readStringArray(f, ".closureEnds");
        holidays = new R.Closure[](starts.length);
        for (uint256 i; i < starts.length; ++i) {
            holidays[i] = R.Closure({start: uint64(vm.parseUint(starts[i])), end: uint64(vm.parseUint(ends[i]))});
        }
    }

    function _configBatch(
        Core memory c,
        Roles memory roles,
        External memory ext,
        Numbers memory n,
        Listing[] memory l,
        R.Closure[] memory holidays
    ) internal pure returns (Batch memory b) {
        uint256 count = 2 + (roles.perksLock != address(0) ? 1 : 0);
        for (uint256 i; i < l.length; ++i) {
            count += 2 + l[i].pools.length;
        }
        b.targets = new address[](count);
        b.values = new uint256[](count);
        b.payloads = new bytes[](count);
        uint256 k;
        (b.targets[k], b.payloads[k++]) = (
            c.registry,
            abi.encodeCall(
                CanonicalStockRegistry.setSettings,
                (
                    ext.sequencerFeed,
                    n.liveBandBps,
                    n.heldBandBps,
                    roles.policySigner,
                    n.giftUsdgMin,
                    n.giftUsdgMax,
                    roles.guardSigner
                )
            )
        );
        for (uint256 i; i < l.length; ++i) {
            (b.targets[k], b.payloads[k++]) =
                (c.registry, abi.encodeCall(CanonicalStockRegistry.activate, (l[i].token, l[i].cfg)));
            // the session (already in cfg.openHours) and the exchange holidays, set by the timelock
            (b.targets[k], b.payloads[k++]) = (
                c.registry,
                abi.encodeCall(CanonicalStockRegistry.setCalendar, (l[i].token, l[i].cfg.openHours, holidays))
            );
            for (uint256 j; j < l[i].pools.length; ++j) {
                (b.targets[k], b.payloads[k++]) =
                    (c.registry, abi.encodeCall(CanonicalStockRegistry.addPool, (l[i].token, l[i].pools[j])));
            }
        }
        (b.targets[k], b.payloads[k++]) = (
            c.redeemer,
            abi.encodeCall(
                CardRedeemer.setSettings,
                (roles.orderSigner, roles.fulfilmentOperator, roles.settlement, n.instantCapUsdg, n.fulfilCap24h)
            )
        );
        if (roles.perksLock != address(0)) {
            (b.targets[k], b.payloads[k++]) =
                (c.fees, abi.encodeCall(FeeSchedule.setPerksLock, (IPerksLock(roles.perksLock))));
        }
        b.salt = keccak256(abi.encode("giftavo first configuration", c.registry));
    }

    function _schedule(Core memory c, Batch memory b, uint256 delay) internal {
        TimelockController(payable(c.timelock)).scheduleBatch(b.targets, b.values, b.payloads, bytes32(0), b.salt, delay);
        b.readyAt = block.timestamp + delay;
    }

    // ================================================================= deployment record

    function _recordPath() internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), ".json");
    }

    function _writeRecord(Core memory c, Roles memory roles, External memory ext, Listing[] memory l, Batch memory b)
        internal
    {
        string memory o = "deployment";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeUint(o, "deployedAtBlock", block.number);
        vm.serializeString(o, "commit", vm.envOr("GIT_COMMIT", string("unknown")));
        vm.serializeString(
            o, "preset", block.chainid == 4663 ? string("mainnet") : vm.envOr("TESTNET_PRESET", string("auto"))
        );
        vm.serializeAddress(o, "timelock", c.timelock);
        vm.serializeAddress(o, "registry", c.registry);
        vm.serializeAddress(o, "router", c.router);
        vm.serializeAddress(o, "fees", c.fees);
        vm.serializeAddress(o, "splitter", c.splitter);
        vm.serializeAddress(o, "burner", c.burner);
        vm.serializeAddress(o, "escrow", c.escrow);
        vm.serializeAddress(o, "redeemer", c.redeemer);
        vm.serializeAddress(o, "group", c.group);
        vm.serializeAddress(o, "recurring", c.recurring);
        vm.serializeAddress(o, "usdg", ext.usdg);
        vm.serializeAddress(o, "permit2", ext.permit2);
        vm.serializeAddress(o, "v3Factory", ext.v3Factory);
        vm.serializeAddress(o, "poolManager", ext.poolManager);
        vm.serializeAddress(o, "sequencerFeed", ext.sequencerFeed);
        vm.serializeAddress(o, "adminSafe", roles.adminSafe);
        vm.serializeAddress(o, "treasury", roles.treasury);
        vm.serializeAddress(o, "operations", roles.operations);
        vm.serializeAddress(o, "perksPool", roles.perksPool);
        vm.serializeAddress(o, "settlement", roles.settlement);
        vm.serializeAddress(o, "guardian1", roles.guardian1);
        vm.serializeAddress(o, "guardian2", roles.guardian2);
        vm.serializeAddress(o, "policySigner", roles.policySigner);
        vm.serializeAddress(o, "guardSigner", roles.guardSigner);
        vm.serializeAddress(o, "orderSigner", roles.orderSigner);
        vm.serializeAddress(o, "fulfilmentOperator", roles.fulfilmentOperator);
        vm.serializeAddress(o, "perksLock", roles.perksLock);
        string[] memory tickers = new string[](l.length);
        address[] memory tokens = new address[](l.length);
        address[] memory feeds = new address[](l.length);
        for (uint256 i; i < l.length; ++i) {
            tickers[i] = l[i].ticker;
            tokens[i] = l[i].token;
            feeds[i] = l[i].cfg.feed;
        }
        vm.serializeString(o, "tickers", tickers);
        vm.serializeAddress(o, "tokens", tokens);
        vm.serializeAddress(o, "feeds", feeds);
        vm.serializeAddress(o, "batchTargets", b.targets);
        vm.serializeBytes(o, "batchPayloads", b.payloads);
        vm.serializeBytes32(o, "batchSalt", b.salt);
        string memory out = vm.serializeUint(o, "batchReadyAt", b.readyAt);
        vm.writeJson(out, _recordPath());
    }
}
