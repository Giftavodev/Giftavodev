// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {DeploySettings} from "./DeploySettings.sol";
import {DeployCore} from "./DeployCore.sol";
import {MockUSDG} from "../test/mocks/MockUSDG.sol";
import {MockStockToken} from "../test/mocks/MockStockToken.sol";
import {MockFeed} from "../test/mocks/MockFeed.sol";
import {V3LiquidityHelper, V4LiquidityHelper, IV3Factory, PriceMath} from "../test/utils/PoolHelpers.sol";

/// @notice Testnet 46630 (or a local rehearsal chain) only. Deploys the stand-ins 46630 lacks (N-001): mock USDG, six
///         mock ERC-8056 Stock Tokens, mock feeds of both kinds (no sequencer uptime feed, as on mainnet, N-018), the canonical Uniswap v3
///         factory with one pool per ticker, and one v4 pool on the canonical PoolManager. Then the Lane A contracts, and
///         schedules their first configuration on the timelock. Run through scripts/deploy/testnet.sh.
contract DeployTestnet is DeployCore {
    address internal constant PERMIT2 = 0x000000000022D473030F116dDEE9F6B43aC78BA3;
    address internal constant POOL_MANAGER = 0x8366a39CC670B4001A1121B8F6A443A643e40951;

    struct Mock {
        string ticker;
        uint256 usdPerToken; // USDG units (6 decimals) per whole token, near the 12 Dec 2026 mainnet pool prices
        bool embedded;
    }

    function run() external {
        require(block.chainid == DeploySettings.TESTNET || block.chainid == DeploySettings.ANVIL, "testnet only");
        DeploySettings.Delays memory d = DeploySettings.testPreset(vm.envOr("TESTNET_PRESET", string("auto")));
        DeploySettings.check(block.chainid, d, 0);

        Roles memory roles = Roles({
            adminSafe: vm.envAddress("ADMIN_SAFE"),
            treasury: vm.envAddress("TREASURY_SAFE"),
            operations: vm.envAddress("ADMIN_SAFE"), // testnet placeholder; mainnet TO CONFIRM
            perksPool: vm.envAddress("GFTV_SAFE"), // testnet placeholder; mainnet TO CONFIRM (S-007)
            settlement: vm.envAddress("TREASURY_SAFE"), // testnet placeholder: mock supplier (N-003)
            guardian1: vm.envAddress("GUARDIAN_1"),
            guardian2: vm.envAddress("GUARDIAN_2"),
            policySigner: vm.envAddress("POLICY_SIGNER"),
            guardSigner: vm.envAddress("GUARD_SIGNER"),
            orderSigner: vm.envAddress("ORDER_SIGNER"),
            fulfilmentOperator: vm.envAddress("FULFILMENT_OPERATOR"),
            perksLock: vm.envOr("PERKS_LOCK", address(0))
        });

        Mock[6] memory m = [
            Mock("SPY", 710e6, true),
            Mock("NVDA", 128e6, true),
            Mock("QQQ", 644e6, true),
            Mock("GOOGL", 272e6, true),
            Mock("META", 690e6, true),
            Mock("TSLA", 351e6, false) // one feed of the other kind (A1: mock feeds of both kinds)
        ];

        vm.startBroadcast();
        address deployer = msg.sender;
        MockUSDG usdg = new MockUSDG();
        IV3Factory v3 = IV3Factory(vm.deployCode("out-v3/UniswapV3Factory.sol/UniswapV3Factory.json"));

        // test chains: always open, no closures (N-031); the spec calendar is the mainnet script's
        uint256 sessionHours = DeploySettings.ALWAYS_OPEN;
        Listing[] memory l = new Listing[](6);
        for (uint256 i; i < 6; ++i) {
            MockStockToken t = new MockStockToken(string.concat("Mock ", m[i].ticker), m[i].ticker);
            MockFeed f = new MockFeed(8, string.concat(m[i].ticker, " / USD (mock)"));
            f.set(int256(m[i].usdPerToken * 100), block.timestamp, block.timestamp);
            V3LiquidityHelper h = new V3LiquidityHelper();
            t.mint(address(h), 100_000e18);
            usdg.mint(address(h), 100_000_000e6);
            address pool = h.createAndSeed(v3, address(t), address(usdg), m[i].usdPerToken, 1e17);
            l[i].ticker = m[i].ticker;
            l[i].token = address(t);
            l[i].cfg = R.TokenConfig({
                feed: address(f),
                feedDecimals: 8,
                multiplierEmbedded: m[i].embedded,
                heartbeat: 3600,
                liveMaxAge: 4500, // the spec's worked example: 1 h heartbeat + 15 min slack
                pauseFlagSource: address(t),
                maxRawPerGift: 1000e18,
                maxRawOpenTotal: 100_000e18,
                maxUsdgPerSwap: 2000e6,
                evidenceHash: keccak256(abi.encode("testnet mock", m[i].ticker, address(t), address(f))),
                openHours: sessionHours // always open on test chains (N-031); mainnet keeps the launch feeds' calendar
            });
            bool v4 = i == 1; // NVDA also gets a v4 pool
            l[i].pools = new R.Pool[](v4 ? 2 : 1);
            l[i].pools[0].venue = R.Venue.V3;
            l[i].pools[0].v3Pool = pool;
            if (v4) l[i].pools[1] = _seedV4(t, usdg, m[i].usdPerToken);
        }

        External memory ext = External({
            usdg: address(usdg),
            permit2: PERMIT2,
            v3Factory: address(v3),
            poolManager: POOL_MANAGER,
            sequencerFeed: address(0) // no sequencer uptime feed, as on mainnet (N-018): guard 2 is skipped
        });
        Numbers memory n = _numbers();
        Core memory c = _deployCore(deployer, d, roles, ext, n);
        R.Closure[] memory holidays = new R.Closure[](0);
        DeploySettings.checkCalendar(block.chainid, sessionHours, holidays.length);
        Batch memory b = _configBatch(c, roles, ext, n, l, holidays);
        _schedule(c, b, d.timelock);
        vm.stopBroadcast();

        _writeRecord(c, roles, ext, l, b);
    }

    function _numbers() internal pure returns (Numbers memory n) {
        n.liveBandBps = 100; // working numbers (Backend 3.3 guard 7)
        n.heldBandBps = 300;
        n.giftUsdgMin = 10e6; // Overview 6.1
        n.giftUsdgMax = 1000e6; // working per-link ceiling
        n.instantCapUsdg = 250e6; // Backend 3.4 working number
        n.fulfilCap24h = 10_000e6; // testnet value; mainnet TO CONFIRM
        n.minContribution = 5e6; // $5 (limits.ts GROUP_GIFT)
        n.spreadBps = 50; // Overview 8
        n.flat = new FeeSchedule.FlatTier[](2);
        n.flat[0] = FeeSchedule.FlatTier({belowUsdg: 25e6, feeUsdg: 0.5e6});
        n.flat[1] = FeeSchedule.FlatTier({belowUsdg: type(uint256).max, feeUsdg: 1e6});
        n.card = new FeeSchedule.CardTier[](1);
        n.card[0] = FeeSchedule.CardTier({upToUsdg: type(uint256).max, bps: 500}); // the spec's example tier (S-001)
    }

    function _seedV4(MockStockToken t, MockUSDG usdg, uint256 price) internal returns (R.Pool memory p) {
        V4LiquidityHelper h = new V4LiquidityHelper(IPoolManager(POOL_MANAGER));
        t.mint(address(h), 100_000e18);
        usdg.mint(address(h), 100_000_000e6);
        (address c0, address c1) = address(t) < address(usdg) ? (address(t), address(usdg)) : (address(usdg), address(t));
        PoolKey memory key = PoolKey({
            currency0: Currency.wrap(c0),
            currency1: Currency.wrap(c1),
            fee: 3000,
            tickSpacing: 60,
            hooks: IHooks(address(0))
        });
        h.createAndSeed(key, PriceMath.sqrtPriceX96(address(t), address(usdg), price), 1e17);
        p.venue = R.Venue.V4;
        p.v4Key = R.V4Key({currency0: c0, currency1: c1, fee: 3000, tickSpacing: 60, hooks: address(0)});
    }
}
