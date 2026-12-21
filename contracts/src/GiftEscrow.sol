// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Governed} from "./Governed.sol";
import {IGiftEscrow} from "./interfaces/IGiftEscrow.sol";
import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {IFeeSchedule} from "./interfaces/IFeeSchedule.sol";
import {ICardRedeemer} from "./interfaces/ICardRedeemer.sol";
import {EntryPermits} from "./libraries/EntryPermits.sol";

/// @title GiftEscrow
/// @notice Backend 3.2. Holds every unclaimed gift as raw Stock Token units. Exits (claim as stock, cancel, refund)
///         read no feed, call no pool and ask for no permit; pause blocks only the create functions and `executeBuy`.
///         There is no owner withdrawal, no sweep and no rescue: no role can move a gift.
contract GiftEscrow is IGiftEscrow, Governed, EIP712, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_LEGS = 5;
    /// @notice Gas checked before the card leg, so a submitter cannot force the Keep fallback by starving it.
    uint256 public constant CARD_GAS_FLOOR = 3_000_000;
    /// @notice A claim's card amount meaning "spend everything".
    uint256 public constant SPEND_ALL = type(uint256).max;

    bytes32 public constant CLAIM_TYPEHASH = keccak256(
        "Claim(uint256 giftId,address recipient,uint256 cardUsdg,bytes32 orderHash,bytes32 sellOrderHash,bytes32 sellPoolsHash,uint256 sellLimit,bool fallbackKeep,uint256 deadline)"
    );

    // Permit2 witnesses: the hash of the gift parameters, so a signature cannot pay for a different gift.
    bytes32 public constant CREATE_GIFT_TYPEHASH =
        keccak256("CreateGift(address claimKey,bytes32 legsHash,uint64 notBefore,uint64 expiry,address guard)");
    string public constant CREATE_GIFT_WITNESS =
        "CreateGift witness)CreateGift(address claimKey,bytes32 legsHash,uint64 notBefore,uint64 expiry,address guard)TokenPermissions(address token,uint256 amount)";
    bytes32 public constant USDG_GIFT_TYPEHASH = keccak256(
        "UsdgGift(address claimKey,bytes32 legsHash,bytes32 buyHash,uint64 notBefore,uint64 expiry,address guard,bool buyAtOpen)"
    );
    string public constant USDG_GIFT_WITNESS =
        "UsdgGift witness)TokenPermissions(address token,uint256 amount)UsdgGift(address claimKey,bytes32 legsHash,bytes32 buyHash,uint64 notBefore,uint64 expiry,address guard,bool buyAtOpen)";

    struct Gift {
        address sender;
        Source source;
        State state;
        address claimKey;
        uint64 createdAt;
        uint64 notBefore;
        uint64 expiry;
        address guard;
        address sourceContract;
        /// @dev PENDING_BUY only: USDG held for the buy, spread included.
        uint256 pendingUsdg;
        uint256 pendingSpread;
    }

    struct PendingLeg {
        address token;
        uint256 usdg;
        bytes32 poolId;
    }

    struct BuyLeg {
        address token;
        uint256 usdg;
        uint256 minRawOut;
        bytes32 poolId;
    }

    struct CreateParams {
        address claimKey;
        uint64 notBefore;
        uint64 expiry;
        address guard;
    }

    struct ClaimArgs {
        uint256 giftId;
        address recipient;
        uint256 cardUsdg;
        bytes32 orderHash;
        /// @dev Leg indices to sell, in order. A fixed card amount sells from exactly one leg.
        uint256[] sellOrder;
        /// @dev The allowlisted pool for each leg in `sellOrder`. Signed with the rest (`sellPoolsHash`), so a submitter
        ///      cannot pass other pools and force a Spend into the Keep fallback.
        bytes32[] sellPools;
        uint256 sellLimit;
        bool fallbackKeep;
        uint256 deadline;
    }

    ICanonicalStockRegistry public immutable registry;
    ISwapRouter public immutable router;
    IFeeSchedule public immutable fees;
    ISignatureTransfer public immutable permit2;
    IERC20 public immutable usdg;
    address public immutable feeSplitter;
    uint256 public immutable expiryMin;
    uint256 public immutable expiryMax;
    uint256 public immutable extendLimit;
    uint256 public immutable executeBuyLimit;
    address internal immutable deployer;

    // set once by the deployer before hand-off (`wire`), then fixed
    ICardRedeemer public cardRedeemer;
    address public groupGift;
    address public recurringGift;

    mapping(uint256 => Gift) internal _gifts;
    mapping(uint256 => Leg[]) internal _legs;
    mapping(uint256 => PendingLeg[]) internal _pending;
    /// @notice Raw units of each token held for OPEN gifts.
    mapping(address => uint256) public openRaw;
    /// @notice USDG held for PENDING_BUY gifts.
    uint256 public pendingUsdgTotal;
    mapping(uint256 => bool) public entryNonceUsed;
    uint256 public nextGiftId = 1;

    event GiftCreated(uint256 indexed giftId, address indexed sender, Source source, address claimKey, uint64 expiry);
    event GiftPendingBuy(uint256 indexed giftId, address indexed sender, uint256 usdg);
    event BuyExecuted(uint256 indexed giftId);
    event GiftClaimed(uint256 indexed giftId, address indexed recipient, bool cardLegSucceeded);
    event GiftCancelled(uint256 indexed giftId, address to);
    event GiftRefunded(uint256 indexed giftId, address to);
    event GiftExtended(uint256 indexed giftId, uint64 expiry);

    error AlreadyWired();
    error ZeroClaimKey();
    error BadLegs();
    error DuplicateToken(address token);
    error BadExpiry();
    error BadNotBefore();
    error PermitExpired();
    error PermitNonceUsed();
    error PermitSigner();
    error PermitSender();
    error PermitLegs();
    error GuardRequired();
    error GiftAmount(uint256 usdg);
    error AboveUsdCap();
    error AbovePerGiftCap(address token, uint256 raw);
    error AboveOpenTotal(address token, uint256 raw);
    error NothingReceived(address token);
    error WrongState(State state);
    error NotLive(address token);
    error BuyWindowOver();
    error TooEarly();
    error Expired();
    error DeadlinePassed();
    error BadLinkSignature();
    error BadGuardSignature();
    error BadRecipient();
    error BadSellOrder();
    error GasFloor();
    error CardLegFailed();
    error NotSender();
    error NotSource();
    error NotExpired();
    error OrderHashMismatch();

    constructor(
        ICanonicalStockRegistry registry_,
        ISwapRouter router_,
        IFeeSchedule fees_,
        ISignatureTransfer permit2_,
        address feeSplitter_,
        uint256 expiryMin_,
        uint256 expiryMax_,
        uint256 extendLimit_,
        uint256 executeBuyLimit_
    ) Governed(registry_) EIP712("Giftavo GiftEscrow", "1") {
        if (address(router_) == address(0) || address(fees_) == address(0) || address(permit2_) == address(0)) {
            revert ZeroAddress();
        }
        if (feeSplitter_ == address(0)) revert ZeroAddress();
        registry = registry_;
        router = router_;
        fees = fees_;
        permit2 = permit2_;
        usdg = IERC20(registry_.usdg());
        feeSplitter = feeSplitter_;
        expiryMin = expiryMin_;
        expiryMax = expiryMax_;
        extendLimit = extendLimit_;
        executeBuyLimit = executeBuyLimit_;
        deployer = msg.sender;
    }

    /// @notice One time, by the deployer, before hand-off.
    function wire(ICardRedeemer cardRedeemer_, address groupGift_, address recurringGift_) external {
        if (msg.sender != deployer || address(cardRedeemer) != address(0)) revert AlreadyWired();
        if (address(cardRedeemer_) == address(0)) revert ZeroAddress();
        cardRedeemer = cardRedeemer_;
        groupGift = groupGift_;
        recurringGift = recurringGift_;
    }

    // =================================================================== create

    /// @notice A gift of Stock Tokens the sender already holds (F2). One Permit2 batch signature covers the legs and the
    ///         flat fee in USDG (the last permitted entry). The flat fee tier comes from the EntryPermit's USD figure.
    function createGift(
        CreateParams calldata p,
        Leg[] calldata legs,
        EntryPermits.EntryPermit calldata ep,
        ISignatureTransfer.PermitBatchTransferFrom calldata permit,
        bytes calldata signature
    ) external nonReentrant whenNotPaused returns (uint256 giftId) {
        uint256 n = legs.length;
        (address[] memory tokens, uint256[] memory amounts) = _splitLegs(legs);
        _entryChecks(p, tokens);
        _useEntryPermit(ep, EntryPermits.legsHash(tokens, amounts), p.guard);
        if (ep.usdCap < registry.giftUsdgMin() || ep.usdCap > registry.giftUsdgMax()) revert GiftAmount(ep.usdCap);
        uint256 fee = fees.flatFee(msg.sender, ep.usdCap);

        ISignatureTransfer.SignatureTransferDetails[] memory details =
            new ISignatureTransfer.SignatureTransferDetails[](n + 1);
        uint256[] memory before = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            details[i] = ISignatureTransfer.SignatureTransferDetails({to: address(this), requestedAmount: amounts[i]});
            before[i] = IERC20(tokens[i]).balanceOf(address(this));
        }
        details[n] = ISignatureTransfer.SignatureTransferDetails({to: feeSplitter, requestedAmount: fee});
        bytes32 witness = keccak256(
            abi.encode(CREATE_GIFT_TYPEHASH, p.claimKey, EntryPermits.legsHash(tokens, amounts), p.notBefore, p.expiry, p.guard)
        );
        if (permit.permitted.length != n + 1 || permit.permitted[n].token != address(usdg)) revert BadLegs();
        permit2.permitWitnessTransferFrom(permit, details, msg.sender, witness, CREATE_GIFT_WITNESS, signature);

        giftId = _newGift(msg.sender, Source.DIRECT, address(0), p);
        for (uint256 i; i < n; ++i) {
            // the measured balance increase is the raw amount, so an odd transfer cannot overstate a gift
            uint256 raw = IERC20(tokens[i]).balanceOf(address(this)) - before[i];
            _addLeg(giftId, tokens[i], raw);
        }
        _gifts[giftId].state = State.OPEN;
    }

    /// @notice A gift paid in USDG (F1). Permit2 witness transfer of USDG; fees and spread to the FeeSplitter; each leg
    ///         bought through the SwapRouter. With `buyAtOpen` the USDG waits as PENDING_BUY and the spread is taken
    ///         only when the buy succeeds.
    // slither-disable-next-line reentrancy-no-eth
    function createGiftWithUsdg(
        CreateParams calldata p,
        BuyLeg[] calldata legs,
        bool buyAtOpen,
        EntryPermits.EntryPermit calldata ep,
        ISignatureTransfer.PermitTransferFrom calldata permit,
        bytes calldata signature
    ) external nonReentrant whenNotPaused returns (uint256 giftId) {
        uint256 n = legs.length;
        address[] memory tokens = new address[](n);
        uint256[] memory amounts = new uint256[](n);
        uint256 total = 0;
        for (uint256 i; i < n; ++i) {
            tokens[i] = legs[i].token;
            amounts[i] = legs[i].usdg;
            total += legs[i].usdg;
        }
        _entryChecks(p, tokens);
        _useEntryPermit(ep, EntryPermits.legsHash(tokens, amounts), p.guard);
        if (total < registry.giftUsdgMin() || total > registry.giftUsdgMax()) revert GiftAmount(total);
        if (total > ep.usdCap) revert AboveUsdCap();

        uint256 flat = fees.flatFee(msg.sender, total);
        uint256 spread = fees.spreadFee(msg.sender, total);
        _pullUsdgWithWitness(p, legs, tokens, amounts, buyAtOpen, total + flat + spread, permit, signature);
        usdg.safeTransfer(feeSplitter, flat);

        giftId = _newGift(msg.sender, Source.DIRECT, address(0), p);
        if (buyAtOpen) {
            Gift storage g = _gifts[giftId];
            g.state = State.PENDING_BUY;
            g.pendingUsdg = total + spread;
            g.pendingSpread = spread;
            pendingUsdgTotal += total + spread;
            for (uint256 i; i < n; ++i) {
                _pending[giftId].push(PendingLeg({token: legs[i].token, usdg: legs[i].usdg, poolId: legs[i].poolId}));
            }
            emit GiftPendingBuy(giftId, msg.sender, total + spread);
        } else {
            usdg.safeTransfer(feeSplitter, spread);
            for (uint256 i; i < n; ++i) {
                uint256 raw = _buy(legs[i].token, legs[i].usdg, legs[i].minRawOut, legs[i].poolId);
                _addLeg(giftId, legs[i].token, raw);
            }
            _gifts[giftId].state = State.OPEN;
        }
    }

    /// @notice Anyone, once the feed regime is LIVE, within the buy window. The LIVE band is the only price protection,
    ///         because the caller is not trusted.
    // slither-disable-next-line reentrancy-no-eth
    function executeBuy(uint256 giftId) external nonReentrant whenNotPaused {
        Gift storage g = _gifts[giftId];
        if (g.state != State.PENDING_BUY) revert WrongState(g.state);
        if (block.timestamp > g.createdAt + executeBuyLimit) revert BuyWindowOver();
        if (block.timestamp >= g.expiry) revert Expired();
        PendingLeg[] storage legs = _pending[giftId];
        uint256 held = g.pendingUsdg;
        uint256 spread = g.pendingSpread;
        g.pendingUsdg = 0;
        g.pendingSpread = 0;
        pendingUsdgTotal -= held;
        for (uint256 i; i < legs.length; ++i) {
            if (router.regime(legs[i].token) != ISwapRouter.Regime.LIVE) revert NotLive(legs[i].token);
            registry.requireGiftable(legs[i].token);
            uint256 raw = _buy(legs[i].token, legs[i].usdg, 0, legs[i].poolId);
            _addLeg(giftId, legs[i].token, raw);
        }
        usdg.safeTransfer(feeSplitter, spread);
        g.state = State.OPEN;
        emit BuyExecuted(giftId);
    }

    /// @notice GroupGift (source POT) and RecurringGift (source PLAN) register a gift of stock they hold. The escrow
    ///         pulls the exact legs and records the measured increase.
    function createFromSource(
        address sender,
        address claimKey,
        Leg[] calldata legs,
        uint64 notBefore,
        uint64 expiry,
        address guard
    ) external nonReentrant whenNotPaused returns (uint256 giftId) {
        Source source = Source.DIRECT;
        if (msg.sender == groupGift && groupGift != address(0)) source = Source.POT;
        else if (msg.sender == recurringGift && recurringGift != address(0)) source = Source.PLAN;
        else revert NotSource();
        (address[] memory tokens,) = _splitLegs(legs);
        CreateParams memory p = CreateParams({claimKey: claimKey, notBefore: notBefore, expiry: expiry, guard: guard});
        _entryChecks(p, tokens);
        giftId = _newGift(sender, source, msg.sender, p);
        for (uint256 i; i < legs.length; ++i) {
            uint256 b = IERC20(legs[i].token).balanceOf(address(this));
            IERC20(legs[i].token).safeTransferFrom(msg.sender, address(this), legs[i].raw);
            _addLeg(giftId, legs[i].token, IERC20(legs[i].token).balanceOf(address(this)) - b);
        }
        _gifts[giftId].state = State.OPEN;
    }

    // =================================================================== exits

    /// @notice Anyone may send it; the link signature names the recipient (Backend 3.2). Keep moves raw tokens to the
    ///         recipient. Spend calls the CardRedeemer inside a try: a revert leaves the tokens here and, with
    ///         `fallbackKeep`, everything is delivered as stock.
    // slither-disable-next-line unused-return
    function claim(
        ClaimArgs calldata a,
        bytes calldata linkSig,
        bytes calldata guardSig,
        ICardRedeemer.OrderPermit calldata orderPermit
    ) external nonReentrant {
        Gift storage g = _gifts[a.giftId];
        if (g.state != State.OPEN) revert WrongState(g.state);
        if (block.timestamp < g.notBefore) revert TooEarly();
        if (block.timestamp >= g.expiry) revert Expired();
        if (block.timestamp > a.deadline) revert DeadlinePassed();
        if (a.recipient == address(0)) revert BadRecipient();

        bytes32 digest = claimDigest(a);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, linkSig);
        if (err != ECDSA.RecoverError.NoError || signer != g.claimKey) revert BadLinkSignature();
        if (g.guard != address(0) && !SignatureChecker.isValidSignatureNow(g.guard, digest, guardSig)) {
            revert BadGuardSignature();
        }

        // leaves OPEN in the same call: a voucher works once
        g.state = State.CLAIMED;
        Leg[] storage legs = _legs[a.giftId];
        uint256 n = legs.length;
        for (uint256 i; i < n; ++i) {
            openRaw[legs[i].token] -= legs[i].raw;
        }

        uint256[] memory pulled = new uint256[](n);
        bool cardOk = false;
        if (a.cardUsdg != 0) cardOk = _cardLeg(a, legs, orderPermit, pulled);

        for (uint256 i; i < n; ++i) {
            uint256 rest = legs[i].raw - pulled[i];
            if (rest > 0) IERC20(legs[i].token).safeTransfer(a.recipient, rest);
        }
        emit GiftClaimed(a.giftId, a.recipient, cardOk);
    }

    /// @notice The sender, at any time before a claim. Legs (or pending USDG) go back to the sender, or to the source
    ///         contract for POT and PLAN gifts.
    function cancel(uint256 giftId) external nonReentrant {
        Gift storage g = _gifts[giftId];
        if (msg.sender != g.sender) revert NotSender();
        address to = _close(giftId, State.CANCELLED);
        emit GiftCancelled(giftId, to);
    }

    /// @notice Anyone, at or after expiry.
    function refundExpired(uint256 giftId) external nonReentrant {
        Gift storage g = _gifts[giftId];
        if (block.timestamp < g.expiry) revert NotExpired();
        address to = _close(giftId, State.REFUNDED);
        emit GiftRefunded(giftId, to);
    }

    /// @notice The sender: a later expiry, at most `extendLimit` after creation.
    function extend(uint256 giftId, uint64 newExpiry) external nonReentrant {
        Gift storage g = _gifts[giftId];
        if (msg.sender != g.sender) revert NotSender();
        if (g.state != State.OPEN && g.state != State.PENDING_BUY) revert WrongState(g.state);
        if (newExpiry <= g.expiry || newExpiry > g.createdAt + extendLimit) revert BadExpiry();
        g.expiry = newExpiry;
        emit GiftExtended(giftId, newExpiry);
    }

    // =================================================================== views

    function claimDigest(ClaimArgs calldata a) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(
                abi.encode(
                    CLAIM_TYPEHASH,
                    a.giftId,
                    a.recipient,
                    a.cardUsdg,
                    a.orderHash,
                    keccak256(abi.encodePacked(a.sellOrder)),
                    keccak256(abi.encodePacked(a.sellPools)),
                    a.sellLimit,
                    a.fallbackKeep,
                    a.deadline
                )
            )
        );
    }

    function entryPermitDigest(EntryPermits.EntryPermit calldata ep) public view returns (bytes32) {
        return _hashTypedDataV4(EntryPermits.structHash(ep));
    }

    function gift(uint256 giftId) external view returns (Gift memory) {
        return _gifts[giftId];
    }

    function giftState(uint256 giftId) external view returns (State) {
        return _gifts[giftId].state;
    }

    function giftLegs(uint256 giftId) external view returns (Leg[] memory) {
        return _legs[giftId];
    }

    function pendingLegs(uint256 giftId) external view returns (PendingLeg[] memory) {
        return _pending[giftId];
    }

    function giftSourceInfo(uint256 giftId) external view returns (Source, address, address) {
        Gift storage g = _gifts[giftId];
        return (g.source, g.sourceContract, g.sender);
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    // =================================================================== internal

    function _entryChecks(CreateParams memory p, address[] memory tokens) internal view {
        if (p.claimKey == address(0)) revert ZeroClaimKey();
        if (tokens.length == 0 || tokens.length > MAX_LEGS) revert BadLegs();
        for (uint256 i; i < tokens.length; ++i) {
            registry.requireGiftable(tokens[i]);
            for (uint256 j; j < i; ++j) {
                if (tokens[j] == tokens[i]) revert DuplicateToken(tokens[i]);
            }
        }
        if (p.expiry < block.timestamp + expiryMin || p.expiry > block.timestamp + expiryMax) revert BadExpiry();
        if (p.notBefore >= p.expiry) revert BadNotBefore();
    }

    function _useEntryPermit(EntryPermits.EntryPermit calldata ep, bytes32 legsHash, address guard) internal {
        if (ep.sender != msg.sender) revert PermitSender();
        if (ep.legsHash != legsHash) revert PermitLegs();
        if (block.timestamp > ep.validUntil) revert PermitExpired();
        if (entryNonceUsed[ep.nonce]) revert PermitNonceUsed();
        entryNonceUsed[ep.nonce] = true;
        if (!SignatureChecker.isValidSignatureNow(registry.policySigner(), entryPermitDigest(ep), ep.signature)) {
            revert PermitSigner();
        }
        // a required guard is the email-code guard and no other key (S-035); no guard signer set means no guarded gift
        if (ep.guardRequired) {
            address gs = registry.guardSigner();
            if (gs == address(0) || guard != gs) revert GuardRequired();
        }
    }

    function _pullUsdgWithWitness(
        CreateParams calldata p,
        BuyLeg[] calldata legs,
        address[] memory tokens,
        uint256[] memory amounts,
        bool buyAtOpen,
        uint256 amount,
        ISignatureTransfer.PermitTransferFrom calldata permit,
        bytes calldata signature
    ) internal {
        if (permit.permitted.token != address(usdg)) revert BadLegs();
        bytes32 witness = keccak256(
            abi.encode(
                USDG_GIFT_TYPEHASH,
                p.claimKey,
                EntryPermits.legsHash(tokens, amounts),
                keccak256(abi.encode(legs)),
                p.notBefore,
                p.expiry,
                p.guard,
                buyAtOpen
            )
        );
        uint256 b = usdg.balanceOf(address(this));
        permit2.permitWitnessTransferFrom(
            permit,
            ISignatureTransfer.SignatureTransferDetails({to: address(this), requestedAmount: amount}),
            msg.sender,
            witness,
            USDG_GIFT_WITNESS,
            signature
        );
        if (usdg.balanceOf(address(this)) - b != amount) revert NothingReceived(address(usdg));
    }

    // slither-disable-next-line unused-return
    function _buy(address token, uint256 usdgIn, uint256 minRawOut, bytes32 poolId) internal returns (uint256 raw) {
        uint256 b = IERC20(token).balanceOf(address(this));
        usdg.forceApprove(address(router), usdgIn);
        router.buyExactIn(token, usdgIn, minRawOut, poolId);
        usdg.forceApprove(address(router), 0);
        raw = IERC20(token).balanceOf(address(this)) - b;
    }

    function _newGift(address sender, Source source, address sourceContract, CreateParams memory p)
        internal
        returns (uint256 giftId)
    {
        giftId = nextGiftId++;
        Gift storage g = _gifts[giftId];
        g.sender = sender;
        g.source = source;
        g.sourceContract = sourceContract;
        g.claimKey = p.claimKey;
        g.createdAt = uint64(block.timestamp);
        g.notBefore = p.notBefore;
        g.expiry = p.expiry;
        g.guard = p.guard;
        emit GiftCreated(giftId, sender, source, p.claimKey, p.expiry);
    }

    function _addLeg(uint256 giftId, address token, uint256 raw) internal {
        if (raw == 0) revert NothingReceived(token);
        ICanonicalStockRegistry.TokenConfig memory cfg = registry.config(token);
        if (raw > cfg.maxRawPerGift) revert AbovePerGiftCap(token, raw);
        uint256 open = openRaw[token] + raw;
        if (open > cfg.maxRawOpenTotal) revert AboveOpenTotal(token, open);
        openRaw[token] = open;
        _legs[giftId].push(Leg({token: token, raw: raw}));
    }

    function _splitLegs(Leg[] calldata legs) internal pure returns (address[] memory tokens, uint256[] memory amounts) {
        tokens = new address[](legs.length);
        amounts = new uint256[](legs.length);
        for (uint256 i; i < legs.length; ++i) {
            tokens[i] = legs[i].token;
            amounts[i] = legs[i].raw;
        }
    }

    /// @dev Cancel and refund. Reads no feed, calls no pool, asks for no permit; pause does not apply.
    function _close(uint256 giftId, State end) internal returns (address to) {
        Gift storage g = _gifts[giftId];
        State s = g.state;
        if (s != State.OPEN && s != State.PENDING_BUY) revert WrongState(s);
        g.state = end;
        to = g.source == Source.DIRECT ? g.sender : g.sourceContract;
        if (s == State.PENDING_BUY) {
            uint256 held = g.pendingUsdg;
            g.pendingUsdg = 0;
            g.pendingSpread = 0;
            pendingUsdgTotal -= held;
            usdg.safeTransfer(to, held);
        } else {
            Leg[] storage legs = _legs[giftId];
            for (uint256 i; i < legs.length; ++i) {
                openRaw[legs[i].token] -= legs[i].raw;
                IERC20(legs[i].token).safeTransfer(to, legs[i].raw);
            }
        }
    }

    /// @dev The spend part. Returns whether the card leg succeeded; fills `pulled` with what the CardRedeemer took.
    function _cardLeg(
        ClaimArgs calldata a,
        Leg[] storage legs,
        ICardRedeemer.OrderPermit calldata orderPermit,
        uint256[] memory pulled
    ) internal returns (bool ok) {
        uint256 k = a.sellOrder.length;
        if (k == 0 || k > legs.length || a.sellPools.length != k || (a.cardUsdg != SPEND_ALL && k != 1)) {
            revert BadSellOrder();
        }
        // the link signature covers the order hash (Backend 3.2): only the OrderPermit for that order may be used, so a
        // submitter cannot swap in another permit for the same recipient and amount and route the card elsewhere
        if (orderPermit.orderHash != a.orderHash) revert OrderHashMismatch();
        ICardRedeemer.SellLeg[] memory sell = new ICardRedeemer.SellLeg[](k);
        uint256[] memory before = new uint256[](k);
        for (uint256 i; i < k; ++i) {
            uint256 idx = a.sellOrder[i];
            if (idx >= legs.length) revert BadSellOrder();
            for (uint256 j; j < i; ++j) {
                if (a.sellOrder[j] == idx) revert BadSellOrder();
            }
            address t = legs[idx].token;
            sell[i] = ICardRedeemer.SellLeg({token: t, raw: legs[idx].raw, poolId: a.sellPools[i]});
            before[i] = IERC20(t).balanceOf(address(this));
            IERC20(t).forceApprove(address(cardRedeemer), legs[idx].raw);
        }
        if (gasleft() < CARD_GAS_FLOOR) revert GasFloor();
        try cardRedeemer.redeemFromClaim(a.recipient, a.cardUsdg, sell, a.sellLimit, orderPermit) {
            ok = true;
        } catch {
            if (!a.fallbackKeep) revert CardLegFailed();
        }
        for (uint256 i = 0; i < k; ++i) {
            IERC20 t = IERC20(sell[i].token);
            t.forceApprove(address(cardRedeemer), 0);
            pulled[a.sellOrder[i]] = before[i] - t.balanceOf(address(this));
        }
    }
}
