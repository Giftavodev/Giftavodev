// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {Governed} from "./Governed.sol";
import {ICardRedeemer} from "./interfaces/ICardRedeemer.sol";
import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {IFeeSchedule} from "./interfaces/IFeeSchedule.sol";
import {SpecConstants} from "./libraries/SpecConstants.sol";

/// @title CardRedeemer
/// @notice Backend 3.4. Turns stock into a paid card order with exactly two endings: fulfilled, or refunded.
///         Pause blocks new orders only; `cancelQueued`, `reject` and `refund` always work.
contract CardRedeemer is ICardRedeemer, Governed, EIP712, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant SPEND_ALL = type(uint256).max;
    bytes32 public constant ORDER_PERMIT_TYPEHASH =
        keccak256("OrderPermit(bytes32 orderHash,address recipient,uint256 cardUsdg,uint256 validUntil)");

    enum OrderState {
        NONE,
        PENDING,
        FULFILLED,
        REJECTED,
        REFUNDED
    }

    enum QueueState {
        NONE,
        QUEUED,
        EXECUTED,
        CANCELLED
    }

    struct Order {
        address recipient;
        OrderState state;
        uint64 createdAt;
        uint256 usdgHeld;
        uint256 fee;
        bytes32 orderHash;
    }

    struct Queued {
        address recipient;
        QueueState state;
        uint64 releaseAt;
        uint256 cardUsdg;
        uint256 sellLimit;
        /// @dev a USDG conversion above `instantCapUsdg` (S-034): the USDG held while it waits, and its fee fixed when queued
        uint256 usdgHeld;
        uint256 fee;
    }

    ICanonicalStockRegistry public immutable registry;
    ISwapRouter public immutable router;
    IFeeSchedule public immutable fees;
    IERC20 public immutable usdg;
    address public immutable feeSplitter;
    address public immutable escrow;
    /// @dev 10 ** (18 - USDG decimals)
    uint256 internal immutable usdgScale;
    uint256 public immutable queueDelay;
    uint256 public immutable refundTimeout;

    // timelock settings
    address public orderSigner;
    address public fulfilmentOperator;
    address public settlementWallet;
    uint256 public instantCapUsdg;
    uint256 public fulfilCap24h;

    mapping(uint256 => Order) public orders;
    // slither-disable-next-line uninitialized-state
    mapping(uint256 => Queued) internal _queued;
    mapping(uint256 => SellLeg[]) internal _queuedLegs;
    mapping(bytes32 => bool) public orderHashUsed;
    /// @notice The order hash of the OrderPermit that queued each conversion.
    mapping(uint256 => bytes32) public queuedOrderHash;
    /// @notice USDG held for PENDING orders, and raw units of each token held for QUEUED conversions.
    uint256 public pendingUsdgTotal;
    /// @notice USDG held for QUEUED conversions from USDG (S-034), returned by `cancelQueued` or ordered by `execute`.
    uint256 public queuedUsdgTotal;
    mapping(address => uint256) public queuedRaw;
    /// @notice Fulfilled USDG per hour index (block.timestamp / 1 hour), for the rolling 24 hour cap.
    mapping(uint256 => uint256) public fulfilledInHour;
    uint256 public nextOrderId = 1;
    uint256 public nextQueueId = 1;

    event OrderCreated(uint256 indexed orderId, address indexed recipient, uint256 usdgHeld, uint256 fee, bytes32 orderHash);
    event Queue(uint256 indexed queueId, address indexed recipient, uint256 cardUsdg, uint64 releaseAt);
    event QueueCancelled(uint256 indexed queueId);
    event QueueExecuted(uint256 indexed queueId, uint256 indexed orderId);
    event Fulfilled(uint256 indexed orderId, bytes32 supplierRefHash);
    event Rejected(uint256 indexed orderId);
    event Refunded(uint256 indexed orderId);
    event SettingsChanged();

    error NotEscrow();
    error NotOperator();
    error NotRecipient();
    error BadPermit();
    error PermitExpired();
    error OrderHashUsed();
    error BadLegs();
    error SaleBelowLimit();
    error WrongOrderState(OrderState state);
    error WrongQueueState(QueueState state);
    error TooEarly();
    error AboveFulfilCap();
    error ZeroCard();

    constructor(
        ICanonicalStockRegistry registry_,
        ISwapRouter router_,
        IFeeSchedule fees_,
        address feeSplitter_,
        address escrow_,
        uint256 queueDelay_,
        uint256 refundTimeout_
    ) Governed(registry_) EIP712("Giftavo CardRedeemer", "1") {
        if (escrow_ == address(0) || feeSplitter_ == address(0)) revert ZeroAddress();
        registry = registry_;
        router = router_;
        fees = fees_;
        usdg = IERC20(registry_.usdg());
        usdgScale = 10 ** (18 - _decimals(address(usdg)));
        feeSplitter = feeSplitter_;
        escrow = escrow_;
        queueDelay = queueDelay_;
        refundTimeout = refundTimeout_;
    }

    function setSettings(
        address orderSigner_,
        address fulfilmentOperator_,
        address settlementWallet_,
        uint256 instantCapUsdg_,
        uint256 fulfilCap24h_
    ) external onlyTimelock {
        orderSigner = orderSigner_;
        fulfilmentOperator = fulfilmentOperator_;
        settlementWallet = settlementWallet_;
        instantCapUsdg = instantCapUsdg_;
        fulfilCap24h = fulfilCap24h_;
        emit SettingsChanged();
    }

    // =================================================================== new orders (pause applies)

    /// @inheritdoc ICardRedeemer
    function redeemFromClaim(
        address recipient,
        uint256 cardUsdg,
        SellLeg[] calldata legs,
        uint256 sellLimit,
        OrderPermit calldata permit
    ) external nonReentrant whenNotPaused {
        if (msg.sender != escrow) revert NotEscrow();
        _redeemStock(msg.sender, recipient, cardUsdg, legs, sellLimit, permit);
    }

    /// @notice Any holder, usually through a sponsored user operation. Sells stock, or uses USDG the holder already has
    ///         (`legs` empty, `usdgIn` set), with no sale.
    function redeemFromAccount(
        uint256 cardUsdg,
        SellLeg[] calldata legs,
        uint256 sellLimit,
        uint256 usdgIn,
        OrderPermit calldata permit
    ) external nonReentrant whenNotPaused {
        if (legs.length == 0) {
            _usePermit(permit, msg.sender, cardUsdg);
            uint256 raised;
            uint256 fee;
            if (cardUsdg == SPEND_ALL) {
                raised = usdgIn;
                fee = raised * fees.cardFeeBps(raised) / SpecConstants.BPS;
            } else {
                raised = _grossFor(cardUsdg);
                fee = raised - cardUsdg;
            }
            if (raised == 0 || raised == fee) revert ZeroCard();
            uint256 b = usdg.balanceOf(address(this));
            usdg.safeTransferFrom(msg.sender, address(this), raised);
            if (usdg.balanceOf(address(this)) - b != raised) revert BadLegs();
            // above `instantCapUsdg` a conversion waits the queue delay whatever it is paid with (Backend 9; S-034)
            if (raised - fee <= instantCapUsdg) _newOrder(msg.sender, raised, fee, permit.orderHash);
            else _queueUsdg(msg.sender, cardUsdg, raised, fee, permit.orderHash);
        } else {
            _redeemStock(msg.sender, msg.sender, cardUsdg, legs, sellLimit, permit);
        }
    }

    /// @notice Anyone, after `releaseAt`, with a fresh OrderPermit for the same recipient and card amount whose order
    ///         hash is `executeOrderHash(queueId)`: the fresh permit belongs to this queued conversion and to no other, so
    ///         a permit issued for another order of the same recipient cannot sell this stock.
    function execute(uint256 queueId, OrderPermit calldata permit) external nonReentrant whenNotPaused {
        Queued storage q = _queued[queueId];
        if (q.state != QueueState.QUEUED) revert WrongQueueState(q.state);
        if (block.timestamp < q.releaseAt) revert TooEarly();
        if (permit.orderHash != executeOrderHash(queueId)) revert BadPermit();
        _usePermit(permit, q.recipient, q.cardUsdg);
        q.state = QueueState.EXECUTED;
        if (q.usdgHeld != 0) {
            queuedUsdgTotal -= q.usdgHeld;
            emit QueueExecuted(queueId, _newOrder(q.recipient, q.usdgHeld, q.fee, permit.orderHash));
            return;
        }
        SellLeg[] memory legs = _queuedLegs[queueId];
        for (uint256 i; i < legs.length; ++i) {
            queuedRaw[legs[i].token] -= legs[i].raw;
        }
        uint256 orderId = _sellAndOrder(q.recipient, q.cardUsdg, legs, q.sellLimit, permit.orderHash);
        emit QueueExecuted(queueId, orderId);
    }

    // =================================================================== endings (never paused)

    /// @notice The recipient takes the stock back, at any time while it is unsold. No permit, pause or service applies.
    function cancelQueued(uint256 queueId) external nonReentrant {
        Queued storage q = _queued[queueId];
        if (msg.sender != q.recipient) revert NotRecipient();
        if (q.state != QueueState.QUEUED) revert WrongQueueState(q.state);
        q.state = QueueState.CANCELLED;
        if (q.usdgHeld != 0) {
            queuedUsdgTotal -= q.usdgHeld;
            usdg.safeTransfer(q.recipient, q.usdgHeld);
        }
        SellLeg[] storage legs = _queuedLegs[queueId];
        for (uint256 i; i < legs.length; ++i) {
            queuedRaw[legs[i].token] -= legs[i].raw;
            IERC20(legs[i].token).safeTransfer(q.recipient, legs[i].raw);
        }
        emit QueueCancelled(queueId);
    }

    /// @notice The fulfilment operator, up to the rolling 24 hour cap: the card amount to the settlement wallet and the
    ///         conversion fee to the FeeSplitter.
    function fulfil(uint256 orderId, bytes32 supplierRefHash) external nonReentrant {
        if (msg.sender != fulfilmentOperator) revert NotOperator();
        Order storage o = orders[orderId];
        if (o.state != OrderState.PENDING) revert WrongOrderState(o.state);
        uint256 card = o.usdgHeld - o.fee;
        // any 24 hour window touches at most 25 hourly buckets: the current one and the 24 before it
        uint256 hour = block.timestamp / 1 hours;
        uint256 used = card;
        for (uint256 h; h <= 24 && h <= hour; ++h) {
            used += fulfilledInHour[hour - h];
        }
        if (used > fulfilCap24h) revert AboveFulfilCap();
        fulfilledInHour[hour] += card;
        o.state = OrderState.FULFILLED;
        pendingUsdgTotal -= o.usdgHeld;
        usdg.safeTransfer(settlementWallet, card);
        if (o.fee > 0) usdg.safeTransfer(feeSplitter, o.fee);
        emit Fulfilled(orderId, supplierRefHash);
    }

    /// @notice The operator, at once: the full USDG goes to the recipient, with no conversion fee.
    function reject(uint256 orderId) external nonReentrant {
        if (msg.sender != fulfilmentOperator) revert NotOperator();
        _refund(orderId, OrderState.REJECTED);
        emit Rejected(orderId);
    }

    /// @notice Anyone, after the timeout, if the order is still PENDING.
    function refund(uint256 orderId) external nonReentrant {
        Order storage o = orders[orderId];
        if (block.timestamp < o.createdAt + refundTimeout) revert TooEarly();
        _refund(orderId, OrderState.REFUNDED);
        emit Refunded(orderId);
    }

    // =================================================================== views

    function queued(uint256 queueId) external view returns (Queued memory, SellLeg[] memory) {
        return (_queued[queueId], _queuedLegs[queueId]);
    }

    function orderPermitDigest(OrderPermit calldata p) public view returns (bytes32) {
        return _hashTypedDataV4(
            keccak256(abi.encode(ORDER_PERMIT_TYPEHASH, p.orderHash, p.recipient, p.cardUsdg, p.validUntil))
        );
    }

    /// @notice The order hash a fresh OrderPermit for `execute` must carry: derived from the queue and the order that
    ///         queued it.
    function executeOrderHash(uint256 queueId) public view returns (bytes32) {
        return keccak256(abi.encode("giftavo queued execute", address(this), queueId, queuedOrderHash[queueId]));
    }

    /// @notice For a fixed card amount C, the sale targets C x 10000 / (10000 - bps), rounded up.
    function grossFor(uint256 cardUsdg) external view returns (uint256) {
        return _grossFor(cardUsdg);
    }

    // =================================================================== internal

    function _redeemStock(
        address from,
        address recipient,
        uint256 cardUsdg,
        SellLeg[] calldata legs,
        uint256 sellLimit,
        OrderPermit calldata permit
    ) internal {
        if (legs.length == 0 || (cardUsdg != SPEND_ALL && legs.length != 1)) revert BadLegs();
        if (cardUsdg == 0) revert ZeroCard();
        _usePermit(permit, recipient, cardUsdg);
        (SellLeg[] memory pulled, uint256 value) = _pullLegs(from, legs, cardUsdg == SPEND_ALL);
        uint256 card = cardUsdg;
        if (cardUsdg == SPEND_ALL) card = value - value * fees.cardFeeBps(value) / SpecConstants.BPS;

        if (card <= instantCapUsdg) {
            _sellAndOrder(recipient, cardUsdg, pulled, sellLimit, permit.orderHash);
        } else {
            _queue(recipient, cardUsdg, pulled, sellLimit, permit.orderHash);
        }
    }

    /// @dev Pulls each leg from `from`, records the raw amount received and, for "spend everything", its USDG value.
    function _pullLegs(address from, SellLeg[] calldata legs, bool spendAll)
        internal
        returns (SellLeg[] memory pulled, uint256 value)
    {
        pulled = new SellLeg[](legs.length);
        for (uint256 i; i < legs.length; ++i) {
            IERC20 t = IERC20(legs[i].token);
            uint256 b = t.balanceOf(address(this));
            // slither-disable-next-line arbitrary-send-erc20
            t.safeTransferFrom(from, address(this), legs[i].raw);
            pulled[i] = SellLeg({token: legs[i].token, raw: t.balanceOf(address(this)) - b, poolId: legs[i].poolId});
            if (spendAll) value += pulled[i].raw * router.referencePrice(legs[i].token) / 1e18 / usdgScale;
        }
    }

    /// @dev Holds the stock unsold as QUEUED until `releaseAt`.
    function _queue(address recipient, uint256 cardUsdg, SellLeg[] memory pulled, uint256 sellLimit, bytes32 orderHash)
        internal
    {
        uint256 queueId = nextQueueId++;
        Queued storage q = _queued[queueId];
        q.recipient = recipient;
        q.state = QueueState.QUEUED;
        q.releaseAt = uint64(block.timestamp + queueDelay);
        q.cardUsdg = cardUsdg;
        q.sellLimit = sellLimit;
        queuedOrderHash[queueId] = orderHash;
        for (uint256 i; i < pulled.length; ++i) {
            queuedRaw[pulled[i].token] += pulled[i].raw;
            _queuedLegs[queueId].push(pulled[i]);
        }
        emit Queue(queueId, recipient, cardUsdg, q.releaseAt);
    }

    /// @dev Holds a USDG conversion above `instantCapUsdg` as QUEUED until `releaseAt` (S-034); nothing is sold.
    function _queueUsdg(address recipient, uint256 cardUsdg, uint256 raised, uint256 fee, bytes32 orderHash) internal {
        uint256 queueId = nextQueueId++;
        Queued storage q = _queued[queueId];
        q.recipient = recipient;
        q.state = QueueState.QUEUED;
        q.releaseAt = uint64(block.timestamp + queueDelay);
        q.cardUsdg = cardUsdg;
        q.usdgHeld = raised;
        q.fee = fee;
        queuedOrderHash[queueId] = orderHash;
        queuedUsdgTotal += raised;
        emit Queue(queueId, recipient, cardUsdg, q.releaseAt);
    }

    /// @dev Sells, sends unsold stock to the recipient and records a PENDING order.
    function _sellAndOrder(address recipient, uint256 cardUsdg, SellLeg[] memory legs, uint256 sellLimit, bytes32 orderHash)
        internal
        returns (uint256 orderId)
    {
        uint256 raised;
        uint256 fee;
        uint256 usdgBefore = usdg.balanceOf(address(this));
        if (cardUsdg == SPEND_ALL) {
            for (uint256 i; i < legs.length; ++i) {
                _sell(legs[i], 0, legs[i].raw, false, recipient);
            }
            raised = usdg.balanceOf(address(this)) - usdgBefore;
            if (raised < sellLimit) revert SaleBelowLimit();
            fee = raised * fees.cardFeeBps(raised) / SpecConstants.BPS;
        } else {
            uint256 target = _grossFor(cardUsdg);
            // the signed sell limit is the most raw that may be sold for a fixed card amount
            uint256 maxIn = sellLimit < legs[0].raw ? sellLimit : legs[0].raw;
            _sell(legs[0], target, maxIn, true, recipient);
            raised = usdg.balanceOf(address(this)) - usdgBefore;
            if (raised != target) revert SaleBelowLimit();
            fee = raised - cardUsdg;
        }
        if (raised == fee) revert ZeroCard();
        orderId = _newOrder(recipient, raised, fee, orderHash);
    }

    /// @dev One leg through the SwapRouter with exact approvals. Unsold raw goes to the recipient.
    // slither-disable-next-line unused-return
    function _sell(SellLeg memory leg, uint256 usdgOut, uint256 maxIn, bool exactOut, address recipient) internal {
        IERC20 t = IERC20(leg.token);
        uint256 before = t.balanceOf(address(this));
        t.forceApprove(address(router), maxIn);
        if (exactOut) router.sellForExactOut(leg.token, usdgOut, maxIn, leg.poolId);
        else router.sellExactIn(leg.token, maxIn, 0, leg.poolId);
        t.forceApprove(address(router), 0);
        uint256 sold = before - t.balanceOf(address(this));
        if (leg.raw > sold) t.safeTransfer(recipient, leg.raw - sold);
    }

    function _newOrder(address recipient, uint256 usdgHeld, uint256 fee, bytes32 orderHash) internal returns (uint256 id) {
        id = nextOrderId++;
        orders[id] = Order({
            recipient: recipient,
            state: OrderState.PENDING,
            createdAt: uint64(block.timestamp),
            usdgHeld: usdgHeld,
            fee: fee,
            orderHash: orderHash
        });
        pendingUsdgTotal += usdgHeld;
        emit OrderCreated(id, recipient, usdgHeld, fee, orderHash);
    }

    function _refund(uint256 orderId, OrderState end) internal {
        Order storage o = orders[orderId];
        if (o.state != OrderState.PENDING) revert WrongOrderState(o.state);
        o.state = end;
        pendingUsdgTotal -= o.usdgHeld;
        usdg.safeTransfer(o.recipient, o.usdgHeld);
    }

    function _usePermit(OrderPermit calldata p, address recipient, uint256 cardUsdg) internal {
        if (p.recipient != recipient || p.cardUsdg != cardUsdg) revert BadPermit();
        if (block.timestamp > p.validUntil) revert PermitExpired();
        if (orderHashUsed[p.orderHash]) revert OrderHashUsed();
        orderHashUsed[p.orderHash] = true;
        if (!SignatureChecker.isValidSignatureNow(orderSigner, orderPermitDigest(p), p.signature)) revert BadPermit();
    }

    function _grossFor(uint256 cardUsdg) internal view returns (uint256) {
        uint256 bps = fees.cardFeeBps(cardUsdg);
        return Math.mulDiv(cardUsdg, SpecConstants.BPS, SpecConstants.BPS - bps, Math.Rounding.Ceil);
    }

    function _decimals(address token) private view returns (uint8) {
        (bool ok, bytes memory out) = token.staticcall(abi.encodeWithSignature("decimals()"));
        require(ok && out.length == 32);
        return abi.decode(out, (uint8));
    }
}
