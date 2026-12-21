// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";

import {Base} from "../Base.t.sol";
import {DeployCore} from "../../script/DeployCore.sol";
import {DeploySettings} from "../../script/DeploySettings.sol";
import {PaymasterCore, IVerifyingPaymasterV06} from "../../script/PaymasterCore.sol";
import {SafeCore, ISafe} from "../../script/SafeCore.sol";
import {FeeSchedule} from "../../src/FeeSchedule.sol";
import {CanonicalStockRegistry} from "../../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../../src/interfaces/ICanonicalStockRegistry.sol";
import {SwapRouter} from "../../src/SwapRouter.sol";
import {FeeSplitter} from "../../src/FeeSplitter.sol";
import {Burner} from "../../src/token/Burner.sol";
import {GiftEscrow} from "../../src/GiftEscrow.sol";
import {IGiftEscrow} from "../../src/interfaces/IGiftEscrow.sol";
import {CardRedeemer} from "../../src/CardRedeemer.sol";
import {ICardRedeemer} from "../../src/interfaces/ICardRedeemer.sol";
import {GroupGift} from "../../src/GroupGift.sol";
import {RecurringGift} from "../../src/RecurringGift.sol";
import {EntryPermits} from "../../src/libraries/EntryPermits.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {ISwapRouter} from "../../src/interfaces/ISwapRouter.sol";
import {MockUSDG} from "../mocks/MockUSDG.sol";
import {MockStockToken} from "../mocks/MockStockToken.sol";

interface IV3Pool {
    function token0() external view returns (address);
    function liquidity() external view returns (uint128);
    function slot0() external view returns (uint160, int24, uint16, uint16, uint16, uint8, bool);
}

interface IV3FactoryLookup {
    function getPool(address a, address b, uint24 fee) external view returns (address);
}

interface ICoinbaseFactory {
    function getAddress(bytes[] calldata owners, uint256 nonce) external view returns (address);
}

/// @notice Deploys exactly as the deploy scripts do (DeployCore: timelock, wiring, the first configuration as one
///         timelock batch), from inside a test, so the rehearsal needs no broadcast and no key.
contract RehearsalDeployer is DeployCore, PaymasterCore, SafeCore {
    function deploy(
        DeploySettings.Delays memory d,
        Roles memory roles,
        External memory ext,
        Numbers memory n,
        Listing[] memory l
    ) external returns (Core memory c, Batch memory b) {
        c = _deployCore(address(this), d, roles, ext, n);
        (, R.Closure[] memory holidays) = _calendar();
        b = _configBatch(c, roles, ext, n, l, holidays);
        _schedule(c, b, d.timelock);
    }

    function calendar() external view returns (uint256 openHours, R.Closure[] memory holidays) {
        return _calendar();
    }

    /// @dev As MakeSafes.runMainnet: the five multisigs, 2 of 3 of the same three owners, sent by the deployer.
    function makeSafes(address[] memory owners) external returns (address[5] memory safes) {
        _requireThreeOwners(owners);
        _requireSafeContracts();
        bytes memory init = _safeInit(owners);
        string[5] memory names = ["admin", "treasury", "operations", "perks-pool", "settlement"];
        for (uint256 i; i < 5; ++i) safes[i] = _makeSafe(init, _safeSalt(block.chainid, names[i]));
    }

    /// @dev As DeployPaymaster on mainnet (step 4b): deploy, deposit, ownership to the admin multisig.
    function paymaster(bytes memory creation, address signer, address adminSafe) external payable returns (address) {
        _checkPaymaster(block.chainid, DeploySettings.MAINNET, msg.value, adminSafe);
        return _deployPaymaster(creation, signer, msg.value, adminSafe);
    }

    /// @dev As ExecuteConfig: run the batch, then the deployer gives up every timelock role.
    function execute(address timelock, Batch memory b) external {
        TimelockController t = TimelockController(payable(timelock));
        t.executeBatch(b.targets, b.values, b.payloads, bytes32(0), b.salt);
        t.revokeRole(t.PROPOSER_ROLE(), address(this));
        t.revokeRole(t.EXECUTOR_ROLE(), address(this));
        t.revokeRole(t.CANCELLER_ROLE(), address(this));
        t.renounceRole(t.DEFAULT_ADMIN_ROLE(), address(this));
    }
}

