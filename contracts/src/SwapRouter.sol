// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {ISwapRouter} from "./interfaces/ISwapRouter.sol";
import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {IERC8056} from "./interfaces/IERC8056.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";
import {SpecConstants} from "./libraries/SpecConstants.sol";

interface IUniswapV3PoolSwap {
    function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160 sqrtPriceLimitX96, bytes calldata data)
        external
        returns (int256 amount0, int256 amount1);
    function token0() external view returns (address);
}

/// @title SwapRouter
/// @notice Backend 3.3. An adapter between Giftavo contracts and allowlisted Uniswap pools (v3 and v4 behind one
///         interface). It holds nothing between calls and grants no allowance. Every swap passes nine guards, in
///         order; a failed guard reverts and the caller decides what that means.
contract SwapRouter is ISwapRouter, IUnlockCallback {
    using SafeERC20 for IERC20;

    ICanonicalStockRegistry public immutable registry;
    IERC20 public immutable usdg;
    IPoolManager public immutable poolManager;
    /// @dev 10 ** (18 - USDG decimals): USDG units to 18-decimal USD.
    uint256 internal immutable usdgScale;
    uint256 public immutable sequencerGrace;
    uint256 public immutable multiplierWindow;
    uint256 public immutable maxHeldAge;
    address internal immutable deployer;

    /// @notice GiftEscrow, GroupGift, RecurringGift, CardRedeemer and Burner, set once at deployment.
    mapping(address => bool) public isCaller;
    bool public wired;

    uint160 internal constant V3_MIN_SQRT_PRICE_PLUS_ONE = 4295128740;
    uint160 internal constant V3_MAX_SQRT_PRICE_MINUS_ONE = 1461446703485210103287273052203988822378723970341;

    // transient: the v3 pool being called, and the reentrancy lock
    bytes32 internal constant ACTIVE_POOL_SLOT = keccak256("giftavo.swaprouter.activepool");
    bytes32 internal constant LOCK_SLOT = keccak256("giftavo.swaprouter.lock");

    error NotCaller();
    error AlreadyWired();
    error Reentrancy();
    error DirectionNotAllowed(address token, ICanonicalStockRegistry.Status status);
    error SequencerDown();
    error SequencerGrace();
    error PauseFlagUp();
    error PauseFlagUnreadable();
    error MultiplierWindow();
    error FeedBadAnswer();
    error Stale(uint256 age);
    error OutsideBand(uint256 bandBps);
    error CallerLimit();
    error SizeCap(uint256 usdgAmount, uint256 cap);
    error NotPool();
    error PartialFill();
    error BadFeedDecimals();
    error ZeroAmount();

    constructor(
        ICanonicalStockRegistry registry_,
        IPoolManager poolManager_,
        uint256 sequencerGrace_,
        uint256 multiplierWindow_,
        uint256 maxHeldAge_
    ) {
        registry = registry_;
        usdg = IERC20(registry_.usdg());
        poolManager = poolManager_;
        usdgScale = 10 ** (18 - IERC20Metadata(address(usdg)).decimals());
        sequencerGrace = sequencerGrace_;
        multiplierWindow = multiplierWindow_;
        maxHeldAge = maxHeldAge_;
        deployer = msg.sender;
    }

    /// @notice One time, by the deployer, before hand-off: fixes the callers forever.
    function wire(address[] calldata callers) external {
        if (msg.sender != deployer || wired) revert AlreadyWired();
        wired = true;
        for (uint256 i; i < callers.length; ++i) {
            isCaller[callers[i]] = true;
        }
    }

    modifier onlyCaller() {
        if (!isCaller[msg.sender]) revert NotCaller();
        bytes32 slot = LOCK_SLOT;
        uint256 locked;
        assembly {
            locked := tload(slot)
        }
        if (locked != 0) revert Reentrancy();
        assembly {
            tstore(slot, 1)
        }
        _;
        assembly {
            tstore(slot, 0)
        }
    }

    // ------------------------------------------------------------------ swaps

    // slither-disable-next-line reentrancy-balance
    function buyExactIn(address token, uint256 usdgIn, uint256 minRawOut, bytes32 poolId)
        external
        onlyCaller
        returns (uint256 rawOut)
    {
        if (usdgIn == 0) revert ZeroAmount();
        (Regime r, uint256 ref, ICanonicalStockRegistry.TokenConfig memory cfg) = _guards(token, true);
        usdg.safeTransferFrom(msg.sender, address(this), usdgIn);
        uint256 before = IERC20(token).balanceOf(address(this));
        _swap(token, poolId, address(usdg), token, int256(usdgIn), true);
        rawOut = IERC20(token).balanceOf(address(this)) - before;
        _band(r, ref, usdgIn, rawOut); // guard 7
        if (rawOut < minRawOut) revert CallerLimit(); // guard 8
        if (usdgIn > cfg.maxUsdgPerSwap) revert SizeCap(usdgIn, cfg.maxUsdgPerSwap); // guard 9
        _sweep(address(usdg)); // nothing should remain; returned if a pool took less
        IERC20(token).safeTransfer(msg.sender, rawOut);
    }

    // slither-disable-next-line reentrancy-balance
    function sellExactIn(address token, uint256 rawIn, uint256 minUsdgOut, bytes32 poolId)
        external
        onlyCaller
        returns (uint256 usdgOut)
    {
        if (rawIn == 0) revert ZeroAmount();
        (Regime r, uint256 ref, ICanonicalStockRegistry.TokenConfig memory cfg) = _guards(token, false);
        IERC20(token).safeTransferFrom(msg.sender, address(this), rawIn);
        uint256 before = usdg.balanceOf(address(this));
        _swap(token, poolId, token, address(usdg), int256(rawIn), true);
        usdgOut = usdg.balanceOf(address(this)) - before;
        _band(r, ref, usdgOut, rawIn); // guard 7
        if (usdgOut < minUsdgOut) revert CallerLimit(); // guard 8
        if (usdgOut > cfg.maxUsdgPerSwap) revert SizeCap(usdgOut, cfg.maxUsdgPerSwap); // guard 9
        _sweep(token);
        usdg.safeTransfer(msg.sender, usdgOut);
    }

    // slither-disable-next-line reentrancy-balance
    function sellForExactOut(address token, uint256 usdgOut, uint256 maxRawIn, bytes32 poolId)
        external
        onlyCaller
        returns (uint256 rawIn)
    {
        if (usdgOut == 0) revert ZeroAmount();
        (Regime r, uint256 ref, ICanonicalStockRegistry.TokenConfig memory cfg) = _guards(token, false);
        IERC20(token).safeTransferFrom(msg.sender, address(this), maxRawIn);
        uint256 rawBefore = IERC20(token).balanceOf(address(this));
        uint256 usdgBefore = usdg.balanceOf(address(this));
        _swap(token, poolId, token, address(usdg), int256(usdgOut), false);
        if (usdg.balanceOf(address(this)) - usdgBefore != usdgOut) revert PartialFill();
        rawIn = rawBefore - IERC20(token).balanceOf(address(this));
        _band(r, ref, usdgOut, rawIn); // guard 7
        if (rawIn > maxRawIn) revert CallerLimit(); // guard 8
        if (usdgOut > cfg.maxUsdgPerSwap) revert SizeCap(usdgOut, cfg.maxUsdgPerSwap); // guard 9
        usdg.safeTransfer(msg.sender, usdgOut);
        _sweep(token); // unsold stock back to the caller
    }

    // ------------------------------------------------------------------ views

    /// @notice Guard 5 alone, for callers that need LIVE (executeBuy). Reverts on a bad answer.
    function regime(address token) external view returns (Regime r) {
        ICanonicalStockRegistry.TokenConfig memory cfg = registry.config(token);
        (r,) = _regimeAndAnswer(token, cfg);
    }

    /// @notice Guard 6: USD (18 decimals) per 1e18 raw. The multiplier is applied once, never twice.
    function referencePrice(address token) external view returns (uint256) {
        ICanonicalStockRegistry.TokenConfig memory cfg = registry.config(token);
        (, int256 answer) = _regimeAndAnswer(token, cfg);
        return _reference(token, cfg, answer);
    }

    // ------------------------------------------------------------------ guards 1 to 6

    // slither-disable-next-line unused-return
    function _guards(address token, bool isBuy)
        internal
        view
        returns (Regime r, uint256 ref, ICanonicalStockRegistry.TokenConfig memory cfg)
    {
        // 1. registry status allows the direction: buys need ACTIVE, sells any canonical status
        ICanonicalStockRegistry.Status s = registry.status(token);
        bool allowed = isBuy ? s == ICanonicalStockRegistry.Status.ACTIVE : registry.isCanonical(token);
        if (!allowed) revert DirectionNotAllowed(token, s);
        cfg = registry.config(token);

        // 2. sequencer up, and for the grace period, when a sequencer uptime feed is set. While none is set (Robinhood
        //    Chain publishes none; owner decision N-018) this guard is skipped and guards 3 to 9 (pause flag, multiplier
        //    window, the feed-age regime with the exchange calendar, the price band) still apply. The admin multisig
        //    sets a feed through the timelock (registry.setSettings) once one is published.
        address seq = registry.sequencerFeed();
        if (seq != address(0)) {
            (, int256 seqAnswer, uint256 startedAt,,) = IAggregatorV3(seq).latestRoundData();
            if (seqAnswer != 0) revert SequencerDown();
            if (startedAt == 0 || block.timestamp - startedAt < sequencerGrace) revert SequencerGrace();
        }

        // 3. the token's pause flag is false; unreadable means revert
        try IERC8056(cfg.pauseFlagSource).oraclePaused() returns (bool p) {
            if (p) revert PauseFlagUp();
        } catch {
            revert PauseFlagUnreadable();
        }

        // 4. multiplier window, both sides of effectiveAt
        uint256 e = IERC8056(token).effectiveAt();
        if (block.timestamp + multiplierWindow >= e && block.timestamp <= e + multiplierWindow) revert MultiplierWindow();

        // 5. regime
        int256 answer;
        (r, answer) = _regimeAndAnswer(token, cfg);
        if (r == Regime.STALE) revert Stale(0);

        // 6. reference price
        ref = _reference(token, cfg, answer);
    }

    // slither-disable-next-line unused-return
    function _regimeAndAnswer(address token, ICanonicalStockRegistry.TokenConfig memory cfg)
        internal
        view
        returns (Regime r, int256 answer)
    {
        uint256 updatedAt;
        (, answer,, updatedAt,) = IAggregatorV3(cfg.feed).latestRoundData();
        if (answer <= 0 || updatedAt == 0 || updatedAt > block.timestamp) revert FeedBadAnswer();
        uint256 age = block.timestamp - updatedAt;
        if (age <= cfg.liveMaxAge && registry.isOpen(token, block.timestamp)) r = Regime.LIVE;
        else if (age <= maxHeldAge) r = Regime.HELD;
        else r = Regime.STALE;
    }

    function _reference(address token, ICanonicalStockRegistry.TokenConfig memory cfg, int256 answer)
        internal
        view
        returns (uint256)
    {
        if (cfg.feedDecimals > 18) revert BadFeedDecimals();
        uint256 p = uint256(answer) * 10 ** (18 - cfg.feedDecimals);
        if (cfg.multiplierEmbedded) return p;
        return p * IERC8056(token).uiMultiplier() / 1e18;
    }

    /// @dev Guard 7: the executed price usdg/raw within the band of the reference, on both sides, after the pool fee.
    // slither-disable-next-line incorrect-equality
    function _band(Regime r, uint256 ref, uint256 usdgAmount, uint256 raw) internal view {
        uint256 band = r == Regime.LIVE ? registry.liveBandBps() : registry.heldBandBps();
        uint256 paid = usdgAmount * usdgScale * 1e18 * SpecConstants.BPS;
        uint256 refValue = raw * ref;
        if (raw == 0 || paid < refValue * (SpecConstants.BPS - band) || paid > refValue * (SpecConstants.BPS + band)) {
            revert OutsideBand(band);
        }
    }

    // ------------------------------------------------------------------ venues

    /// @param amount exact input if `exactIn`, else exact output
    /// @dev The token out is measured by the caller as a balance difference, so it is not needed here.
    // slither-disable-next-line unused-return
    function _swap(address token, bytes32 poolId, address tokenIn, address, int256 amount, bool exactIn) internal {
        ICanonicalStockRegistry.Pool memory p = registry.pool(token, poolId);
        if (p.venue == ICanonicalStockRegistry.Venue.V3) {
            bool zeroForOne = IUniswapV3PoolSwap(p.v3Pool).token0() == tokenIn;
            bytes32 slot = ACTIVE_POOL_SLOT;
            address v3 = p.v3Pool;
            assembly {
                tstore(slot, v3)
            }
            IUniswapV3PoolSwap(p.v3Pool).swap(
                address(this),
                zeroForOne,
                exactIn ? amount : -amount,
                zeroForOne ? V3_MIN_SQRT_PRICE_PLUS_ONE : V3_MAX_SQRT_PRICE_MINUS_ONE,
                ""
            );
            assembly {
                tstore(slot, 0)
            }
        } else {
            ICanonicalStockRegistry.V4Key memory k = p.v4Key;
            PoolKey memory key = PoolKey({
                currency0: Currency.wrap(k.currency0),
                currency1: Currency.wrap(k.currency1),
                fee: k.fee,
                tickSpacing: k.tickSpacing,
                hooks: IHooks(k.hooks)
            });
            bool zeroForOne = k.currency0 == tokenIn;
            // v4: negative amountSpecified is exact input
            poolManager.unlock(abi.encode(key, zeroForOne, exactIn ? -amount : amount));
        }
    }

    function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata) external {
        bytes32 slot = ACTIVE_POOL_SLOT;
        address expected;
        assembly {
            expected := tload(slot)
        }
        if (msg.sender != expected || expected == address(0)) revert NotPool();
        if (amount0Delta > 0) _pay(_v3Token(msg.sender, true), msg.sender, uint256(amount0Delta));
        if (amount1Delta > 0) _pay(_v3Token(msg.sender, false), msg.sender, uint256(amount1Delta));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert NotPool();
        (PoolKey memory key, bool zeroForOne, int256 amountSpecified) = abi.decode(data, (PoolKey, bool, int256));
        BalanceDelta delta = poolManager.swap(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: amountSpecified,
                sqrtPriceLimitX96: zeroForOne ? 4295128740 : 1461446703485210103287273052203988822378723970341
            }),
            ""
        );
        _settleOrTake(key.currency0, delta.amount0());
        _settleOrTake(key.currency1, delta.amount1());
        return "";
    }

    // slither-disable-next-line unused-return
    function _settleOrTake(Currency c, int128 d) internal {
        if (d < 0) {
            poolManager.sync(c);
            _pay(Currency.unwrap(c), address(poolManager), uint256(uint128(-d)));
            poolManager.settle();
        } else if (d > 0) {
            poolManager.take(c, address(this), uint256(uint128(d)));
        }
    }

    /// @dev Pays a pool from what the caller handed over. More than that breaks the caller's own limit (guard 8):
    ///      an exact-output sale that needs more stock than `maxRawIn`.
    function _pay(address token, address to, uint256 amount) internal {
        if (IERC20(token).balanceOf(address(this)) < amount) revert CallerLimit();
        IERC20(token).safeTransfer(to, amount);
    }

    function _v3Token(address v3, bool zero) internal view returns (address) {
        (bool ok, bytes memory out) = v3.staticcall(abi.encodeWithSignature(zero ? "token0()" : "token1()"));
        require(ok);
        return abi.decode(out, (address));
    }

    /// @dev Returns anything of `token` left in the router to the caller, so the router holds nothing after a call.
    function _sweep(address token) internal {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b > 0) IERC20(token).safeTransfer(msg.sender, b);
    }
}
