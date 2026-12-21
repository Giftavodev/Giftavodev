// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title DeploySettings
/// @notice Every delay is a deploy setting (SPEC_NOTES N-002): short seconds on test chains, the exact spec value on
///         mainnet 4663. Deploy scripts call `check` before broadcasting; on mainnet it refuses any value but the spec's
///         and refuses to run unless CONFIRM_MAINNET=4663. Mirrors packages/config/limits.ts (parity test in TS).
library DeploySettings {
    uint256 internal constant MAINNET = 4663;
    uint256 internal constant TESTNET = 46630;
    uint256 internal constant ANVIL = 31337;

    struct Delays {
        uint256 timelock;
        uint256 queuedConversion;
        uint256 orderRefundTimeout;
        uint256 noIssueWindow;
        uint256 sequencerGrace;
        uint256 multiplierWindow;
        uint256 maxHeldAge;
        uint256 executeBuyLimit;
        uint256 potVoid;
        uint256 giftExpiryMin;
        uint256 giftExpiryMax;
        uint256 extendLimit;
        uint256 planPeriodMin;
    }

    error WrongChain(uint256 chainId);
    error MainnetNotConfirmed();
    error MainnetDelayNotSpec(string name, uint256 given, uint256 spec);
    error MainnetCalendarNotSpec(string what);
    error TestCalendarNotAlwaysOpen();

    /// @notice The exchange calendar is a deploy setting too (SPEC_NOTES N-031). Mainnet: the exact spec calendar, the
    ///         launch feeds' session (Chainlink US_Equities_24/5 as UTC hours: Monday 00:00 to Friday 21:00 and Sunday
    ///         23:00, packages/config/calendar.ts) plus the NYSE holidays. Test chains: always open, every hour of the
    ///         week and no closures, so no testnet run waits for a session to open (owner rule N-009). The real
    ///         calendar stays covered by the clock-jump tests (Calendar.t.sol, the shared vectors) and by the
    ///         mainnet-fork rehearsal, which deploys with the mainnet script.
    uint256 internal constant SPEC_OPEN_HOURS = ((uint256(1) << 117) - 1) | (uint256(1) << 167);
    uint256 internal constant ALWAYS_OPEN = (uint256(1) << 168) - 1;

    /// @notice On mainnet refuses any calendar but the spec's: the session bitmap exactly, and the holiday closures
    ///         present and well formed. On test chains refuses anything but always open.
    function checkCalendar(uint256 chainId, uint256 openHours, uint256 closureCount) internal pure {
        if (chainId == MAINNET) {
            if (openHours != SPEC_OPEN_HOURS) revert MainnetCalendarNotSpec("session hours");
            if (closureCount == 0) revert MainnetCalendarNotSpec("holidays");
            return;
        }
        if (openHours != ALWAYS_OPEN || closureCount != 0) revert TestCalendarNotAlwaysOpen();
    }

    /// @notice The spec values (Backend 3.1 to 3.6, Overview 6.3).
    function mainnet() internal pure returns (Delays memory d) {
        d.timelock = 48 hours;
        d.queuedConversion = 24 hours;
        d.orderRefundTimeout = 2 hours;
        d.noIssueWindow = 30 minutes;
        d.sequencerGrace = 1 hours;
        d.multiplierWindow = 30 minutes;
        d.maxHeldAge = 100 hours;
        d.executeBuyLimit = 5 days;
        d.potVoid = 7 days;
        d.giftExpiryMin = 7 days;
        d.giftExpiryMax = 90 days;
        d.extendLimit = 180 days;
        d.planPeriodMin = 28 days;
    }

    /// @notice Test chains (46630, anvil), automated preset: seconds, for the scripted flow-check and tests only
    ///         (SPEC_NOTES N-009). Linked delays keep the mainnet proportions (line 1): no-issue window = refund
    ///         timeout / 4; executeBuy limit = expiry min x 5/7; expiry min : max : extend = 7 : 90 : 180; maxHeldAge =
    ///         mock feed heartbeat (3600 s) x 100/24, so the HELD window sits above the mock liveMaxAge (4500 s).
    ///         The timelock is 0 s so no run waits on a clock (owner rule, playbook 3.8).
    function testChain() internal pure returns (Delays memory d) {
        d.timelock = 0;
        d.queuedConversion = 60;
        d.orderRefundTimeout = 120;
        d.noIssueWindow = 30;
        d.sequencerGrace = 30;
        d.multiplierWindow = 30;
        d.maxHeldAge = 15_000;
        d.executeBuyLimit = 50;
        d.potVoid = 300;
        d.giftExpiryMin = 70;
        d.giftExpiryMax = 900;
        d.extendLimit = 1800;
        d.planPeriodMin = 120;
    }

    /// @notice Test chains, manual preset: a few minutes per delay, longer than a person or a service needs (line 2:
    ///         a claim on a phone, a card issued by the mock supplier, a keeper cycle), same proportions as above.
    function manualTest() internal pure returns (Delays memory d) {
        d.timelock = 0;
        d.queuedConversion = 5 minutes;
        d.orderRefundTimeout = 8 minutes;
        d.noIssueWindow = 2 minutes;
        d.sequencerGrace = 4 minutes;
        d.multiplierWindow = 2 minutes;
        d.maxHeldAge = 15_000;
        d.executeBuyLimit = 5 minutes;
        d.potVoid = 7 minutes;
        d.giftExpiryMin = 7 minutes;
        d.giftExpiryMax = 90 minutes;
        d.extendLimit = 180 minutes;
        d.planPeriodMin = 10 minutes;
    }

    /// @notice The test-chain preset by name: "auto" (default) or "manual".
    function testPreset(string memory name) internal pure returns (Delays memory) {
        bytes32 h = keccak256(bytes(name));
        if (h == keccak256("manual")) return manualTest();
        if (h == keccak256("auto") || bytes(name).length == 0) return testChain();
        revert("TESTNET_PRESET is auto or manual");
    }

    /// @notice Refuses an unknown chain; on mainnet refuses anything but the spec values and an unconfirmed run.
    /// @param confirm the value of CONFIRM_MAINNET read by the script (0 when unset)
    function check(uint256 chainId, Delays memory d, uint256 confirm) internal pure {
        if (chainId == MAINNET) {
            if (confirm != MAINNET) revert MainnetNotConfirmed();
            Delays memory s = mainnet();
            _eq("timelock", d.timelock, s.timelock);
            _eq("queuedConversion", d.queuedConversion, s.queuedConversion);
            _eq("orderRefundTimeout", d.orderRefundTimeout, s.orderRefundTimeout);
            _eq("noIssueWindow", d.noIssueWindow, s.noIssueWindow);
            _eq("sequencerGrace", d.sequencerGrace, s.sequencerGrace);
            _eq("multiplierWindow", d.multiplierWindow, s.multiplierWindow);
            _eq("maxHeldAge", d.maxHeldAge, s.maxHeldAge);
            _eq("executeBuyLimit", d.executeBuyLimit, s.executeBuyLimit);
            _eq("potVoid", d.potVoid, s.potVoid);
            _eq("giftExpiryMin", d.giftExpiryMin, s.giftExpiryMin);
            _eq("giftExpiryMax", d.giftExpiryMax, s.giftExpiryMax);
            _eq("extendLimit", d.extendLimit, s.extendLimit);
            _eq("planPeriodMin", d.planPeriodMin, s.planPeriodMin);
            return;
        }
        if (chainId != TESTNET && chainId != ANVIL) revert WrongChain(chainId);
    }

    /// @notice The delays a deploy on `chainId` must use.
    function forChain(uint256 chainId) internal pure returns (Delays memory) {
        if (chainId == MAINNET) return mainnet();
        if (chainId == TESTNET || chainId == ANVIL) return testChain();
        revert WrongChain(chainId);
    }

    function _eq(string memory name, uint256 given, uint256 spec) private pure {
        if (given != spec) revert MainnetDelayNotSpec(name, given, spec);
    }
}