/// @notice E1: the mainnet-fork rehearsal of F1 to F12 (Backend 13), read-only and local.
///         Runs against REHEARSAL_RPC, which must be a local anvil fork of 4663 on 127.0.0.1
///         (scripts/rehearsal/run.sh starts one); without it every test is skipped. Nothing is sent to mainnet.
///         Real: USDG, the six Stock Tokens, Permit2, the Uniswap v3 USDG pools, the Chainlink feed contracts and the
///         Coinbase account factory. Every delay is the exact spec value (DeploySettings.mainnet(), N-009 line 3),
///         including the 48 hour timelock before the first configuration; the clock is jumped, never waited on.
///         Two things a fork cannot do are stated where they happen: a jumped clock gets no new feed rounds, so after
///         each jump the real feed's answer is pinned to the real pool's price at that moment. As on mainnet, no
///         sequencer uptime feed is set, so router guard 2 is skipped (N-018).
contract Rehearsal4663Test is Base, PaymasterCore {
    RehearsalDeployer internal rehearsalDeployer;
    address[] internal safeOwners;
    address[5] internal safes; // admin, treasury, operations, perks pool, settlement
    uint256 internal safesGas;
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant V3_FACTORY = 0x1f7d7550B1b028f7571E69A784071F0205FD2EfA;
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;
    address internal constant ACCOUNT_FACTORY = 0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842;
    uint256 internal constant SPEND_ALL = type(uint256).max;

    string[6] internal tickers = ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"];
    address[6] internal tokens = [
        0x117cc2133c37B721F49dE2A7a74833232B3B4C0C,
        0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC,
        0xD5f3879160bc7c32ebb4dC785F8a4F505888de68,
        0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3,
        0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35,
        0x322F0929c4625eD5bAd873c95208D54E1c003b2d
    ];
    address[6] internal feeds = [
        0x319724394D3A0e3669269846abE664Cd621f9f6A,
        0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15,
        0x80901d846d5D7B030F26B480776EE3b29374C2ae,
        0xF6f373a037c30F0e5010d854385cA89185AE638b,
        0x7C38C00C30BEe9378381E7B6135d7283356D71b1,
        0x4A1166a659A55625345e9515b32adECea5547C38
    ];
    address[6] internal pools;
    address internal keeper = makeAddr("keeper");
    address internal adminMultisig = makeAddr("admin-multisig");
    address internal account; // the recipient's passkey account (counterfactual)
    uint256 internal constant NVDA = 1;
    uint256 internal constant SPY = 0;

    function setUp() public override {
        string memory rpc = vm.envOr("REHEARSAL_RPC", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        require(_isLocal(rpc), "REHEARSAL_RPC must be a local fork on 127.0.0.1");
        vm.createSelectFork(rpc);
        require(block.chainid == DeploySettings.MAINNET, "REHEARSAL_RPC is not a fork of 4663");
        require(USDG.code.length > 0 && ACCOUNT_FACTORY.code.length > 0, "fork has no mainnet state");

        // keys from unique labels: short well-known keys have live accounts on 4663, some with EIP-7702 code
        policyPk = uint256(keccak256("giftavo rehearsal policy signer"));
        guardPk = uint256(keccak256("giftavo rehearsal guard signer"));
        orderPk = uint256(keccak256("giftavo rehearsal order signer"));
        claimPk = uint256(keccak256("giftavo rehearsal link key"));
        senderPk = uint256(keccak256("giftavo rehearsal sender"));
        policySigner = vm.addr(policyPk);
        guardSigner = vm.addr(guardPk);
        orderSigner = vm.addr(orderPk);
        claimKey = vm.addr(claimPk);
        sender = vm.addr(senderPk);

        d = DeploySettings.mainnet();
        DeploySettings.check(DeploySettings.MAINNET, d, DeploySettings.MAINNET); // every delay is the spec's

        usdg = MockUSDG(USDG); // only its ERC-20 surface is used: it is the real USDG
        nvda = MockStockToken(tokens[NVDA]);
        spy = MockStockToken(tokens[SPY]);
        permit2 = PERMIT2;

        RehearsalDeployer deployer = new RehearsalDeployer();
        rehearsalDeployer = deployer;
        // before the core deploy: the five multisigs (N-024), sent by the deployer from the canonical 1.4.1 multisig
        // contracts on mainnet; the core deploy then uses them as admin, treasury, operations, perks pool, settlement
        for (uint256 i; i < 3; ++i) safeOwners.push(vm.addr(uint256(keccak256(abi.encodePacked("giftavo rehearsal owner", i)))));
        uint256 g0 = gasleft();
        safes = deployer.makeSafes(safeOwners);
        safesGas = g0 - gasleft();
        (adminMultisig, treasury, operations, perksPool, settlement) = (safes[0], safes[1], safes[2], safes[3], safes[4]);
        (DeployCore.Core memory c, DeployCore.Batch memory b) =
            deployer.deploy(d, _roles(), _external(), _numbers(), _listings(deployer));
        timelock = c.timelock;
        registry = CanonicalStockRegistry(c.registry);
        router = SwapRouter(c.router);
        fees = FeeSchedule(c.fees);
        splitter = FeeSplitter(c.splitter);
        burner = Burner(c.burner);
        escrow = GiftEscrow(c.escrow);
        redeemer = CardRedeemer(c.redeemer);
        group = GroupGift(c.group);
        recurring = RecurringGift(c.recurring);

        // the first configuration waits the full 48 hour timelock: one second early is refused
        assertEq(b.readyAt, vm.getBlockTimestamp() + 48 hours);
        vm.warp(b.readyAt - 1);
        _pinAll();
        vm.expectRevert();
        deployer.execute(timelock, b);
        vm.warp(b.readyAt);
        _pinAll();
        deployer.execute(timelock, b);
        TimelockController t = TimelockController(payable(timelock));
        assertFalse(t.hasRole(t.PROPOSER_ROLE(), address(deployer)), "deployer gave up its roles");
        assertTrue(t.hasRole(t.PROPOSER_ROLE(), adminMultisig));
        for (uint256 i; i < 6; ++i) {
            assertEq(uint8(registry.status(tokens[i])), uint8(R.Status.ACTIVE), tickers[i]);
        }
        nvdaPool = bytes32(uint256(uint160(pools[NVDA])));
        spyPool = bytes32(uint256(uint160(pools[SPY])));
        _toOpen();

        bytes[] memory owners = new bytes[](1);
        owners[0] = abi.encode(uint256(keccak256("rehearsal passkey x")), uint256(keccak256("rehearsal passkey y")));
        account = ICoinbaseFactory(ACCOUNT_FACTORY).getAddress(owners, 0);
        assertEq(account.code.length, 0, "counterfactual: no code until first use");
        recipient = account;

        deal(USDG, sender, 20_000e6);
        vm.prank(sender);
        IERC20(USDG).approve(PERMIT2, type(uint256).max);
    }

    // ================================================================= the paymaster, after the core deploy

    /// The five multisigs made before the core deploy: real Safes on the fork, each 2 of 3 of the same three owners,
    /// the deployer not among them. Logs the gas of their creation (the gas plan's figure).
    function test_rehearsal_fiveMultisigs() public view {
        for (uint256 i; i < 5; ++i) {
            ISafe sf = ISafe(safes[i]);
            assertGt(safes[i].code.length, 0, "multisig on chain");
            assertEq(sf.getThreshold(), 2, "2 of 3");
            address[] memory o = sf.getOwners();
            assertEq(o.length, 3, "three owners");
            for (uint256 j; j < 3; ++j) assertTrue(sf.isOwner(safeOwners[j]), "the same three owners");
            assertFalse(sf.isOwner(address(rehearsalDeployer)), "the deployer is not an owner");
        }
        assertEq(splitter.operations(), safes[2], "operations multisig in the FeeSplitter");
        assertEq(splitter.treasury(), safes[1], "treasury multisig in the FeeSplitter");
        assertEq(splitter.perksPool(), safes[3], "perks pool multisig in the FeeSplitter");
        assertEq(redeemer.settlementWallet(), safes[4], "settlement multisig in the CardRedeemer");
        console2.log("five multisigs created, gas", safesGas);
    }

    /// RUNBOOKS section 1, step 4b: after the core deploy and its first configuration, the deployer deploys the
    /// verifying paymaster through the same path as DeployPaymaster.s.sol (mainnet guard: CONFIRM_MAINNET=4663, a given
    /// deposit, the admin multisig as new owner), makes the EntryPoint deposit of the gas plan and hands the paymaster
    /// to the admin multisig in the same step. Then the deployer owns nothing: no timelock role, not the paymaster,
    /// not an owner of any multisig.
    function test_rehearsal_paymaster_afterCore_deposit_deployerOwnsNothing() public {
        uint256 dep = 2_574_000_000_000_000; // 0.002574 ETH
        address pmSigner = vm.addr(uint256(keccak256("giftavo rehearsal paymaster signer")));
        assertTrue(address(registry).code.length > 0 && address(escrow).code.length > 0, "core deployed first");
        vm.deal(address(this), dep);
        uint256 g0 = gasleft();
        address pm = rehearsalDeployer.paymaster{value: dep}(vm.getCode("out-aa06/VerifyingPaymaster.sol/VerifyingPaymaster.json"), pmSigner, adminMultisig);
        console2.log("paymaster step gas (deploy, deposit, ownership)", g0 - gasleft());
        assertGt(pm.code.length, 0, "paymaster on chain");
        assertEq(IVerifyingPaymasterV06(pm).verifyingSigner(), pmSigner, "signer is the paymaster-signer");
        assertEq(IVerifyingPaymasterV06(pm).getDeposit(), dep, "deposit read from the paymaster");
        (bool ok, bytes memory r) = ENTRY_POINT_V06.staticcall(abi.encodeWithSignature("balanceOf(address)", pm));
        assertTrue(ok);
        assertEq(abi.decode(r, (uint256)), dep, "deposit read from the EntryPoint");
        _assertDeployerOwnsNothing(address(rehearsalDeployer), pm);
        // a refill still works from anyone (deposit() is open); taking the deposit out needs the multisig
        vm.deal(address(this), 1e15);
        IVerifyingPaymasterV06(pm).deposit{value: 1e15}();
        assertEq(IVerifyingPaymasterV06(pm).getDeposit(), dep + 1e15, "refill from anyone");
        vm.prank(address(rehearsalDeployer));
        vm.expectRevert();
        (bool w,) = pm.call(abi.encodeWithSignature("withdrawTo(address,uint256)", address(rehearsalDeployer), 1));
        w;
        console2.log("rehearsal paymaster", pm, "owner", IVerifyingPaymasterV06(pm).owner());
    }

    /// The preflight's after-deploy check, on the fork: the deployer holds no timelock role, does not own the
    /// paymaster (the admin multisig does) and is not an owner of any of the five multisigs.
    function _assertDeployerOwnsNothing(address dep, address pm) internal view {
        TimelockController t = TimelockController(payable(timelock));
        assertFalse(t.hasRole(t.PROPOSER_ROLE(), dep), "deployer: no proposer role");
        assertFalse(t.hasRole(t.EXECUTOR_ROLE(), dep), "deployer: no executor role");
        assertFalse(t.hasRole(t.CANCELLER_ROLE(), dep), "deployer: no canceller role");
        assertFalse(t.hasRole(t.DEFAULT_ADMIN_ROLE(), dep), "deployer: no timelock admin role");
        assertEq(IVerifyingPaymasterV06(pm).owner(), adminMultisig, "the paymaster belongs to the admin multisig");
        for (uint256 i; i < 5; ++i) assertFalse(ISafe(safes[i]).isOwner(dep), "deployer owns no multisig");
    }

    // ================================================================= F1, F2, F3

    /// F1 USDG gift (Permit2 witness, fees to the splitter, guarded buy on the real pool), F3 claim Keep to a passkey
    /// account's counterfactual address, F2 a stock gift from stock the sender already holds.
    function test_rehearsal_F1_F2_F3() public {
        uint256 splitBefore = IERC20(USDG).balanceOf(address(splitter));
        uint256 paid = IERC20(USDG).balanceOf(sender);
        uint256 g1 = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 60e6, nvdaPool), false);
        paid -= IERC20(USDG).balanceOf(sender);
        assertEq(paid, 60e6 + 1e6 + 0.3e6, "amount + $1.00 flat + 0.5% spread");
        assertEq(IERC20(USDG).balanceOf(address(splitter)) - splitBefore, 1.3e6, "fees to the splitter");
        assertEq(uint8(escrow.giftState(g1)), uint8(IGiftEscrow.State.OPEN));
        uint256 raw = escrow.giftLegs(g1)[0].raw;
        assertApproxEqRel(raw * _px(NVDA) / 1e30, 60e6, 0.02e18, "bought near the pool price");
        _claimKeep(g1, account);
        assertEq(nvda.balanceOf(account), raw, "F3: raw arrives at the account address");
        assertEq(_routerHolds(tokens[NVDA]), 0);

        // F2: the sender gives SPY it already holds; no swap and no feed is involved
        uint256 held = _stockFor(sender, SPY, 30e6);
        vm.prank(sender);
        IERC20(tokens[SPY]).approve(PERMIT2, type(uint256).max);
        uint256 g2 = _createStockGift(_params(claimKey), _legs1(tokens[SPY], held), 30e6);
        assertEq(escrow.giftLegs(g2)[0].raw, held);
        _claimKeep(g2, account);
        assertEq(spy.balanceOf(account), held);
    }

    // ================================================================= F4, F5

    /// F4 spend everything on a card: the claim sells on the real pool and opens a PENDING order; fulfil pays the
    /// settlement wallet and the fee; reject refunds in full; the 2 hour timeout refunds to anyone's call.
    function test_rehearsal_F4_spend_fulfil_reject_timeout() public {
        // fulfil
        uint256 g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 100e6, nvdaPool), false);
        _claimSpendAll(g);
        uint256 order = redeemer.nextOrderId() - 1;
        (address r, CardRedeemer.OrderState st,, uint256 held, uint256 fee,) = redeemer.orders(order);
        assertEq(r, account);
        assertEq(uint8(st), uint8(CardRedeemer.OrderState.PENDING));
        assertApproxEqRel(held, 100e6, 0.02e18);
        assertEq(nvda.balanceOf(account), 0);
        vm.prank(operator);
        redeemer.fulfil(order, keccak256("supplier ref"));
        assertEq(IERC20(USDG).balanceOf(settlement), held - fee);

        // reject: the full USDG to the account, no fee
        g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 50e6, nvdaPool), false);
        _claimSpendAll(g);
        order = redeemer.nextOrderId() - 1;
        (,,, held,,) = redeemer.orders(order);
        vm.prank(operator);
        redeemer.reject(order);
        assertEq(IERC20(USDG).balanceOf(account), held);

        // timeout: exactly 2 hours (spec), refused one second before
        g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 50e6, nvdaPool), false);
        _claimSpendAll(g);
        order = redeemer.nextOrderId() - 1;
        (,, uint256 createdAt, uint256 held3,,) = redeemer.orders(order);
        vm.warp(createdAt + 2 hours - 1);
        vm.prank(keeper);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.refund(order);
        vm.warp(createdAt + 2 hours);
        uint256 before = IERC20(USDG).balanceOf(account);
        vm.prank(keeper);
        redeemer.refund(order);
        assertEq(IERC20(USDG).balanceOf(account) - before, held3);
        assertEq(redeemer.pendingUsdgTotal(), 0);
    }

    /// F5 split: a $20 card; the unsold stock lands in the account in the same transaction.
    function test_rehearsal_F5_split() public {
        uint256 g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 60e6, nvdaPool), false);
        uint256 raw = escrow.giftLegs(g)[0].raw;
        GiftEscrow.ClaimArgs memory a = _spendArgs(g, 20e6, raw);
        escrow.claim(a, _claimSig(a, claimPk), "", _orderPermit(a.orderHash, account, 20e6));
        (,,, uint256 held, uint256 fee,) = redeemer.orders(redeemer.nextOrderId() - 1);
        assertEq(held - fee, 20e6, "the card amount");
        uint256 kept = nvda.balanceOf(account);
        assertGt(kept, 0);
        assertApproxEqRel((raw - kept) * _px(NVDA) / 1e30, held, 0.02e18, "only what the card needed was sold");
        assertEq(nvda.balanceOf(address(escrow)), 0);
    }

    // ================================================================= F6, F7

    /// F6 expiry: the shortest expiry is exactly 7 days; the refund is refused before expiry and anyone's after.
    function test_rehearsal_F6_expiry() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.expiry = uint64(vm.getBlockTimestamp() + 7 days - 1);
        (EntryPermits.EntryPermit memory ep, IST.PermitTransferFrom memory permit, bytes memory sig) =
            _usdgGiftArgs(p, _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        vm.prank(sender);
        vm.expectRevert(GiftEscrow.BadExpiry.selector);
        escrow.createGiftWithUsdg(p, _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false, ep, permit, sig);

        p.expiry = uint64(vm.getBlockTimestamp() + 7 days);
        uint256 g = _createUsdgGift(p, _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        uint256 raw = escrow.giftLegs(g)[0].raw;
        vm.warp(p.expiry - 1);
        vm.prank(keeper);
        vm.expectRevert(GiftEscrow.NotExpired.selector);
        escrow.refundExpired(g);
        vm.warp(p.expiry);
        GiftEscrow.ClaimArgs memory a = _keepArgs(g, account);
        bytes memory claimSig = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.Expired.selector);
        escrow.claim(a, claimSig, "", _noOrder());
        vm.prank(keeper);
        escrow.refundExpired(g);
        assertEq(nvda.balanceOf(sender), raw, "the stock goes back to the sender");
        assertEq(uint8(escrow.giftState(g)), uint8(IGiftEscrow.State.REFUNDED));
    }

    /// F7 cancel; and a claim that lands first makes the cancel revert ("already claimed").
    function test_rehearsal_F7_cancel() public {
        uint256 g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        uint256 raw = escrow.giftLegs(g)[0].raw;
        vm.prank(sender);
        escrow.cancel(g);
        assertEq(nvda.balanceOf(sender), raw);
        GiftEscrow.ClaimArgs memory a = _keepArgs(g, account);
        bytes memory s1 = _claimSig(a, claimPk);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CANCELLED));
        escrow.claim(a, s1, "", _noOrder());

        uint256 g2 = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        _claimKeep(g2, account);
        vm.prank(sender);
        vm.expectRevert(abi.encodeWithSelector(GiftEscrow.WrongState.selector, IGiftEscrow.State.CLAIMED));
        escrow.cancel(g2);
    }

    // ================================================================= F8, F9

    /// F8 chip-in: three contributors, one withdraws and comes back, a keeper finalises at closeAt, the organiser's link
    /// is claimed. A second pot is not void at exactly closeAt + 7 days and is one second later; withdrawals still work.
    function test_rehearsal_F8_pot() public {
        uint256[3] memory pks = [uint256(keccak256("rehearsal alice")), uint256(keccak256("rehearsal bob")), uint256(keccak256("rehearsal carol"))];
        for (uint256 i; i < 3; ++i) {
            deal(USDG, vm.addr(pks[i]), 1000e6);
            vm.prank(vm.addr(pks[i]));
            IERC20(USDG).approve(PERMIT2, type(uint256).max);
        }
        address organiser = vm.addr(pks[0]);
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 3 days);
        uint256 pot = _pot(organiser, closeAt);
        _contribute(pot, pks[0], 50e6);
        _contribute(pot, pks[1], 30e6);
        _contribute(pot, pks[2], 20e6);
        vm.prank(vm.addr(pks[2]));
        group.withdrawContribution(pot);
        assertEq(IERC20(USDG).balanceOf(vm.addr(pks[2])), 1000e6);
        _contribute(pot, pks[2], 20e6);
        vm.warp(closeAt);
        _toOpen();
        vm.prank(keeper);
        uint256 g = group.finalize(pot);
        (IGiftEscrow.Source source,, address gSender) = escrow.giftSourceInfo(g);
        assertEq(uint8(source), uint8(IGiftEscrow.Source.POT));
        assertEq(gSender, organiser);
        _claimKeep(g, account);
        assertApproxEqRel(nvda.balanceOf(account) * _px(NVDA) / 1e30, 100e6 - 1e6 - 0.495e6, 0.02e18);

        uint64 close2 = uint64(vm.getBlockTimestamp() + 1 days);
        uint256 pot2 = _pot(organiser, close2);
        _contribute(pot2, pks[1], 25e6);
        vm.warp(close2 + 7 days);
        assertFalse(group.isVoid(pot2));
        vm.warp(close2 + 7 days + 1);
        assertTrue(group.isVoid(pot2));
        uint256 b = IERC20(USDG).balanceOf(vm.addr(pks[1]));
        vm.prank(vm.addr(pks[1]));
        group.withdrawContribution(pot2);
        assertEq(IERC20(USDG).balanceOf(vm.addr(pks[1])) - b, 25e6);
    }

    /// F9 monthly stock: the period cannot be shorter than 28 days; a keeper runs period 0 with a fresh EntryPermit,
    /// the first claim binds the recipient, and period 1 (28 days later) arrives directly.
    function test_rehearsal_F9_plan() public {
        uint256 start = vm.getBlockTimestamp();
        vm.prank(sender);
        IAllowanceTransfer(PERMIT2).approve(USDG, address(recurring), uint160(51.25e6 * 3), uint48(start + 365 days));
        vm.expectRevert(RecurringGift.BadPeriod.selector);
        this.plan(28 days - 1);
        uint256 planId = this.plan(28 days);

        uint256 next = escrow.nextGiftId();
        EntryPermits.EntryPermit memory ep0 = _runPermit(planId, 0);
        vm.prank(keeper);
        assertTrue(recurring.run(planId, 0, ep0));
        uint256 g1 = next;
        _claimKeep(g1, account);
        recurring.bind(planId, account, _sign(claimPk, recurring.bindDigest(planId, account)), "");
        uint256 before = nvda.balanceOf(account);

        vm.warp(start + 28 days - 1);
        _toOpenWithin(start + 28 days - 1);
        EntryPermits.EntryPermit memory early = _runPermit(planId, 0);
        vm.prank(keeper);
        vm.expectRevert(RecurringGift.AlreadyRan.selector);
        recurring.run(planId, 0, early);
        vm.warp(start + 28 days);
        _toOpen();
        uint256 n2 = escrow.nextGiftId();
        EntryPermits.EntryPermit memory ep1 = _runPermit(planId, 1);
        vm.prank(keeper);
        assertTrue(recurring.run(planId, 0, ep1));
        assertEq(escrow.nextGiftId(), n2, "a bound plan delivers directly, no new gift");
        assertGt(nvda.balanceOf(account), before);
        (RecurringGift.Plan memory p,) = recurring.getPlan(planId);
        assertEq(p.runs, 2);
        assertEq(p.pulled, 51.25e6 * 2);
    }

    /// Final audit fixes (2026-12-21), on the real chain's pools and feeds with the spec values: (1) the card sale's
    /// pools are signed by the link, so a submitter cannot swap them; (2) a pot below the $10 gift minimum cannot be
    /// finalised and its contributor withdraws; (3) a plan's gift range is checked again at every run.
    function test_rehearsal_finalAuditFixes() public {
        // (1) signed sell pools
        uint256 g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 60e6, nvdaPool), false);
        GiftEscrow.ClaimArgs memory a = _spendArgs(g, 20e6, escrow.giftLegs(g)[0].raw);
        bytes memory sig = _claimSig(a, claimPk);
        ICardRedeemer.OrderPermit memory op = _orderPermit(a.orderHash, account, 20e6);
        bytes32 real = a.sellPools[0];
        a.sellPools[0] = keccak256("another pool");
        vm.expectRevert(GiftEscrow.BadLinkSignature.selector);
        escrow.claim(a, sig, "", op);
        a.sellPools[0] = real;
        uint256 orders = redeemer.nextOrderId();
        escrow.claim(a, sig, "", op);
        assertEq(redeemer.nextOrderId(), orders + 1, "the card leg ran on the signed pool");

        // (2) the pot minimum
        uint256 pk = uint256(keccak256("rehearsal dana"));
        deal(USDG, vm.addr(pk), 100e6);
        vm.prank(vm.addr(pk));
        IERC20(USDG).approve(PERMIT2, type(uint256).max);
        uint64 closeAt = uint64(vm.getBlockTimestamp() + 1 days);
        uint256 pot = _pot(vm.addr(pk), closeAt);
        _contribute(pot, pk, 5e6);
        vm.warp(closeAt);
        _toOpen();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(GroupGift.BelowGiftMinimum.selector, 5e6));
        group.finalize(pot);
        vm.prank(vm.addr(pk));
        group.withdrawContribution(pot);
        assertEq(IERC20(USDG).balanceOf(vm.addr(pk)), 100e6);

        // (3) the plan's range at every run
        uint256 start = vm.getBlockTimestamp();
        vm.prank(sender);
        IAllowanceTransfer(PERMIT2).approve(USDG, address(recurring), uint160(51.25e6 * 3), uint48(start + 365 days));
        uint256 planId = this.plan(28 days);
        EntryPermits.EntryPermit memory ep0 = _runPermit(planId, 0);
        vm.prank(keeper);
        assertTrue(recurring.run(planId, 0, ep0));
        (address seq, uint256 lb, uint256 hb, address ps, uint256 mx, address gs) = (
            registry.sequencerFeed(), registry.liveBandBps(), registry.heldBandBps(), registry.policySigner(),
            registry.giftUsdgMax(), registry.guardSigner()
        );
        vm.prank(timelock);
        registry.setSettings(seq, lb, hb, ps, 50e6 + 1, mx, gs);
        vm.warp(start + 28 days);
        _toOpen();
        EntryPermits.EntryPermit memory ep1 = _runPermit(planId, 1);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(RecurringGift.GiftAmount.selector, 50e6));
        recurring.run(planId, 0, ep1);
    }

    function plan(uint64 period) external returns (uint256) {
        RecurringGift.RotationLeg[] memory r = new RecurringGift.RotationLeg[](1);
        r[0] = RecurringGift.RotationLeg({token: tokens[NVDA], poolId: nvdaPool});
        address[] memory ts = new address[](1);
        ts[0] = tokens[NVDA];
        uint256[] memory am = new uint256[](1);
        am[0] = 50e6;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(sender, EntryPermits.legsHash(ts, am), 50e6, false, address(recurring));
        vm.prank(sender);
        return recurring.createPlan(
            RecurringGift.PlanParams({
                claimKey: claimKey,
                period: period,
                count: 3,
                usdgPerPeriod: 50e6,
                totalLimit: 51.25e6 * 3,
                giftExpiry: 30 days,
                guard: address(0)
            }),
            r,
            ep
        );
    }

    // ================================================================= F10, F11, F12

    /// F10 scheduled delivery: notBefore is on-chain; a claim one second early is refused.
    function test_rehearsal_F10_scheduled() public {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.notBefore = uint64(vm.getBlockTimestamp() + 3 days);
        p.expiry = uint64(p.notBefore + 30 days);
        uint256 g = _createUsdgGift(p, _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        vm.warp(p.notBefore - 1);
        GiftEscrow.ClaimArgs memory a = _keepArgs(g, account);
        bytes memory s1 = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.TooEarly.selector);
        escrow.claim(a, s1, "", _noOrder());
        vm.warp(p.notBefore);
        _claimKeep(g, account);
        assertGt(nvda.balanceOf(account), 0);
    }

    /// F11 corporate action: the token's real pause flag (raised here with a mocked answer) stops swaps; a guardian
    /// sets BUY_PAUSED; new gifts stop; Keep, cancel and refund continue; a multiplier change leaves raw untouched.
    function test_rehearsal_F11_corporateAction() public {
        uint256 g1 = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        GiftEscrow.CreateParams memory p6 = _params(claimKey);
        p6.expiry = uint64(vm.getBlockTimestamp() + 7 days);
        uint256 g2 = _createUsdgGift(p6, _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        uint256 g3 = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        uint256 raw1 = escrow.giftLegs(g1)[0].raw;

        vm.mockCall(tokens[NVDA], abi.encodeWithSignature("oraclePaused()"), abi.encode(true));
        vm.prank(guardian);
        registry.buyPause(tokens[NVDA]);
        assertEq(uint8(registry.status(tokens[NVDA])), uint8(R.Status.BUY_PAUSED));
        (EntryPermits.EntryPermit memory ep, IST.PermitTransferFrom memory permit, bytes memory sig) =
            _usdgGiftArgs(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false);
        vm.prank(sender);
        vm.expectRevert();
        escrow.createGiftWithUsdg(_params(claimKey), _buyLegs1(tokens[NVDA], 20e6, nvdaPool), false, ep, permit, sig);

        // a multiplier change: the stored raw amount does not move
        vm.mockCall(tokens[NVDA], abi.encodeWithSignature("uiMultiplier()"), abi.encode(uint256(1.5e18)));
        assertEq(escrow.giftLegs(g1)[0].raw, raw1);
        _claimKeep(g1, account);
        assertEq(nvda.balanceOf(account), raw1, "Keep works, raw unchanged");
        vm.prank(sender);
        escrow.cancel(g3);
        vm.warp(p6.expiry);
        vm.prank(keeper);
        escrow.refundExpired(g2);
        assertEq(uint8(escrow.giftState(g2)), uint8(IGiftEscrow.State.REFUNDED));
        vm.clearMockedCalls();
    }

    /// F12 large conversion from an account: above the $250 immediate-sale cap the stock waits in QUEUED for exactly 24 hours;
    /// a keeper then executes with a fresh OrderPermit; the holder may cancel at any time before that.
    function test_rehearsal_F12_queued() public {
        for (uint256 i; i < 2; ++i) {
            _claimKeep(_createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 200e6, nvdaPool), false), account);
        }
        uint256 raw = nvda.balanceOf(account);
        assertGt(raw * _px(NVDA) / 1e30, 250e6);
        uint256 q = _queueFromAccount(raw, "big-1");
        (CardRedeemer.Queued memory qq,) = redeemer.queued(q);
        assertEq(uint8(qq.state), uint8(CardRedeemer.QueueState.QUEUED));
        assertEq(qq.releaseAt, vm.getBlockTimestamp() + 24 hours);

        vm.warp(qq.releaseAt - 1);
        _pinAll();
        ICardRedeemer.OrderPermit memory fresh = _orderPermit(redeemer.executeOrderHash(q), account, SPEND_ALL);
        vm.prank(keeper);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.execute(q, fresh);
        vm.warp(qq.releaseAt);
        _toOpen();
        fresh = _orderPermit(redeemer.executeOrderHash(q), account, SPEND_ALL);
        vm.prank(keeper);
        redeemer.execute(q, fresh);
        (qq,) = redeemer.queued(q);
        assertEq(uint8(qq.state), uint8(CardRedeemer.QueueState.EXECUTED));
        (,,, uint256 held,,) = redeemer.orders(redeemer.nextOrderId() - 1);
        assertGt(held, 250e6);

        // the other path: cancel before release, the stock comes straight back
        for (uint256 i; i < 2; ++i) {
            _claimKeep(_createUsdgGift(_params(claimKey), _buyLegs1(tokens[NVDA], 200e6, nvdaPool), false), account);
        }
        raw = nvda.balanceOf(account);
        q = _queueFromAccount(raw, "big-2");
        vm.prank(account);
        redeemer.cancelQueued(q);
        assertEq(nvda.balanceOf(account), raw);
    }

    // ================================================================= pending buy across a real market close

    /// Pending buy (F1 with buyAtOpen): made while the exchange calendar is closed, the USDG waits as PENDING_BUY and
    /// executeBuy is refused until the regime is LIVE; at the open anyone (the keeper) buys on the real pool, the spread
    /// goes to the splitter. A second one is refused after the spec's 5 days and its sender gets the USDG back.
    function test_rehearsal_pendingBuy_acrossTheClose() public {
        while (registry.isOpen(tokens[NVDA], vm.getBlockTimestamp())) {
            vm.warp(vm.getBlockTimestamp() + 1 hours);
        }
        _pinAll();
        assertTrue(router.regime(tokens[NVDA]) != ISwapRouter.Regime.LIVE, "closed: not LIVE");
        uint256 g = _createUsdgGift(_paramsNow(claimKey), _buyLegs1(tokens[NVDA], 50e6, nvdaPool), true);
        assertEq(uint8(escrow.giftState(g)), uint8(IGiftEscrow.State.PENDING_BUY));
        vm.prank(keeper);
        vm.expectRevert();
        escrow.executeBuy(g);

        uint256 splitBefore = IERC20(USDG).balanceOf(address(splitter));
        _toOpen();
        vm.prank(keeper);
        escrow.executeBuy(g);
        assertEq(uint8(escrow.giftState(g)), uint8(IGiftEscrow.State.OPEN));
        assertApproxEqRel(escrow.giftLegs(g)[0].raw * _px(NVDA) / 1e30, 50e6, 0.02e18, "bought near the pool price");
        assertEq(IERC20(USDG).balanceOf(address(splitter)) - splitBefore, 0.25e6, "the 0.5% spread, taken at the buy");
        _claimKeep(g, account);

        // past the spec's 5 day buy window: refused; the sender cancels and gets every USDG back
        uint256 before = IERC20(USDG).balanceOf(sender);
        uint256 g2 = _createUsdgGift(_paramsNow(claimKey), _buyLegs1(tokens[NVDA], 50e6, nvdaPool), true);
        uint256 paid = before - IERC20(USDG).balanceOf(sender);
        vm.warp(vm.getBlockTimestamp() + 5 days + 1);
        _toOpen();
        vm.prank(keeper);
        vm.expectRevert(GiftEscrow.BuyWindowOver.selector);
        escrow.executeBuy(g2);
        vm.prank(sender);
        escrow.cancel(g2);
        assertEq(before - IERC20(USDG).balanceOf(sender), paid - 50e6 - 0.25e6, "only the flat fee is kept");
    }

    /// @dev _params with the fork's clock as it is now (after a vm.warp; see _pinAll).
    function _paramsNow(address key) internal view returns (GiftEscrow.CreateParams memory) {
        return GiftEscrow.CreateParams({
            claimKey: key,
            notBefore: uint64(vm.getBlockTimestamp()),
            expiry: uint64(vm.getBlockTimestamp() + 30 days),
            guard: address(0)
        });
    }

    // ================================================================= S-035, S-034 on real mainnet state

    /// S-035: above the guard line the gift's guard must be the registry's guard signer (the email-code guard). With
    /// real NVDA worth over $250: the sender's own key and a stranger are refused; the guard signer is taken, and the
    /// claim then needs the guard's approval as well as the link's.
    function test_rehearsal_S035_guardAboveTheLine() public {
        uint256 held = _stockFor(sender, NVDA, 300e6);
        assertGt(held * _px(NVDA) / 1e30, 250e6, "above the guard line");
        vm.prank(sender);
        IERC20(tokens[NVDA]).approve(PERMIT2, type(uint256).max);
        vm.expectRevert(GiftEscrow.GuardRequired.selector);
        this.guardedStockGift(held, sender); // the sender's own key, no email code
        vm.expectRevert(GiftEscrow.GuardRequired.selector);
        this.guardedStockGift(held, address(0xBEEF));
        uint256 g = this.guardedStockGift(held, registry.guardSigner());

        GiftEscrow.ClaimArgs memory a = _keepArgs(g, account);
        bytes memory link = _claimSig(a, claimPk);
        vm.expectRevert(GiftEscrow.BadGuardSignature.selector);
        escrow.claim(a, link, "", _noOrder());
        escrow.claim(a, link, _claimSig(a, guardPk), _noOrder());
        assertEq(nvda.balanceOf(account), held);
    }

    /// @dev External, so the compiler builds it on its own (inlined into the test it ran out of stack slots).
    function guardedStockGift(uint256 held, address guard) external returns (uint256) {
        GiftEscrow.CreateParams memory p = _params(claimKey);
        p.guard = guard;
        IGiftEscrow.Leg[] memory legs = _legs1(tokens[NVDA], held);
        (EntryPermits.EntryPermit memory ep, IST.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, 300e6, true);
        vm.prank(sender);
        return escrow.createGift(p, legs, ep, permit, sig);
    }

    /// S-034: a USDG card conversion above the $250 cap waits the full 24 hours like stock; refused one second early,
    /// executed after with a fresh OrderPermit; the other path, cancelled while paused, gives all the USDG back.
    function test_rehearsal_S034_usdgQueued() public {
        deal(USDG, account, 1000e6);
        vm.prank(account);
        IERC20(USDG).approve(address(redeemer), type(uint256).max);
        uint256 before = IERC20(USDG).balanceOf(account);
        ICardRedeemer.OrderPermit memory op = _orderPermitNow(keccak256("usdg big"), account, 300e6);
        vm.prank(account);
        redeemer.redeemFromAccount(300e6, new ICardRedeemer.SellLeg[](0), 0, 0, op);
        uint256 q = redeemer.nextQueueId() - 1;
        (CardRedeemer.Queued memory qq,) = redeemer.queued(q);
        assertEq(uint8(qq.state), uint8(CardRedeemer.QueueState.QUEUED));
        assertEq(qq.usdgHeld - qq.fee, 300e6);
        assertEq(qq.releaseAt, vm.getBlockTimestamp() + 24 hours, "the spec's 24 hours");
        assertEq(before - IERC20(USDG).balanceOf(account), qq.usdgHeld);

        vm.warp(qq.releaseAt - 1);
        ICardRedeemer.OrderPermit memory fresh = _orderPermitNow(redeemer.executeOrderHash(q), account, 300e6);
        vm.prank(keeper);
        vm.expectRevert(CardRedeemer.TooEarly.selector);
        redeemer.execute(q, fresh);
        vm.warp(qq.releaseAt);
        fresh = _orderPermitNow(redeemer.executeOrderHash(q), account, 300e6);
        vm.prank(keeper);
        redeemer.execute(q, fresh);
        (, CardRedeemer.OrderState st,, uint256 held,,) = redeemer.orders(redeemer.nextOrderId() - 1);
        assertEq(uint8(st), uint8(CardRedeemer.OrderState.PENDING));
        assertEq(held, qq.usdgHeld);
        assertEq(redeemer.queuedUsdgTotal(), 0);

        uint256 mid = IERC20(USDG).balanceOf(account);
        op = _orderPermitNow(keccak256("usdg big 2"), account, SPEND_ALL);
        vm.prank(account);
        redeemer.redeemFromAccount(SPEND_ALL, new ICardRedeemer.SellLeg[](0), 0, 400e6, op);
        q = redeemer.nextQueueId() - 1;
        vm.prank(guardian);
        redeemer.pause();
        vm.prank(account);
        redeemer.cancelQueued(q);
        assertEq(IERC20(USDG).balanceOf(account), mid, "every USDG back, even while paused");
        assertEq(redeemer.queuedUsdgTotal(), 0);
    }

    /// @dev An OrderPermit valid for an hour from the fork's clock as it is now (after a vm.warp; see _pinAll).
    function _orderPermitNow(bytes32 orderHash, address to, uint256 cardUsdg)
        internal
        view
        returns (ICardRedeemer.OrderPermit memory p)
    {
        p = ICardRedeemer.OrderPermit({
            orderHash: orderHash,
            recipient: to,
            cardUsdg: cardUsdg,
            validUntil: vm.getBlockTimestamp() + 1 hours,
            signature: ""
        });
        p.signature = _sign(orderPk, redeemer.orderPermitDigest(p));
    }

    // ================================================================= deploy inputs

    function _roles() internal view returns (DeployCore.Roles memory) {
        return DeployCore.Roles({
            adminSafe: adminMultisig,
            treasury: treasury,
            operations: operations,
            perksPool: perksPool,
            settlement: settlement,
            guardian1: guardian,
            guardian2: guardian2,
            policySigner: policySigner,
            guardSigner: guardSigner,
            orderSigner: orderSigner,
            fulfilmentOperator: operator,
            perksLock: address(0)
        });
    }

    function _external() internal view returns (DeployCore.External memory) {
        return DeployCore.External({
            usdg: USDG,
            permit2: PERMIT2,
            v3Factory: V3_FACTORY,
            poolManager: POOL_MANAGER,
            sequencerFeed: address(0) // as the mainnet deploy: no sequencer uptime feed, guard 2 skipped (N-018)
        });
    }

    /// @dev The mainnet script's numbers; where the spec leaves a value to the boss (phase cap, fulfil cap, card tier)
    ///      a rehearsal value inside the spec's range is used.
    function _numbers() internal pure returns (DeployCore.Numbers memory n) {
        n.liveBandBps = 100;
        n.heldBandBps = 300;
        n.giftUsdgMin = 10e6;
        n.giftUsdgMax = 1000e6;
        n.instantCapUsdg = 250e6;
        n.fulfilCap24h = 10_000e6;
        n.minContribution = 5e6;
        n.spreadBps = 50;
        n.flat = new FeeSchedule.FlatTier[](2);
        n.flat[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        n.flat[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        n.card = new FeeSchedule.CardTier[](1);
        n.card[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: 500});
    }

    function _listings(RehearsalDeployer deployer) internal returns (DeployCore.Listing[] memory l) {
        (uint256 openHours,) = deployer.calendar();
        l = new DeployCore.Listing[](6);
        for (uint256 i; i < 6; ++i) {
            pools[i] = _deepestPool(tokens[i]);
            l[i].ticker = tickers[i];
            l[i].token = tokens[i];
            l[i].cfg = R.TokenConfig({
                feed: feeds[i],
                feedDecimals: 8,
                multiplierEmbedded: true,
                heartbeat: 86_400,
                liveMaxAge: 28.2 hours,
                pauseFlagSource: tokens[i],
                maxRawPerGift: 100e18,
                maxRawOpenTotal: 10_000e18,
                maxUsdgPerSwap: 2000e6,
                evidenceHash: keccak256(abi.encode(tokens[i], feeds[i])),
                openHours: openHours
            });
            l[i].pools = new R.Pool[](1);
            l[i].pools[0].venue = R.Venue.V3;
            l[i].pools[0].v3Pool = pools[i];
        }
    }

    // ================================================================= helpers

    function _isLocal(string memory url) internal pure returns (bool) {
        bytes memory u = bytes(url);
        bytes memory p = bytes("http://127.0.0.1:");
        if (u.length <= p.length) return false;
        for (uint256 i; i < p.length; ++i) {
            if (u[i] != p[i]) return false;
        }
        return true;
    }

    /// @dev A jumped clock gets no new feed rounds: each real feed's answer is pinned to its real pool's price now.
    function _pinAll() internal {
        for (uint256 i; i < 6; ++i) {
            vm.mockCall(
                feeds[i],
                abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
                abi.encode(uint80(1), int256(_px(i) / 1e10), vm.getBlockTimestamp(), vm.getBlockTimestamp(), uint80(1))
            );
        }
    }

    /// @dev Moves forward an hour at a time to the next open hour of the exchange calendar (S-008, N-010), then pins.
    function _toOpen() internal {
        while (!registry.isOpen(tokens[NVDA], vm.getBlockTimestamp())) {
            vm.warp(vm.getBlockTimestamp() + 1 hours);
        }
        _pinAll();
        assertEq(uint8(router.regime(tokens[NVDA])), uint8(ISwapRouter.Regime.LIVE), "LIVE after the jump");
    }

    /// @dev As _toOpen but never past `limit` (so a boundary test stays on its side of the boundary).
    function _toOpenWithin(uint256 limit) internal {
        while (!registry.isOpen(tokens[NVDA], vm.getBlockTimestamp()) && vm.getBlockTimestamp() + 1 hours <= limit) {
            vm.warp(vm.getBlockTimestamp() + 1 hours);
        }
        _pinAll();
    }

    function _px(uint256 i) internal view returns (uint256) {
        (uint160 sqrtP,,,,,,) = IV3Pool(pools[i]).slot0();
        uint256 q = Math.mulDiv(sqrtP, sqrtP, 1 << 96);
        if (IV3Pool(pools[i]).token0() == USDG) return Math.mulDiv(1e30, 1 << 96, q);
        return Math.mulDiv(q, 1e30, 1 << 96);
    }

    function _deepestPool(address token) internal view returns (address best) {
        uint24[4] memory fs = [uint24(100), 500, 3000, 10000];
        uint128 most;
        for (uint256 k; k < 4; ++k) {
            address p = IV3FactoryLookup(V3_FACTORY).getPool(token, USDG, fs[k]);
            if (p == address(0)) continue;
            uint128 liq = IV3Pool(p).liquidity();
            if (liq > most) (most, best) = (liq, p);
        }
        require(best != address(0), "no USDG pool");
    }

    function _routerHolds(address token) internal view returns (uint256) {
        return IERC20(token).balanceOf(address(router)) + IERC20(USDG).balanceOf(address(router));
    }

    /// @dev Stock for `who`, the way a user gets it: a USDG gift claimed to them.
    function _stockFor(address who, uint256 i, uint256 usd) internal returns (uint256 raw) {
        bytes32 pid = bytes32(uint256(uint160(pools[i])));
        uint256 g = _createUsdgGift(_params(claimKey), _buyLegs1(tokens[i], usd, pid), false);
        raw = escrow.giftLegs(g)[0].raw;
        _claimKeep(g, who);
    }

    function _spendArgs(uint256 g, uint256 card, uint256 limit) internal view returns (GiftEscrow.ClaimArgs memory a) {
        a = _keepArgs(g, account);
        a.cardUsdg = card;
        a.orderHash = keccak256(abi.encode("rehearsal order", g));
        a.sellOrder = new uint256[](1);
        a.sellPools = new bytes32[](1);
        a.sellPools[0] = nvdaPool;
        a.sellLimit = limit;
        a.fallbackKeep = true;
    }

    function _claimSpendAll(uint256 g) internal {
        uint256 est = escrow.giftLegs(g)[0].raw * _px(NVDA) / 1e30;
        GiftEscrow.ClaimArgs memory a = _spendArgs(g, SPEND_ALL, est * 97 / 100);
        escrow.claim(a, _claimSig(a, claimPk), "", _orderPermit(a.orderHash, account, SPEND_ALL));
        (, CardRedeemer.OrderState st,,,,) = redeemer.orders(redeemer.nextOrderId() - 1);
        assertEq(uint8(st), uint8(CardRedeemer.OrderState.PENDING), "the sale passed every guard");
    }

    function _queueFromAccount(uint256 raw, string memory tag) internal returns (uint256 q) {
        ICardRedeemer.SellLeg[] memory legs = new ICardRedeemer.SellLeg[](1);
        legs[0] = ICardRedeemer.SellLeg({token: tokens[NVDA], raw: raw, poolId: nvdaPool});
        ICardRedeemer.OrderPermit memory op = _orderPermit(keccak256(bytes(tag)), account, SPEND_ALL);
        uint256 est = raw * _px(NVDA) / 1e30;
        vm.startPrank(account);
        IERC20(tokens[NVDA]).approve(address(redeemer), raw);
        redeemer.redeemFromAccount(SPEND_ALL, legs, est * 97 / 100, 0, op);
        vm.stopPrank();
        q = redeemer.nextQueueId() - 1;
    }

    function _pot(address organiser, uint64 closeAt) internal returns (uint256) {
        GroupGift.TargetLeg[] memory t = new GroupGift.TargetLeg[](1);
        t[0] = GroupGift.TargetLeg({token: tokens[NVDA], weightBps: 10_000, poolId: nvdaPool});
        address[] memory ts = new address[](1);
        ts[0] = tokens[NVDA];
        uint256[] memory w = new uint256[](1);
        w[0] = 10_000;
        EntryPermits.EntryPermit memory ep =
            _entryPermit(organiser, EntryPermits.legsHash(ts, w), 1000e6, false, address(group));
        vm.prank(organiser);
        return group.createPot(
            GroupGift.PotParams({claimKey: claimKey, closeAt: closeAt, giftExpiry: 30 days, guard: address(0)}), t, ep
        );
    }

    function _contribute(uint256 pot, uint256 pk, uint256 amount) internal {
        address who = vm.addr(pk);
        EntryPermits.EntryPermit memory ep =
            _entryPermit(who, keccak256(abi.encode(pot, amount)), amount, false, address(group));
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: USDG, amount: amount}),
            nonce: uint256(keccak256(abi.encode("rehearsal", nonce++))),
            deadline: vm.getBlockTimestamp() + 1 hours
        });
        bytes memory sig = _plainPermitSig(pk, permit, address(group));
        vm.prank(who);
        group.contribute(pot, amount, ep, permit, sig);
    }

    function _runPermit(uint256 planId, uint256 period) internal returns (EntryPermits.EntryPermit memory) {
        return _entryPermit(sender, keccak256(abi.encode(planId, period)), 50e6, false, address(recurring));
    }
}
