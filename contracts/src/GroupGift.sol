// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {ISignatureTransfer} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {Governed} from "./Governed.sol";
import {IGiftEscrow} from "./interfaces/IGiftEscrow.sol";
import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {IFeeSchedule} from "./interfaces/IFeeSchedule.sol";
import {EntryPermits} from "./libraries/EntryPermits.sol";
import {SpecConstants} from "./libraries/SpecConstants.sol";

/// @title GroupGift
/// @notice Backend 3.5 ("Chip-in"). A pot of USDG that becomes one gift. Every contributor can take their money back
///         while the pot is open or void, and gets their part of the stock if the finished gift comes back.
///         Pause blocks `createPot`, `contribute` and `finalize`; never a withdrawal.
contract GroupGift is Governed, EIP712, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_LEGS = 5;

    enum PotState {
        NONE,
        OPEN,
        FINALIZED
    }

    struct TargetLeg {
        address token;
        uint256 weightBps;
        bytes32 poolId;
    }

    struct PotParams {
        address claimKey;
        uint64 closeAt;
        /// @dev seconds from finalize to the gift's expiry
        uint64 giftExpiry;
        address guard;
    }

    struct Pot {
        address organiser;
        PotState state;
        address claimKey;
        uint64 closeAt;
        uint64 giftExpiry;
        address guard;
        uint256 total;
        uint256 contributors;
        uint256 giftId;
        /// @dev at finalize: the total and the number of contributors the returned stock is shared between
        uint256 finalTotal;
        uint256 finalContributors;
        uint256 pulledCount;
    }

    ICanonicalStockRegistry public immutable registry;
    IGiftEscrow public immutable escrow;
    ISwapRouter public immutable router;
    IFeeSchedule public immutable fees;
    ISignatureTransfer public immutable permit2;
    IERC20 public immutable usdg;
    address public immutable feeSplitter;
    uint256 public immutable potVoid;
    uint256 public minContribution;

    // slither-disable-next-line uninitialized-state
    mapping(uint256 => Pot) internal _pots;
    mapping(uint256 => TargetLeg[]) internal _targets;
    mapping(uint256 => mapping(address => uint256)) public contribution;
    mapping(uint256 => mapping(address => bool)) public pulledReturn;
    mapping(uint256 => mapping(uint256 => uint256)) public returnedPaid; // potId => leg => raw paid out
    mapping(uint256 => bool) public entryNonceUsed;
    uint256 public nextPotId = 1;

    event PotCreated(uint256 indexed potId, address indexed organiser, uint64 closeAt);
    event Contributed(uint256 indexed potId, address indexed contributor, uint256 usdg);
    event Withdrawn(uint256 indexed potId, address indexed contributor, uint256 usdg);
    event Finalized(uint256 indexed potId, uint256 indexed giftId, uint256 total);
    event ReturnPulled(uint256 indexed potId, address indexed contributor);
    event MinContributionSet(uint256 usdg);

    error BadTargets();
    error ZeroClaimKey();
    error BadClose();
    error WrongState(PotState state);
    error PotClosed();
    error PotVoid();
    error BelowMinimum();
    error BelowGiftMinimum(uint256 total);
    error AboveGiftCap();
    error NothingToWithdraw();
    error NotOrganiser();
    error GiftNotReturned();
    error AlreadyPulled();
    error PermitExpired();
    error PermitNonceUsed();
    error PermitSigner();
    error PermitSender();
    error PermitLegs();
    error GuardRequired();
    error AboveUsdCap();

    constructor(
        ICanonicalStockRegistry registry_,
        IGiftEscrow escrow_,
        ISwapRouter router_,
        IFeeSchedule fees_,
        ISignatureTransfer permit2_,
        address feeSplitter_,
        uint256 potVoid_,
        uint256 minContribution_
    ) Governed(registry_) EIP712("Giftavo GroupGift", "1") {
        registry = registry_;
        escrow = escrow_;
        router = router_;
        fees = fees_;
        permit2 = permit2_;
        usdg = IERC20(registry_.usdg());
        feeSplitter = feeSplitter_;
        potVoid = potVoid_;
        minContribution = minContribution_;
    }

    function setMinContribution(uint256 usdg_) external onlyTimelock {
        minContribution = usdg_;
        emit MinContributionSet(usdg_);
    }

    // =================================================================== entries

    function createPot(PotParams calldata p, TargetLeg[] calldata targets, EntryPermits.EntryPermit calldata ep)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 potId)
    {
        if (p.claimKey == address(0)) revert ZeroClaimKey();
        if (p.closeAt <= block.timestamp) revert BadClose();
        uint256 n = targets.length;
        if (n == 0 || n > MAX_LEGS) revert BadTargets();
        address[] memory tokens = new address[](n);
        uint256[] memory weights = new uint256[](n);
        uint256 sum = 0;
        for (uint256 i; i < n; ++i) {
            registry.requireGiftable(targets[i].token);
            if (targets[i].weightBps == 0) revert BadTargets();
            for (uint256 j; j < i; ++j) {
                if (targets[j].token == targets[i].token) revert BadTargets();
            }
            tokens[i] = targets[i].token;
            weights[i] = targets[i].weightBps;
            sum += targets[i].weightBps;
        }
        if (sum != SpecConstants.BPS) revert BadTargets();
        _useEntryPermit(ep, EntryPermits.legsHash(tokens, weights), p.guard);

        potId = nextPotId++;
        Pot storage pot = _pots[potId];
        pot.organiser = msg.sender;
        pot.state = PotState.OPEN;
        pot.claimKey = p.claimKey;
        pot.closeAt = p.closeAt;
        pot.giftExpiry = p.giftExpiry;
        pot.guard = p.guard;
        for (uint256 i; i < n; ++i) {
            _targets[potId].push(targets[i]);
        }
        emit PotCreated(potId, msg.sender, p.closeAt);
    }

    /// @notice USDG through Permit2, with the contributor's own EntryPermit (legs hash: pot id and amount).
    function contribute(
        uint256 potId,
        uint256 amount,
        EntryPermits.EntryPermit calldata ep,
        ISignatureTransfer.PermitTransferFrom calldata permit,
        bytes calldata signature
    ) external nonReentrant whenNotPaused {
        Pot storage pot = _pots[potId];
        if (pot.state != PotState.OPEN) revert WrongState(pot.state);
        if (block.timestamp >= pot.closeAt) revert PotClosed();
        if (amount < minContribution) revert BelowMinimum();
        if (pot.total + amount > registry.giftUsdgMax()) revert AboveGiftCap();
        _useEntryPermit(ep, keccak256(abi.encode(potId, amount)), pot.guard);
        if (amount > ep.usdCap) revert AboveUsdCap();
        if (permit.permitted.token != address(usdg)) revert BadTargets();

        uint256 b = usdg.balanceOf(address(this));
        permit2.permitTransferFrom(
            permit,
            ISignatureTransfer.SignatureTransferDetails({to: address(this), requestedAmount: amount}),
            msg.sender,
            signature
        );
        uint256 got = usdg.balanceOf(address(this)) - b;
        if (contribution[potId][msg.sender] == 0) pot.contributors += 1;
        contribution[potId][msg.sender] += got;
        pot.total += got;
        emit Contributed(potId, msg.sender, got);
    }

    /// @notice The organiser at any time, anyone after `closeAt`, until the pot is void. Takes the fee, buys each leg and
    ///         registers the gift in GiftEscrow with source POT.
    // slither-disable-next-line unused-return
    function finalize(uint256 potId) external nonReentrant whenNotPaused returns (uint256 giftId) {
        Pot storage pot = _pots[potId];
        if (pot.state != PotState.OPEN) revert WrongState(pot.state);
        if (msg.sender != pot.organiser && block.timestamp < pot.closeAt) revert NotOrganiser();
        if (isVoid(potId)) revert PotVoid();
        uint256 total = pot.total;
        // a pot becomes a gift, so it meets the gift minimum (Backend 10, "Dust gift spam": "$10 minimum"); below it the
        // pot stays open and every contributor can still withdraw
        if (total < registry.giftUsdgMin()) revert BelowGiftMinimum(total);
        pot.state = PotState.FINALIZED;
        pot.finalTotal = total;
        pot.finalContributors = pot.contributors;

        uint256 flat = fees.flatFee(pot.organiser, total);
        uint256 spread = fees.spreadFee(pot.organiser, total - flat);
        uint256 purchase = total - flat - spread;
        usdg.safeTransfer(feeSplitter, flat + spread);

        TargetLeg[] storage t = _targets[potId];
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](t.length);
        uint256 spent = 0;
        for (uint256 i; i < t.length; ++i) {
            uint256 part = i + 1 == t.length ? purchase - spent : purchase * t[i].weightBps / SpecConstants.BPS;
            spent += part;
            IERC20 tok = IERC20(t[i].token);
            uint256 b = tok.balanceOf(address(this));
            usdg.forceApprove(address(router), part);
            router.buyExactIn(t[i].token, part, 0, t[i].poolId);
            usdg.forceApprove(address(router), 0);
            legs[i] = IGiftEscrow.Leg({token: t[i].token, raw: tok.balanceOf(address(this)) - b});
            tok.forceApprove(address(escrow), legs[i].raw);
        }
        giftId = escrow.createFromSource(
            pot.organiser, pot.claimKey, legs, 0, uint64(block.timestamp + pot.giftExpiry), pot.guard
        );
        for (uint256 i; i < legs.length; ++i) {
            IERC20(legs[i].token).forceApprove(address(escrow), 0);
        }
        pot.giftId = giftId;
        emit Finalized(potId, giftId, total);
    }

    // =================================================================== exits (never paused)

    /// @notice Any contributor, any time while the pot is open, or once it is void.
    function withdrawContribution(uint256 potId) external nonReentrant {
        Pot storage pot = _pots[potId];
        if (pot.state != PotState.OPEN) revert WrongState(pot.state);
        uint256 amount = contribution[potId][msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        contribution[potId][msg.sender] = 0;
        pot.total -= amount;
        pot.contributors -= 1;
        usdg.safeTransfer(msg.sender, amount);
        emit Withdrawn(potId, msg.sender, amount);
    }

    /// @notice If the pot's gift came back (cancel or expiry), each contributor pulls raw x contribution / total per leg,
    ///         rounded down; the last to pull receives what is left of this pot's own recorded legs.
    function pullReturned(uint256 potId) external nonReentrant {
        Pot storage pot = _pots[potId];
        if (pot.state != PotState.FINALIZED) revert WrongState(pot.state);
        IGiftEscrow.State s = escrow.giftState(pot.giftId);
        if (s != IGiftEscrow.State.CANCELLED && s != IGiftEscrow.State.REFUNDED) revert GiftNotReturned();
        uint256 c = contribution[potId][msg.sender];
        if (c == 0) revert NothingToWithdraw();
        if (pulledReturn[potId][msg.sender]) revert AlreadyPulled();
        pulledReturn[potId][msg.sender] = true;
        bool last = ++pot.pulledCount == pot.finalContributors;
        IGiftEscrow.Leg[] memory legs = escrow.giftLegs(pot.giftId);
        for (uint256 i; i < legs.length; ++i) {
            uint256 part = last ? legs[i].raw - returnedPaid[potId][i] : legs[i].raw * c / pot.finalTotal;
            returnedPaid[potId][i] += part;
            if (part > 0) IERC20(legs[i].token).safeTransfer(msg.sender, part);
        }
        emit ReturnPulled(potId, msg.sender);
    }

    // =================================================================== views

    /// @notice No purchase within `potVoid` of `closeAt`: contributors withdraw their USDG.
    function isVoid(uint256 potId) public view returns (bool) {
        Pot storage pot = _pots[potId];
        return pot.state == PotState.OPEN && block.timestamp > pot.closeAt + potVoid;
    }

    function getPot(uint256 potId) external view returns (Pot memory, TargetLeg[] memory) {
        return (_pots[potId], _targets[potId]);
    }

    function entryPermitDigest(EntryPermits.EntryPermit calldata ep) public view returns (bytes32) {
        return _hashTypedDataV4(EntryPermits.structHash(ep));
    }

    // =================================================================== internal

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
}
