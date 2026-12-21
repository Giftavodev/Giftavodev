// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";

import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {SwapRouter} from "../src/SwapRouter.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {FeeSplitter} from "../src/FeeSplitter.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {CardRedeemer} from "../src/CardRedeemer.sol";
import {ICardRedeemer} from "../src/interfaces/ICardRedeemer.sol";
import {GroupGift} from "../src/GroupGift.sol";
import {RecurringGift} from "../src/RecurringGift.sol";
import {Burner} from "../src/token/Burner.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";
import {IGovernance} from "../src/interfaces/IGovernance.sol";
import {ISwapRouter} from "../src/interfaces/ISwapRouter.sol";
import {IFeeSchedule} from "../src/interfaces/IFeeSchedule.sol";
import {DeploySettings} from "../script/DeploySettings.sol";

import {MockUSDG} from "./mocks/MockUSDG.sol";
import {MockStockToken} from "./mocks/MockStockToken.sol";
import {MockFeed} from "./mocks/MockFeed.sol";
import {V3LiquidityHelper, V4LiquidityHelper, IV3Factory, PriceMath} from "./utils/PoolHelpers.sol";

/// @notice The whole system on a local chain: real Permit2, Uniswap v3 and v4 code from their own build profiles,
///         mock Stock Tokens (ERC-8056), mock USDG (6 decimals) and mock feeds. Delays are the spec's mainnet values.
abstract contract Base is Test {
    // keys
    uint256 internal policyPk = 0xA11CE;
    uint256 internal guardPk = 0x6A12D;
    uint256 internal orderPk = 0x0DE12;
    uint256 internal claimPk = 0xC1A1;
    uint256 internal senderPk = 0x5E4D;
    address internal policySigner;
    address internal guardSigner;
    address internal orderSigner;
    address internal claimKey;
    address internal sender;

    address internal timelock = makeAddr("timelock");
    address internal guardian = makeAddr("guardian-1");
    address internal guardian2 = makeAddr("guardian-2");
    address internal operator = makeAddr("fulfilment-operator");
    address internal settlement = makeAddr("settlement");
    address internal operations = makeAddr("operations");
    address internal treasury = makeAddr("treasury");
    address internal perksPool = makeAddr("perks-pool");
    address internal recipient = makeAddr("recipient");
    address internal stranger = makeAddr("stranger");

    uint256 internal constant ALL_HOURS = (uint256(1) << 168) - 1;
    uint256 internal constant NVDA_USD = 180e6; // USDG units per token
    uint256 internal constant SPY_USD = 700e6;

    DeploySettings.Delays internal d;

    MockUSDG internal usdg;
    MockStockToken internal nvda;
    MockStockToken internal spy;
    MockFeed internal nvdaFeed;
    MockFeed internal spyFeed;
    MockFeed internal seqFeed;
    address internal permit2;
    IV3Factory internal v3Factory;
    IPoolManager internal poolManager;

    CanonicalStockRegistry internal registry;
    SwapRouter internal router;
    FeeSchedule internal fees;
    FeeSplitter internal splitter;
    Burner internal burner;
    GiftEscrow internal escrow;
    CardRedeemer internal redeemer;
    GroupGift internal group;
    RecurringGift internal recurring;

    bytes32 internal nvdaPool;
    bytes32 internal spyPool;
    bytes32 internal nvdaV4Pool;
    uint256 internal nonce = 1;

    function setUp() public virtual {
        vm.warp(1_800_000_000); // a Friday, 2027-01-15 08:00 UTC
        d = DeploySettings.mainnet();
        policySigner = vm.addr(policyPk);
        guardSigner = vm.addr(guardPk);
        orderSigner = vm.addr(orderPk);
        claimKey = vm.addr(claimPk);
        sender = vm.addr(senderPk);

        usdg = new MockUSDG();
        nvda = new MockStockToken("Mock NVDA", "NVDA");
        spy = new MockStockToken("Mock SPY", "SPY");
        nvdaFeed = new MockFeed(8, "NVDA / USD");
        spyFeed = new MockFeed(8, "SPY / USD");
        seqFeed = new MockFeed(0, "Sequencer uptime");
        nvdaFeed.set(180e8, block.timestamp, block.timestamp);
        spyFeed.set(700e8, block.timestamp, block.timestamp);
        seqFeed.set(0, block.timestamp - 2 hours, block.timestamp);

        permit2 = deployCode("out-permit2/Permit2.sol/Permit2.json");
        v3Factory = IV3Factory(deployCode("out-v3/UniswapV3Factory.sol/UniswapV3Factory.json"));
        poolManager = IPoolManager(deployCode("out-v4/PoolManager.sol/PoolManager.json", abi.encode(address(this))));

        address[] memory guardians = new address[](2);
        guardians[0] = guardian;
        guardians[1] = guardian2;
        registry = new CanonicalStockRegistry(timelock, address(usdg), address(v3Factory), guardians);
        router = new SwapRouter(registry, poolManager, d.sequencerGrace, d.multiplierWindow, d.maxHeldAge);

        FeeSchedule.FlatTier[] memory flat = new FeeSchedule.FlatTier[](2);
        flat[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        flat[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        FeeSchedule.CardTier[] memory card = new FeeSchedule.CardTier[](1);
        card[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: 500});
        fees = new FeeSchedule(registry, flat, 50, card);

        burner = new Burner(registry, IERC20(address(usdg)));
        splitter = new FeeSplitter(IERC20(address(usdg)), operations, treasury, perksPool, address(burner));
        escrow = new GiftEscrow(
            registry,
            router,
            fees,
            ISignatureTransfer(permit2),
            address(splitter),
            d.giftExpiryMin,
            d.giftExpiryMax,
            d.extendLimit,
            d.executeBuyLimit
        );
        redeemer = new CardRedeemer(
            registry, router, fees, address(splitter), address(escrow), d.queuedConversion, d.orderRefundTimeout
        );
        group = new GroupGift(
            registry, escrow, router, fees, ISignatureTransfer(permit2), address(splitter), d.potVoid, 5e6
        );
        recurring = new RecurringGift(
            registry, escrow, router, fees, IAllowanceTransfer(permit2), address(splitter), d.planPeriodMin
        );
        escrow.wire(redeemer, address(group), address(recurring));
        address[] memory callers = new address[](5);
        callers[0] = address(escrow);
        callers[1] = address(group);
        callers[2] = address(recurring);
        callers[3] = address(redeemer);
        callers[4] = address(burner);
        router.wire(callers);

        vm.startPrank(timelock);
        registry.setSettings(address(seqFeed), 100, 300, policySigner, 10e6, 1000e6, guardSigner);
        registry.activate(address(nvda), _cfg(address(nvda), address(nvdaFeed)));
        registry.activate(address(spy), _cfg(address(spy), address(spyFeed)));
        redeemer.setSettings(orderSigner, operator, settlement, 250e6, 10_000e6);
        vm.stopPrank();

        nvdaPool = _seedV3(nvda, NVDA_USD);
        spyPool = _seedV3(spy, SPY_USD);
        nvdaV4Pool = _seedV4(nvda, NVDA_USD);

        // the sender holds stock and USDG, and has approved Permit2 once
        nvda.mint(sender, 100e18);
        spy.mint(sender, 100e18);
        usdg.mint(sender, 100_000e6);
        vm.startPrank(sender);
        nvda.approve(permit2, type(uint256).max);
        spy.approve(permit2, type(uint256).max);
        usdg.approve(permit2, type(uint256).max);
        vm.stopPrank();
    }

    // ================================================================= fixtures

    function _cfg(address token, address feed) internal pure returns (ICanonicalStockRegistry.TokenConfig memory) {
        return ICanonicalStockRegistry.TokenConfig({
            feed: feed,
            feedDecimals: 8,
            multiplierEmbedded: true,
            heartbeat: 3600,
            liveMaxAge: 4500,
            pauseFlagSource: token,
            maxRawPerGift: 1000e18,
            maxRawOpenTotal: 10_000e18,
            maxUsdgPerSwap: 2000e6,
            evidenceHash: keccak256(abi.encode(token)),
            openHours: ALL_HOURS
        });
    }

    function _seedV3(MockStockToken stock, uint256 price) internal returns (bytes32 poolId) {
        V3LiquidityHelper h = new V3LiquidityHelper();
        stock.mint(address(h), 1_000_000e18);
        usdg.mint(address(h), 1_000_000_000e6);
        address pool = h.createAndSeed(v3Factory, address(stock), address(usdg), price, 1e18);
        ICanonicalStockRegistry.Pool memory p;
        p.venue = ICanonicalStockRegistry.Venue.V3;
        p.v3Pool = pool;
        vm.prank(timelock);
        poolId = registry.addPool(address(stock), p);
    }

    function _seedV4(MockStockToken stock, uint256 price) internal returns (bytes32 poolId) {
        V4LiquidityHelper h = new V4LiquidityHelper(poolManager);
        stock.mint(address(h), 1_000_000e18);
        usdg.mint(address(h), 1_000_000_000e6);
        (address c0, address c1) =
            address(stock) < address(usdg) ? (address(stock), address(usdg)) : (address(usdg), address(stock));
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: 3000,
            tickSpacing: 60,
            hooks: IHooks(address(0))
        });
        h.createAndSeed(key, PriceMath.sqrtPriceX96(address(stock), address(usdg), price), 1e18);
        ICanonicalStockRegistry.Pool memory p;
        p.venue = ICanonicalStockRegistry.Venue.V4;
        p.v4Key = ICanonicalStockRegistry.V4Key({currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: address(0)});
        vm.prank(timelock);
        poolId = registry.addPool(address(stock), p);
    }

    // ================================================================= signatures

    function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _entryPermit(address who, bytes32 legsHash, uint256 usdCap, bool guardRequired, address target)
        internal
        returns (EntryPermits.EntryPermit memory ep)
    {
        ep = EntryPermits.EntryPermit({
            sender: who,
            legsHash: legsHash,
            usdCap: usdCap,
            guardRequired: guardRequired,
            validUntil: block.timestamp + 1 hours,
            nonce: nonce++,
            signature: ""
        });
        bytes32 structHash = keccak256(
            abi.encode(EntryPermits.TYPEHASH, ep.sender, ep.legsHash, ep.usdCap, ep.guardRequired, ep.validUntil, ep.nonce)
        );
        ep.signature = _sign(policyPk, _typedDigest(target, structHash));
    }

    /// @dev The EIP-712 digest under `target`'s domain (each Giftavo contract exposes its domain via eip712Domain()).
    function _typedDigest(address target, bytes32 structHash) internal view returns (bytes32) {
        (, string memory name, string memory version, uint256 chainId, address verifying,,) =
            IEIP5267(target).eip712Domain();
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256(bytes(name)),
                keccak256(bytes(version)),
                chainId,
                verifying
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domain, structHash));
    }

    bytes32 internal constant TOKEN_PERMISSIONS_TYPEHASH = keccak256("TokenPermissions(address token,uint256 amount)");

    function _permit2Digest(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", IPermit2Domain(permit2).DOMAIN_SEPARATOR(), structHash));
    }

    function _batchWitnessSig(
        uint256 pk,
        ISignatureTransfer.PermitBatchTransferFrom memory permit,
        address spender,
        bytes32 witness,
        string memory witnessType
    ) internal view returns (bytes memory) {
        bytes32[] memory hashes = new bytes32[](permit.permitted.length);
        for (uint256 i; i < hashes.length; ++i) {
            hashes[i] = keccak256(abi.encode(TOKEN_PERMISSIONS_TYPEHASH, permit.permitted[i].token, permit.permitted[i].amount));
        }
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitBatchWitnessTransferFrom(TokenPermissions[] permitted,address spender,uint256 nonce,uint256 deadline,",
                witnessType
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(typeHash, keccak256(abi.encodePacked(hashes)), spender, permit.nonce, permit.deadline, witness)
        );
        return _sign(pk, _permit2Digest(structHash));
    }

    function _witnessSig(
        uint256 pk,
        ISignatureTransfer.PermitTransferFrom memory permit,
        address spender,
        bytes32 witness,
        string memory witnessType
    ) internal view returns (bytes memory) {
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,",
                witnessType
            )
        );
        bytes32 tp = keccak256(abi.encode(TOKEN_PERMISSIONS_TYPEHASH, permit.permitted.token, permit.permitted.amount));
        bytes32 structHash = keccak256(abi.encode(typeHash, tp, spender, permit.nonce, permit.deadline, witness));
        return _sign(pk, _permit2Digest(structHash));
    }

    function _plainPermitSig(uint256 pk, ISignatureTransfer.PermitTransferFrom memory permit, address spender)
        internal
        view
        returns (bytes memory)
    {
        bytes32 typeHash = keccak256(
            "PermitTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline)TokenPermissions(address token,uint256 amount)"
        );
        bytes32 tp = keccak256(abi.encode(TOKEN_PERMISSIONS_TYPEHASH, permit.permitted.token, permit.permitted.amount));
        return _sign(pk, _permit2Digest(keccak256(abi.encode(typeHash, tp, spender, permit.nonce, permit.deadline))));
    }

    // ================================================================= gift helpers

    function _params(address key) internal view returns (GiftEscrow.CreateParams memory) {
        return GiftEscrow.CreateParams({
            claimKey: key,
            notBefore: uint64(block.timestamp),
            expiry: uint64(block.timestamp + 30 days),
            guard: address(0)
        });
    }

    function _legs1(address token, uint256 raw) internal pure returns (IGiftEscrow.Leg[] memory legs) {
        legs = new IGiftEscrow.Leg[](1);
        legs[0] = IGiftEscrow.Leg({token: token, raw: raw});
    }

    /// @dev A stock gift from `sender` (F2) with the given params and legs; the flat fee tier comes from `usdCap`.
    function _createStockGift(GiftEscrow.CreateParams memory p, IGiftEscrow.Leg[] memory legs, uint256 usdCap)
        internal
        returns (uint256 giftId)
    {
        (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitBatchTransferFrom memory permit, bytes memory sig) =
            _stockGiftArgs(p, legs, usdCap, false);
        vm.prank(sender);
        giftId = escrow.createGift(p, legs, ep, permit, sig);
    }

    function _stockGiftArgs(GiftEscrow.CreateParams memory p, IGiftEscrow.Leg[] memory legs, uint256 usdCap, bool guardReq)
        internal
        returns (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitBatchTransferFrom memory permit, bytes memory sig)
    {
        address[] memory tokens = new address[](legs.length);
        uint256[] memory amounts = new uint256[](legs.length);
        for (uint256 i; i < legs.length; ++i) {
            tokens[i] = legs[i].token;
            amounts[i] = legs[i].raw;
        }
        bytes32 legsHash = EntryPermits.legsHash(tokens, amounts);
        ep = _entryPermit(sender, legsHash, usdCap, guardReq, address(escrow));
        ISignatureTransfer.TokenPermissions[] memory perms = new ISignatureTransfer.TokenPermissions[](legs.length + 1);
        for (uint256 i; i < legs.length; ++i) {
            perms[i] = ISignatureTransfer.TokenPermissions({token: legs[i].token, amount: legs[i].raw});
        }
        perms[legs.length] = ISignatureTransfer.TokenPermissions({token: address(usdg), amount: 2e6});
        permit = ISignatureTransfer.PermitBatchTransferFrom({permitted: perms, nonce: nonce++, deadline: block.timestamp + 1 hours});
        bytes32 witness = keccak256(
            abi.encode(escrow.CREATE_GIFT_TYPEHASH(), p.claimKey, legsHash, p.notBefore, p.expiry, p.guard)
        );
        sig = _batchWitnessSig(senderPk, permit, address(escrow), witness, escrow.CREATE_GIFT_WITNESS());
    }

    function _buyLegs1(address token, uint256 usdgAmount, bytes32 poolId)
        internal
        pure
        returns (GiftEscrow.BuyLeg[] memory legs)
    {
        legs = new GiftEscrow.BuyLeg[](1);
        legs[0] = GiftEscrow.BuyLeg({token: token, usdg: usdgAmount, minRawOut: 0, poolId: poolId});
    }

    function _createUsdgGift(GiftEscrow.CreateParams memory p, GiftEscrow.BuyLeg[] memory legs, bool buyAtOpen)
        internal
        returns (uint256 giftId)
    {
        (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitTransferFrom memory permit, bytes memory sig) =
            _usdgGiftArgs(p, legs, buyAtOpen);
        vm.prank(sender);
        giftId = escrow.createGiftWithUsdg(p, legs, buyAtOpen, ep, permit, sig);
    }

    function _usdgGiftArgs(GiftEscrow.CreateParams memory p, GiftEscrow.BuyLeg[] memory legs, bool buyAtOpen)
        internal
        returns (EntryPermits.EntryPermit memory ep, ISignatureTransfer.PermitTransferFrom memory permit, bytes memory sig)
    {
        address[] memory tokens = new address[](legs.length);
        uint256[] memory amounts = new uint256[](legs.length);
        uint256 total;
        for (uint256 i; i < legs.length; ++i) {
            tokens[i] = legs[i].token;
            amounts[i] = legs[i].usdg;
            total += legs[i].usdg;
        }
        bytes32 legsHash = EntryPermits.legsHash(tokens, amounts);
        ep = _entryPermit(sender, legsHash, total, false, address(escrow));
        uint256 amount = total + fees.flatFee(sender, total) + fees.spreadFee(sender, total);
        permit = ISignatureTransfer.PermitTransferFrom({
            permitted: ISignatureTransfer.TokenPermissions({token: address(usdg), amount: amount}),
            nonce: nonce++,
            deadline: block.timestamp + 1 hours
        });
        bytes32 witness = keccak256(
            abi.encode(
                escrow.USDG_GIFT_TYPEHASH(),
                p.claimKey,
                legsHash,
                keccak256(abi.encode(legs)),
                p.notBefore,
                p.expiry,
                p.guard,
                buyAtOpen
            )
        );
        sig = _witnessSig(senderPk, permit, address(escrow), witness, escrow.USDG_GIFT_WITNESS());
    }

    function _keepArgs(uint256 giftId, address to) internal view returns (GiftEscrow.ClaimArgs memory a) {
        a.giftId = giftId;
        a.recipient = to;
        a.deadline = block.timestamp + 1 hours;
    }

    function _claimSig(GiftEscrow.ClaimArgs memory a, uint256 pk) internal view returns (bytes memory) {
        return _sign(pk, escrow.claimDigest(a));
    }

    function _noOrder() internal pure returns (ICardRedeemer.OrderPermit memory p) {}

    function _orderPermit(bytes32 orderHash, address to, uint256 cardUsdg)
        internal
        view
        returns (ICardRedeemer.OrderPermit memory p)
    {
        p = ICardRedeemer.OrderPermit({
            orderHash: orderHash,
            recipient: to,
            cardUsdg: cardUsdg,
            validUntil: block.timestamp + 1 hours,
            signature: ""
        });
        p.signature = _sign(orderPk, redeemer.orderPermitDigest(p));
    }

    function _claimKeep(uint256 giftId, address to) internal {
        GiftEscrow.ClaimArgs memory a = _keepArgs(giftId, to);
        escrow.claim(a, _claimSig(a, claimPk), "", _noOrder());
    }
}

interface IEIP5267 {
    function eip712Domain()
        external
        view
        returns (bytes1, string memory, string memory, uint256, address, bytes32, uint256[] memory);
}

interface IPermit2Domain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}
