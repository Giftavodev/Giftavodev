// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IAllowanceTransfer} from "permit2/src/interfaces/IAllowanceTransfer.sol";
import {Governed} from "./Governed.sol";
import {IGiftEscrow} from "./interfaces/IGiftEscrow.sol";
import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {IFeeSchedule} from "./interfaces/IFeeSchedule.sol";
import {EntryPermits} from "./libraries/EntryPermits.sol";

/// @title RecurringGift
/// @notice Backend 3.6 ("Stock of the month"). Paid from a Permit2 allowance with a total limit and an expiration.
///         At most one successful run per period; a missed period is skipped, never doubled; failed pulls in two
///         periods in a row end the plan. Pause blocks `createPlan` and `run` only.
contract RecurringGift is Governed, EIP712, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_COUNT = 24;
    uint256 public constant MAX_ROTATION = 12;
    bytes32 public constant BIND_TYPEHASH = keccak256("Bind(uint256 planId,address recipient)");

    enum PlanState {
        NONE,
        ACTIVE,
        ENDED
    }

    struct PlanParams {
        address claimKey;
        uint64 period;
        uint8 count;
        uint256 usdgPerPeriod;
        /// @dev the Permit2 allowance's total limit, which pulls can never exceed
        uint256 totalLimit;
        /// @dev seconds from each run to that period's gift expiry
        uint64 giftExpiry;
        address guard;
    }

    struct Plan {
        address sender;
        PlanState state;
        address claimKey;
        address guard;
        address recipient;
        uint64 start;
        uint64 period;
        uint64 giftExpiry;
        uint8 count;
        uint8 runs;
        uint256 usdgPerPeriod;
        uint256 totalLimit;
        uint256 pulled;
    }

    struct RotationLeg {
        address token;
        bytes32 poolId;
    }

    ICanonicalStockRegistry public immutable registry;
    IGiftEscrow public immutable escrow;
    ISwapRouter public immutable router;
    IFeeSchedule public immutable fees;
    IAllowanceTransfer public immutable permit2;
    IERC20 public immutable usdg;
    address public immutable feeSplitter;
    uint256 public immutable planPeriodMin;

    // slither-disable-next-line uninitialized-state
    mapping(uint256 => Plan) internal _plans;
    mapping(uint256 => RotationLeg[]) internal _rotation;
    mapping(uint256 => mapping(uint256 => bool)) public succeededIn; // planId => period
    mapping(uint256 => mapping(uint256 => bool)) public failedIn; // planId => period
    mapping(uint256 => uint256) public planOfGift;
    mapping(uint256 => bool) public returnCredited;
    /// @notice Stock from period gifts that came back unclaimed, credited to the plan's sender.
    mapping(address => mapping(address => uint256)) public credit; // sender => token => raw
    mapping(uint256 => bool) public entryNonceUsed;
    uint256 public nextPlanId = 1;

    event PlanCreated(uint256 indexed planId, address indexed sender, uint256 usdgPerPeriod, uint8 count);
    event Ran(uint256 indexed planId, uint256 indexed period, address token, uint256 raw, uint256 giftId);
    event PullFailed(uint256 indexed planId, uint256 indexed period);
    event PlanEnded(uint256 indexed planId, string reason);
    event Bound(uint256 indexed planId, address indexed recipient);
    event Credited(uint256 indexed giftId, address indexed sender);
    event Withdrawn(address indexed sender, address indexed token, uint256 raw);

    error ZeroClaimKey();
    error BadPeriod();
    error BadCount();
    error BadRotation();
    error WrongState(PlanState state);
    error PlanComplete();
    error AlreadyRan();
    error NotSender();
    error NotRecipient();
    error AlreadyBound();
    error BadLinkSignature();
    error BadGuardSignature();
    error BadRecipient();
    error NotReturned();
    error AlreadyCredited();
    error PermitExpired();
    error PermitNonceUsed();
    error PermitSigner();
    error PermitSender();
    error PermitLegs();
    error GuardRequired();
    error AboveUsdCap();
    error GiftAmount(uint256 usdg);
    error BadPull();

    constructor(
        ICanonicalStockRegistry registry_,
        IGiftEscrow escrow_,
        ISwapRouter router_,
        IFeeSchedule fees_,
        IAllowanceTransfer permit2_,
        address feeSplitter_,
        uint256 planPeriodMin_
    ) Governed(registry_) EIP712("Giftavo RecurringGift", "1") {
        registry = registry_;
        escrow = escrow_;
        router = router_;
        fees = fees_;
        permit2 = permit2_;
        usdg = IERC20(registry_.usdg());
        feeSplitter = feeSplitter_;
        planPeriodMin = planPeriodMin_;
    }

    // =================================================================== entries

    function createPlan(PlanParams calldata p, RotationLeg[] calldata rotation, EntryPermits.EntryPermit calldata ep)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 planId)
    {
        if (p.claimKey == address(0)) revert ZeroClaimKey();
        if (p.period < planPeriodMin) revert BadPeriod();
        if (p.count == 0 || p.count > MAX_COUNT) revert BadCount();
        uint256 n = rotation.length;
        if (n == 0 || n > MAX_ROTATION) revert BadRotation();
        address[] memory tokens = new address[](n);
        uint256[] memory amounts = new uint256[](n);
        for (uint256 i; i < n; ++i) {
            registry.requireGiftable(rotation[i].token);
            tokens[i] = rotation[i].token;
            amounts[i] = p.usdgPerPeriod;
        }
        _useEntryPermit(ep, msg.sender, EntryPermits.legsHash(tokens, amounts), p.guard);
        if (p.usdgPerPeriod > ep.usdCap) revert AboveUsdCap();
        _requireGiftAmount(p.usdgPerPeriod);

        planId = nextPlanId++;
        Plan storage plan = _plans[planId];
        plan.sender = msg.sender;
        plan.state = PlanState.ACTIVE;
        plan.claimKey = p.claimKey;
        plan.guard = p.guard;
        plan.start = uint64(block.timestamp);
        plan.period = p.period;
        plan.giftExpiry = p.giftExpiry;
        plan.count = p.count;
        plan.usdgPerPeriod = p.usdgPerPeriod;
        plan.totalLimit = p.totalLimit;
        for (uint256 i; i < n; ++i) {
            _rotation[planId].push(rotation[i]);
        }
        emit PlanCreated(planId, msg.sender, p.usdgPerPeriod, p.count);
    }

    /// @notice Anyone, once per period, with a fresh EntryPermit for the plan's sender (legs hash: plan id and period).
    ///         The pull sits in a try: a pull that fails for lack of balance or allowance is recorded, once per period,
    ///         instead of reverting. A buy that a guard blocks reverts the whole call, so nothing is pulled.
    // slither-disable-next-line reentrancy-no-eth,unused-return
    function run(uint256 planId, uint256 minRawOut, EntryPermits.EntryPermit calldata ep)
        external
        nonReentrant
        whenNotPaused
        returns (bool ran)
    {
        Plan storage plan = _plans[planId];
        if (plan.state != PlanState.ACTIVE) revert WrongState(plan.state);
        uint256 period = (block.timestamp - plan.start) / plan.period;
        if (period >= plan.count) revert PlanComplete();
        if (succeededIn[planId][period]) revert AlreadyRan();
        _useEntryPermit(ep, plan.sender, keccak256(abi.encode(planId, period)), plan.guard);
        if (plan.usdgPerPeriod > ep.usdCap) revert AboveUsdCap();
        // every period is a new entry: the caps are checked again (Backend 3.6), the registry's gift range included
        _requireGiftAmount(plan.usdgPerPeriod);

        uint256 amount = plan.usdgPerPeriod;
        uint256 fee = fees.flatFee(plan.sender, amount) + fees.spreadFee(plan.sender, amount);
        uint256 total = amount + fee;

        if (!_pull(plan, total)) {
            if (!failedIn[planId][period]) {
                failedIn[planId][period] = true;
                emit PullFailed(planId, period);
                if (period > 0 && failedIn[planId][period - 1] && !succeededIn[planId][period - 1]) {
                    plan.state = PlanState.ENDED;
                    emit PlanEnded(planId, "two periods in a row without USDG");
                }
            }
            return false;
        }

        succeededIn[planId][period] = true;
        plan.pulled += total;
        plan.runs += 1;
        usdg.safeTransfer(feeSplitter, fee);

        RotationLeg memory leg = _rotation[planId][period % _rotation[planId].length];
        IERC20 tok = IERC20(leg.token);
        uint256 b = tok.balanceOf(address(this));
        usdg.forceApprove(address(router), amount);
        router.buyExactIn(leg.token, amount, minRawOut, leg.poolId);
        usdg.forceApprove(address(router), 0);
        uint256 raw = tok.balanceOf(address(this)) - b;

        uint256 giftId = 0;
        if (plan.recipient != address(0)) {
            tok.safeTransfer(plan.recipient, raw);
        } else {
            IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](1);
            legs[0] = IGiftEscrow.Leg({token: leg.token, raw: raw});
            tok.forceApprove(address(escrow), raw);
            giftId = escrow.createFromSource(
                plan.sender, plan.claimKey, legs, 0, uint64(block.timestamp + plan.giftExpiry), plan.guard
            );
            tok.forceApprove(address(escrow), 0);
            planOfGift[giftId] = planId;
        }
        emit Ran(planId, period, leg.token, raw, giftId);
        return true;
    }

    // =================================================================== binding and stopping

    /// @notice Once: an EIP-712 signature by `claimKey` over the plan id and recipient, plus the guard's if the plan has
    ///         one. Later periods go straight to the recipient.
    // slither-disable-next-line unused-return
    function bind(uint256 planId, address recipient, bytes calldata linkSig, bytes calldata guardSig) external {
        Plan storage plan = _plans[planId];
        if (plan.state != PlanState.ACTIVE) revert WrongState(plan.state);
        if (plan.recipient != address(0)) revert AlreadyBound();
        if (recipient == address(0)) revert BadRecipient();
        bytes32 digest = bindDigest(planId, recipient);
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, linkSig);
        if (err != ECDSA.RecoverError.NoError || signer != plan.claimKey) revert BadLinkSignature();
        if (plan.guard != address(0) && !SignatureChecker.isValidSignatureNow(plan.guard, digest, guardSig)) {
            revert BadGuardSignature();
        }
        plan.recipient = recipient;
        emit Bound(planId, recipient);
    }

    function cancelPlan(uint256 planId) external {
        Plan storage plan = _plans[planId];
        if (msg.sender != plan.sender) revert NotSender();
        if (plan.state != PlanState.ACTIVE) revert WrongState(plan.state);
        plan.state = PlanState.ENDED;
        emit PlanEnded(planId, "cancelled by the sender");
    }

    function decline(uint256 planId) external {
        Plan storage plan = _plans[planId];
        if (plan.recipient == address(0) || msg.sender != plan.recipient) revert NotRecipient();
        if (plan.state != PlanState.ACTIVE) revert WrongState(plan.state);
        plan.state = PlanState.ENDED;
        emit PlanEnded(planId, "declined by the recipient");
    }

    // =================================================================== returned gifts (never paused)

    /// @notice Anyone: a period gift that came back from GiftEscrow is credited to the plan's sender.
    function creditReturned(uint256 giftId) external nonReentrant {
        uint256 planId = planOfGift[giftId];
        if (planId == 0) revert NotReturned();
        if (returnCredited[giftId]) revert AlreadyCredited();
        IGiftEscrow.State s = escrow.giftState(giftId);
        if (s != IGiftEscrow.State.CANCELLED && s != IGiftEscrow.State.REFUNDED) revert NotReturned();
        returnCredited[giftId] = true;
        address sender = _plans[planId].sender;
        IGiftEscrow.Leg[] memory legs = escrow.giftLegs(giftId);
        for (uint256 i; i < legs.length; ++i) {
            credit[sender][legs[i].token] += legs[i].raw;
        }
        emit Credited(giftId, sender);
    }

    /// @notice The sender withdraws credited stock at any time.
    function withdraw(address token) external nonReentrant {
        uint256 raw = credit[msg.sender][token];
        credit[msg.sender][token] = 0;
        if (raw > 0) IERC20(token).safeTransfer(msg.sender, raw);
        emit Withdrawn(msg.sender, token, raw);
    }

    // =================================================================== views

    function getPlan(uint256 planId) external view returns (Plan memory, RotationLeg[] memory) {
        return (_plans[planId], _rotation[planId]);
    }

    // slither-disable-next-line divide-before-multiply
    function nextRunAt(uint256 planId) external view returns (uint256) {
        Plan storage p = _plans[planId];
        uint256 period = (block.timestamp - p.start) / p.period;
        return succeededIn[planId][period] ? p.start + (period + 1) * p.period : p.start + period * p.period;
    }

    function bindDigest(uint256 planId, address recipient) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(BIND_TYPEHASH, planId, recipient)));
    }

    function entryPermitDigest(EntryPermits.EntryPermit calldata ep) public view returns (bytes32) {
        return _hashTypedDataV4(EntryPermits.structHash(ep));
    }

    // =================================================================== internal

    /// @dev Never more than the plan's total limit; false instead of a revert when the sender lacks USDG or allowance.
    function _pull(Plan storage plan, uint256 total) internal returns (bool) {
        if (plan.pulled + total > plan.totalLimit || total > type(uint160).max) return false;
        uint256 b = usdg.balanceOf(address(this));
        try permit2.transferFrom(plan.sender, address(this), uint160(total), address(usdg)) {
            if (usdg.balanceOf(address(this)) - b != total) revert BadPull();
            return true;
        } catch {
            return false;
        }
    }

    function _useEntryPermit(EntryPermits.EntryPermit calldata ep, address sender, bytes32 legsHash, address guard)
        internal
    {
        if (ep.sender != sender) revert PermitSender();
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

    /// @dev Each period is one gift: within the registry's gift range, as a direct gift (GiftEscrow).
    function _requireGiftAmount(uint256 usdg) internal view {
        if (usdg < registry.giftUsdgMin() || usdg > registry.giftUsdgMax()) revert GiftAmount(usdg);
    }
}
