// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ICanonicalStockRegistry} from "./interfaces/ICanonicalStockRegistry.sol";
import {IERC8056} from "./interfaces/IERC8056.sol";
import {IAggregatorV3} from "./interfaces/IAggregatorV3.sol";

interface IUniswapV3PoolLike {
    function factory() external view returns (address);
    function token0() external view returns (address);
    function token1() external view returns (address);
    function fee() external view returns (uint24);
}

interface IUniswapV3FactoryLike {
    function getPool(address a, address b, uint24 fee) external view returns (address);
}

/// @title CanonicalStockRegistry
/// @notice Backend 3.1. Unknown token means no: every lookup of a token that was never activated reverts, and there is
///         no default-true path. The timelock adds and loosens; a guardian can only tighten (BUY_PAUSED). Status never
///         traps a gift: exits never consult it.
contract CanonicalStockRegistry is ICanonicalStockRegistry {
    address public immutable override timelock;
    address public immutable override usdg;
    /// @notice The canonical Uniswap v3 factory: a v3 pool is accepted only if this factory made it.
    address public immutable v3Factory;

    mapping(address => bool) public override isGuardian;
    mapping(address => Status) internal _status;
    mapping(address => TokenConfig) internal _config;
    mapping(address => mapping(bytes32 => Pool)) internal _pools;
    mapping(address => Closure[]) internal _closures;
    /// @notice v4 hooks allowed in a registered pool (Backend 3.1: a hook can tax a swap).
    mapping(address => bool) public hookAllowed;

    address public override sequencerFeed;
    uint256 public override liveBandBps;
    uint256 public override heldBandBps;
    address public override policySigner;
    uint256 public override giftUsdgMin;
    uint256 public override giftUsdgMax;
    /// @notice The email-code guard (claim-relayer's guard signer). A gift whose EntryPermit requires a guard must name
    ///         exactly this address (Backend 3.2, the guard above $250; owner decision S-035).
    address public override guardSigner;

    event GuardianSet(address indexed account, bool allowed);
    event Activated(address indexed token, bytes32 evidenceHash);
    event StatusChanged(address indexed token, Status status);
    event ConfigChanged(address indexed token);
    event PoolAdded(address indexed token, bytes32 indexed poolId, Venue venue);
    event PoolRemoved(address indexed token, bytes32 indexed poolId);
    event HookAllowed(address indexed hook, bool allowed);
    event CalendarSet(address indexed token, uint256 openHours, uint256 closures);
    event SettingsChanged();

    error NotTimelock();
    error NotGuardian();
    error UnknownToken(address token);
    error NotGiftable(address token, Status status);
    error AlreadyActive(address token);
    error ProbeFailed(string what);
    error BadPool();
    error HookNotAllowed(address hook);
    error PoolNotAllowed(address token, bytes32 poolId);
    error BadStatusChange();
    error BadClosure();
    error ZeroAddress();
    error BadSettings();

    modifier onlyTimelock() {
        if (msg.sender != timelock) revert NotTimelock();
        _;
    }

    constructor(address timelock_, address usdg_, address v3Factory_, address[] memory guardians) {
        if (timelock_ == address(0) || usdg_ == address(0)) revert ZeroAddress();
        timelock = timelock_;
        usdg = usdg_;
        v3Factory = v3Factory_;
        for (uint256 i; i < guardians.length; ++i) {
            isGuardian[guardians[i]] = true;
            emit GuardianSet(guardians[i], true);
        }
    }

    // ------------------------------------------------------------------ reads (fail closed)

    function status(address token) external view override returns (Status) {
        return _status[token];
    }

    function isCanonical(address token) public view override returns (bool) {
        Status s = _status[token];
        return s == Status.ACTIVE || s == Status.BUY_PAUSED || s == Status.RETIRED;
    }

    function requireGiftable(address token) external view override {
        Status s = _status[token];
        if (s != Status.ACTIVE) revert NotGiftable(token, s);
    }

    function config(address token) external view override returns (TokenConfig memory) {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        return _config[token];
    }

    function pool(address token, bytes32 poolId) external view override returns (Pool memory p) {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        p = _pools[token][poolId];
        if (p.venue == Venue.NONE) revert PoolNotAllowed(token, poolId);
    }

    function closures(address token) external view returns (Closure[] memory) {
        return _closures[token];
    }

    /// @notice The token's exchange calendar: open if the hour of the week is open and no closure covers the time.
    function isOpen(address token, uint256 timestamp) public view override returns (bool) {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        // unix time 0 was a Thursday; shift by 3 days so hour 0 is Monday 00:00 UTC
        uint256 hourOfWeek = ((timestamp / 1 hours) + 72) % 168;
        if ((_config[token].openHours >> hourOfWeek) & 1 == 0) return false;
        Closure[] storage c = _closures[token];
        for (uint256 i; i < c.length; ++i) {
            if (timestamp >= c[i].start && timestamp < c[i].end) return false;
        }
        return true;
    }

    // ------------------------------------------------------------------ timelock: add and loosen

    /// @notice Runs the on-chain probes and stores the entry (Backend 3.1). Proof that the address is the issuer's
    ///         token is produced off-chain and recorded as `evidenceHash`.
    function activate(address token, TokenConfig calldata cfg) external onlyTimelock {
        if (_status[token] != Status.NONE) revert AlreadyActive(token);
        _probe(token, cfg);
        _config[token] = cfg;
        _status[token] = Status.ACTIVE;
        emit Activated(token, cfg.evidenceHash);
        emit StatusChanged(token, Status.ACTIVE);
    }

    function setConfig(address token, TokenConfig calldata cfg) external onlyTimelock {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        _probe(token, cfg);
        _config[token] = cfg;
        emit ConfigChanged(token);
    }

    /// @notice The timelock moves a token between ACTIVE, BUY_PAUSED and RETIRED. NONE is never set again.
    function setStatus(address token, Status s) external onlyTimelock {
        if (_status[token] == Status.NONE || s == Status.NONE) revert BadStatusChange();
        _status[token] = s;
        emit StatusChanged(token, s);
    }

    function addPool(address token, Pool calldata p) external onlyTimelock returns (bytes32 poolId) {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        if (p.venue == Venue.V3) {
            IUniswapV3PoolLike v3 = IUniswapV3PoolLike(p.v3Pool);
            if (p.v3Pool.code.length == 0 || v3.factory() != v3Factory) revert BadPool();
            (address a, address b) = (v3.token0(), v3.token1());
            if (!((a == token && b == usdg) || (a == usdg && b == token))) revert BadPool();
            if (IUniswapV3FactoryLike(v3Factory).getPool(a, b, v3.fee()) != p.v3Pool) revert BadPool();
            poolId = bytes32(uint256(uint160(p.v3Pool)));
        } else if (p.venue == Venue.V4) {
            V4Key calldata k = p.v4Key;
            (address lo, address hi) = token < usdg ? (token, usdg) : (usdg, token);
            if (k.currency0 != lo || k.currency1 != hi) revert BadPool();
            if (k.hooks != address(0) && !hookAllowed[k.hooks]) revert HookNotAllowed(k.hooks);
            poolId = keccak256(abi.encode(k));
        } else {
            revert BadPool();
        }
        _pools[token][poolId] = p;
        emit PoolAdded(token, poolId, p.venue);
    }

    function removePool(address token, bytes32 poolId) external onlyTimelock {
        delete _pools[token][poolId];
        emit PoolRemoved(token, poolId);
    }

    function setHookAllowed(address hook, bool allowed) external onlyTimelock {
        hookAllowed[hook] = allowed;
        emit HookAllowed(hook, allowed);
    }

    function setCalendar(address token, uint256 openHours, Closure[] calldata list) external onlyTimelock {
        if (_status[token] == Status.NONE) revert UnknownToken(token);
        delete _closures[token];
        for (uint256 i; i < list.length; ++i) {
            if (list[i].end <= list[i].start) revert BadClosure();
            _closures[token].push(list[i]);
        }
        _config[token].openHours = openHours;
        emit CalendarSet(token, openHours, list.length);
    }

    function setGuardian(address account, bool allowed) external onlyTimelock {
        isGuardian[account] = allowed;
        emit GuardianSet(account, allowed);
    }

    function setSettings(
        address sequencerFeed_,
        uint256 liveBandBps_,
        uint256 heldBandBps_,
        address policySigner_,
        uint256 giftUsdgMin_,
        uint256 giftUsdgMax_,
        address guardSigner_
    ) external onlyTimelock {
        // well-formed values only: a band is a fraction of the price, and the gift range is a range
        if (liveBandBps_ >= 10_000 || heldBandBps_ >= 10_000 || giftUsdgMin_ > giftUsdgMax_) revert BadSettings();
        sequencerFeed = sequencerFeed_;
        liveBandBps = liveBandBps_;
        heldBandBps = heldBandBps_;
        policySigner = policySigner_;
        giftUsdgMin = giftUsdgMin_;
        giftUsdgMax = giftUsdgMax_;
        guardSigner = guardSigner_;
        emit SettingsChanged();
    }

    // ------------------------------------------------------------------ guardian: tighten only

    /// @notice A guardian moves an ACTIVE token to BUY_PAUSED at once. Only the timelock moves it back.
    function buyPause(address token) external {
        if (!isGuardian[msg.sender]) revert NotGuardian();
        if (_status[token] != Status.ACTIVE) revert BadStatusChange();
        _status[token] = Status.BUY_PAUSED;
        emit StatusChanged(token, Status.BUY_PAUSED);
    }

    // ------------------------------------------------------------------ internal

    // slither-disable-next-line unused-return
    function _probe(address token, TokenConfig calldata cfg) internal view {
        if (token.code.length == 0) revert ProbeFailed("no code");
        if (IERC8056(token).decimals() != 18) revert ProbeFailed("decimals");
        if (IERC8056(token).uiMultiplier() == 0) revert ProbeFailed("uiMultiplier");
        if (cfg.feed == address(0) || cfg.pauseFlagSource == address(0)) revert ProbeFailed("feed");
        if (IAggregatorV3(cfg.feed).decimals() != cfg.feedDecimals) revert ProbeFailed("feed decimals");
        (, int256 answer,,,) = IAggregatorV3(cfg.feed).latestRoundData();
        if (answer <= 0) revert ProbeFailed("feed price");
    }
}
