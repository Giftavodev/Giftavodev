// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISignatureTransfer as IST} from "permit2/src/interfaces/ISignatureTransfer.sol";
import {GiftEscrow} from "../src/GiftEscrow.sol";
import {CanonicalStockRegistry} from "../src/CanonicalStockRegistry.sol";
import {ICanonicalStockRegistry as R} from "../src/interfaces/ICanonicalStockRegistry.sol";
import {IGiftEscrow} from "../src/interfaces/IGiftEscrow.sol";
import {ICardRedeemer} from "../src/interfaces/ICardRedeemer.sol";
import {FeeSchedule} from "../src/FeeSchedule.sol";
import {EntryPermits} from "../src/libraries/EntryPermits.sol";
import {DeploySettings} from "./DeploySettings.sol";
import {MockStockToken} from "../test/mocks/MockStockToken.sol";
import {MockUSDG} from "../test/mocks/MockUSDG.sol";
import {MockFeed} from "../test/mocks/MockFeed.sol";

interface IPermit2Domain {
    function DOMAIN_SEPARATOR() external view returns (bytes32);
}

/// @notice On-chain flow check on testnet 46630 for the flows that need no services (Backend 8): F1 send with USDG,
///         F2 send stock already held, F3 claim Keep, F6 expiry refund, F7 cancel (and "already claimed").
///         Separate runs, so the run never waits on a clock:
///         Expiries come from the deployed escrow, so it works with either test preset (auto: seconds; manual: minutes).
///         PHASE=1 (deployer, tester): fresh mock feed rounds, test money, approvals. It can be run again.
///         PHASE=6 (tester, policy signer): the F6 gift alone, one transaction, with an expiry of the escrow's minimum plus
///           F6_MARGIN seconds (default: half of expiryMax - expiryMin). Its own run: when it shared a run with phase 1's
///           eleven transactions, they took longer than the margin and the escrow refused the gift with BadExpiry
///           (testnet run of 2026-12-16); the password prompts alone took longer than a 120 s margin (2026-12-18).
///         PHASE=2: F1, F3, F2, F7, after check-deploy and Sourcify. With FLOW=F1, F3, F2 or F7 one flow per run, as
///           testnet.sh runs them (F1 and F2: tester and policy signer; F3 and F7: tester), so a dropped read of the public
///           RPC repeats only that flow (testnet run of 2026-12-16: one dropped read failed F2 after F1 and F3 passed).
///         PHASE=3 (tester): F6 refund; by then the gift has expired.
///         The deployer owns the mocks; the tester sends and submits as the relayer would; the policy signer signs
///         EntryPermits. Link keys are throwaway keys made per run. Run through scripts/deploy/testnet.sh.
contract FlowCheck is Script {
    using stdJson for string;

    bytes32 internal constant TP_TYPEHASH = keccak256("TokenPermissions(address token,uint256 amount)");

    string internal j;
    GiftEscrow internal escrow;
    address internal permit2;
    MockUSDG internal usdg;
    MockStockToken internal nvda;
    bytes32 internal nvdaPoolId;
    address internal deployer;
    address internal tester;
    address internal policySigner;
    uint256 internal nonceSeed;

    function run() external {
        require(block.chainid == DeploySettings.TESTNET || block.chainid == DeploySettings.ANVIL, "testnet only");
        j = vm.readFile(_path(""));
        escrow = GiftEscrow(j.readAddress(".escrow"));
        permit2 = j.readAddress(".permit2");
        usdg = MockUSDG(j.readAddress(".usdg"));
        nvda = MockStockToken(j.readAddressArray(".tokens")[1]);
        deployer = vm.envAddress("DEPLOYER");
        tester = vm.envAddress("TESTER");
        policySigner = j.readAddress(".policySigner");
        nonceSeed = uint256(keccak256(abi.encode("giftavo flow-check", block.timestamp)));

        uint256 phase = vm.envUint("PHASE");
        if (phase == 1) _phase1();
        else if (phase == 6) _phaseF6();
        else if (phase == 2) _phase2();
        else if (phase == 3) _phase3();
        else if (phase == 8) _phasePendingBuy();
        else revert("PHASE is 1, 6, 2, 3 or 8");
    }

    // ================================================================= phase 1: feeds, test money, approvals

    function _phase1() internal {
        address[] memory feeds = j.readAddressArray(".feeds");

        // the deployer owns the mocks: fresh rounds at the current pool price, test money for the tester
        vm.startBroadcast(deployer);
        // a mock sequencer feed only on deployments that set one (deployment 3 and mainnet set none, N-018)
        address seq = j.readAddress(".sequencerFeed");
        if (seq != address(0)) MockFeed(seq).set(0, block.timestamp - 1 hours, block.timestamp);
        for (uint256 i; i < feeds.length; ++i) {
            (, int256 answer,,,) = MockFeed(feeds[i]).latestRoundData();
            MockFeed(feeds[i]).set(answer, block.timestamp, block.timestamp);
        }
        if (usdg.balanceOf(tester) < 200e6) usdg.mint(tester, 500e6);
        if (nvda.balanceOf(tester) < 1e18) nvda.mint(tester, 2e18);
        vm.stopBroadcast();

        vm.startBroadcast(tester);
        if (usdg.allowance(tester, permit2) < 1e12) usdg.approve(permit2, type(uint256).max);
        if (nvda.allowance(tester, permit2) < 1e24) nvda.approve(permit2, type(uint256).max);
        vm.stopBroadcast();
        console2.log("phase 1: feeds fresh, test money and approvals in place");
    }

    // ================================================================= phase 6: the F6 gift alone

    function _phaseF6() internal {
        // forge reads block.timestamp before it asks for the keystore passwords, so the time at the prompts and the
        // slow reads that follow all pass before the gift lands (testnet run of 2026-12-18: 576 s, BadExpiry with a
        // 120 s margin). The margin is half the room between the escrow's minimum and maximum expiry (auto 415 s,
        // manual 2490 s); the maximum can never be passed, as the gift always lands after this block.
        uint256 lo = escrow.expiryMin();
        uint256 margin = vm.envOr("F6_MARGIN", (escrow.expiryMax() - lo) / 2);
        vm.startBroadcast(tester);
        (address link3,) = makeAddrAndKey(string.concat("flow link F6 ", vm.toString(nonceSeed)));
        uint256 f6 = _stockGift(link3, uint64(block.timestamp + lo + margin), 0.1e18);
        vm.stopBroadcast();

        string memory o = "f6";
        vm.serializeAddress(o, "f6Link", link3);
        vm.serializeUint(o, "f6Expiry", escrow.gift(f6).expiry);
        vm.writeJson(vm.serializeUint(o, "f6", f6), _path("-f6"));
        console2.log("F6 gift", f6, "expires at", escrow.gift(f6).expiry);
    }

    // ================================================================= phase 8: a "buy at the open" gift, live

    /// @notice PHASE=8 (tester, policy signer): a 15 USDG NVDA gift with buyAtOpen. Made while the market is closed it
    ///         waits as PENDING_BUY; once the market opens the regime is LIVE (PHASE=1 posts fresh mock rounds first: the
    ///         mocks stand in for Chainlink, and nothing else posts them on testnet) and a keeper runs executeBuy, within
    ///         the escrow's executeBuyLimit of the gift's creation. No setting is changed.
    function _phasePendingBuy() internal {
        nvdaPoolId = bytes32(uint256(uint160(_firstPool()))); // the pool executeBuy will use (allowlisted)
        vm.startBroadcast(tester);
        (address link,) = makeAddrAndKey(string.concat("flow link pending buy ", vm.toString(nonceSeed)));
        uint256 g = _usdgGift(link, uint64(block.timestamp + escrow.expiryMax() / 2), 15e6, true);
        vm.stopBroadcast();

        string memory o = "pb";
        vm.serializeAddress(o, "pbLink", link);
        vm.writeJson(vm.serializeUint(o, "pb", g), _path("-pb"));
        bool open = CanonicalStockRegistry(j.readAddress(".registry")).isOpen(address(nvda), block.timestamp);
        console2.log("pending buy: gift", g, "made as PENDING_BUY");
        console2.log("market open when forge read the clock:", open);
    }

    // ================================================================= phase 2: F1, F3, F2, F7

    // FLOW=F1, F3, F2 or F7 runs one flow (testnet.sh: each its own run, so a public RPC error repeats only that one);
    // no FLOW runs all four in order. Each flow saves what the next needs in deployments/<chain>-flows.json.
    uint256 internal f1;
    uint256 internal f1Seed;
    address internal f1Link;
    address internal f3Account;
    uint256 internal f2;
    address internal f2Link;

    function _phase2() internal {
        string memory flow = vm.envOr("FLOW", string(""));
        bool all = bytes(flow).length == 0;
        if (!all && !_is(flow, "F1") && !_is(flow, "F3") && !_is(flow, "F2") && !_is(flow, "F7")) {
            revert("FLOW is F1, F3, F2 or F7");
        }
        _loadFlows();
        if (all || _is(flow, "F1")) _f1();
        if (all || _is(flow, "F3")) _f3();
        if (all || _is(flow, "F2")) _f2();
        if (all || _is(flow, "F7")) _f7();
    }

    function _expiry() internal view returns (uint64) {
        return uint64(block.timestamp + escrow.expiryMax() / 2);
    }

    // F1: send a gift with USDG ($20 of NVDA, Permit2 witness, guarded buy)
    function _f1() internal {
        nvdaPoolId = bytes32(uint256(uint160(_firstPool())));
        f1Seed = nonceSeed;
        (address link1,) = makeAddrAndKey(string.concat("flow link F1 ", vm.toString(f1Seed)));
        uint256 u0 = usdg.balanceOf(tester);
        vm.startBroadcast(tester);
        f1 = _usdgGift(link1, _expiry(), 20e6);
        vm.stopBroadcast();
        IGiftEscrow.Leg[] memory l1 = escrow.giftLegs(f1);
        require(escrow.giftState(f1) == IGiftEscrow.State.OPEN && l1[0].raw > 0, "F1: gift not OPEN");
        f1Link = link1;
        _saveFlows();
        console2.log("F1 gift", f1, "raw", l1[0].raw);
        console2.log("F1 USDG paid (incl. fees)", u0 - usdg.balanceOf(tester));
    }

    // F3: claim, Keep, to a fresh account address; the tester submits as the relayer would
    function _f3() internal {
        require(f1 != 0, "F3: no F1 gift in the record; run F1 first");
        (address link1, uint256 link1Pk) = makeAddrAndKey(string.concat("flow link F1 ", vm.toString(f1Seed)));
        require(link1 == f1Link, "F3: the record's F1 link does not match");
        uint256 raw = escrow.giftLegs(f1)[0].raw;
        address account = makeAddr(string.concat("flow account ", vm.toString(f1Seed)));
        GiftEscrow.ClaimArgs memory a;
        a.giftId = f1;
        a.recipient = account;
        a.deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(link1Pk, escrow.claimDigest(a));
        uint256 b0 = nvda.balanceOf(account);
        vm.startBroadcast(tester);
        escrow.claim(a, sig, "", _noOrder());
        vm.stopBroadcast();
        require(nvda.balanceOf(account) == b0 + raw, "F3: raw did not arrive");
        f3Account = account;
        _saveFlows();
        console2.log("F3 claimed to", account);
    }

    // F2: send stock already held (0.2 NVDA)
    function _f2() internal {
        (address link2,) = makeAddrAndKey(string.concat("flow link F2 ", vm.toString(nonceSeed)));
        uint256 n0 = nvda.balanceOf(tester);
        vm.startBroadcast(tester);
        f2 = _stockGift(link2, _expiry(), 0.2e18);
        vm.stopBroadcast();
        require(nvda.balanceOf(tester) == n0 - 0.2e18, "F2: stock not pulled");
        f2Link = link2;
        _saveFlows();
        console2.log("F2 gift", f2);
    }

    // F7: the sender cancels the F2 gift and gets it back; then a cancel after a claim (F1) reverts
    function _f7() internal {
        require(f2 != 0, "F7: no F2 gift in the record; run F2 first");
        uint256 raw = escrow.giftLegs(f2)[0].raw;
        uint256 n0 = nvda.balanceOf(tester);
        vm.startBroadcast(tester);
        escrow.cancel(f2);
        vm.stopBroadcast();
        require(escrow.giftState(f2) == IGiftEscrow.State.CANCELLED && nvda.balanceOf(tester) == n0 + raw, "F7: not returned");
        console2.log("F7 cancelled", f2);

        // simulated against the live state (nothing sent): a cancel after a claim reverts
        require(f1 != 0 && escrow.giftState(f1) == IGiftEscrow.State.CLAIMED, "F7: the F1 gift is not claimed; run F3 first");
        vm.prank(tester);
        (bool ok,) = address(escrow).call(abi.encodeCall(GiftEscrow.cancel, (f1)));
        require(!ok, "F7: cancel after a claim must revert");
        console2.log("F7 cancel of a claimed gift reverts (simulated)");
    }

    function _is(string memory a, string memory b) internal pure returns (bool) {
        return keccak256(bytes(a)) == keccak256(bytes(b));
    }

    function _loadFlows() internal {
        string memory p = _path("-flows");
        if (!vm.exists(p)) return;
        string memory f = vm.readFile(p);
        if (vm.keyExistsJson(f, ".f1")) f1 = f.readUint(".f1");
        if (vm.keyExistsJson(f, ".f1Seed")) f1Seed = f.readUint(".f1Seed");
        if (vm.keyExistsJson(f, ".f1Link")) f1Link = f.readAddress(".f1Link");
        if (vm.keyExistsJson(f, ".f3Account")) f3Account = f.readAddress(".f3Account");
        if (vm.keyExistsJson(f, ".f2f7")) f2 = f.readUint(".f2f7");
        if (vm.keyExistsJson(f, ".f2Link")) f2Link = f.readAddress(".f2Link");
    }

    function _saveFlows() internal {
        string memory o = "flows";
        vm.serializeUint(o, "f1", f1);
        vm.serializeUint(o, "f1Seed", f1Seed);
        vm.serializeAddress(o, "f1Link", f1Link);
        vm.serializeAddress(o, "f3Account", f3Account);
        vm.serializeAddress(o, "f2Link", f2Link);
        vm.writeJson(vm.serializeUint(o, "f2f7", f2), _path("-flows"));
    }

    // ================================================================= phase 3: F6 refund

    function _phase3() internal {
        string memory f = vm.readFile(_path("-f6"));
        uint256 f6 = f.readUint(".f6");
        GiftEscrow.Gift memory g = escrow.gift(f6);
        require(block.timestamp >= g.expiry, "F6: not expired yet; run phase 3 again");
        uint256 n0 = nvda.balanceOf(g.sender);
        uint256 raw = escrow.giftLegs(f6)[0].raw;
        vm.startBroadcast(tester); // anyone may call it; a keeper normally does
        escrow.refundExpired(f6);
        vm.stopBroadcast();
        require(escrow.giftState(f6) == IGiftEscrow.State.REFUNDED, "F6: not refunded");
        require(nvda.balanceOf(g.sender) == n0 + raw, "F6: stock not back with the sender");
        console2.log("F6 refunded", f6);
    }

    // ================================================================= helpers

    function _path(string memory suffix) internal view returns (string memory) {
        return string.concat(vm.projectRoot(), "/deployments/", vm.toString(block.chainid), suffix, ".json");
    }

    function _firstPool() internal view returns (address) {
        // the batch's addPool for NVDA (the second token) with a v3 venue
        bytes[] memory payloads = j.readBytesArray(".batchPayloads");
        bytes4 sel = CanonicalStockRegistry.addPool.selector;
        for (uint256 i; i < payloads.length; ++i) {
            if (bytes4(payloads[i]) != sel) continue;
            bytes memory args = new bytes(payloads[i].length - 4);
            for (uint256 k; k < args.length; ++k) {
                args[k] = payloads[i][k + 4];
            }
            (address token, uint8 venue, address v3) = abi.decode(args, (address, uint8, address));
            if (token == address(nvda) && venue == uint8(R.Venue.V3)) return v3;
        }
        revert("no NVDA v3 pool in the record");
    }

    function _sign(uint256 pk, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _signAs(address who, bytes32 digest) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(who, digest);
        return abi.encodePacked(r, s, v);
    }

    function _noOrder() internal pure returns (ICardRedeemer.OrderPermit memory p) {}

    function _entryPermit(bytes32 legsHash, uint256 usdCap) internal returns (EntryPermits.EntryPermit memory ep) {
        ep = EntryPermits.EntryPermit({
            sender: tester,
            legsHash: legsHash,
            usdCap: usdCap,
            guardRequired: false,
            validUntil: block.timestamp + 1 hours,
            nonce: nonceSeed++,
            signature: ""
        });
        ep.signature = _signAs(policySigner, escrow.entryPermitDigest(ep));
    }

    function _p2(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", IPermit2Domain(permit2).DOMAIN_SEPARATOR(), structHash));
    }

    function _usdgGift(address claimKey, uint64 expiry, uint256 amount) internal returns (uint256) {
        return _usdgGift(claimKey, expiry, amount, false);
    }

    function _usdgGift(address claimKey, uint64 expiry, uint256 amount, bool buyAtOpen) internal returns (uint256) {
        GiftEscrow.CreateParams memory p =
            GiftEscrow.CreateParams({claimKey: claimKey, notBefore: uint64(block.timestamp), expiry: expiry, guard: address(0)});
        GiftEscrow.BuyLeg[] memory legs = new GiftEscrow.BuyLeg[](1);
        legs[0] = GiftEscrow.BuyLeg({token: address(nvda), usdg: amount, minRawOut: 0, poolId: nvdaPoolId});
        address[] memory ts = new address[](1);
        uint256[] memory am = new uint256[](1);
        ts[0] = address(nvda);
        am[0] = amount;
        bytes32 legsHash = EntryPermits.legsHash(ts, am);
        EntryPermits.EntryPermit memory ep = _entryPermit(legsHash, amount);
        FeeSchedule fees = FeeSchedule(address(escrow.fees()));
        uint256 total = amount + fees.flatFee(tester, amount) + fees.spreadFee(tester, amount);
        IST.PermitTransferFrom memory permit = IST.PermitTransferFrom({
            permitted: IST.TokenPermissions({token: address(usdg), amount: total}),
            nonce: nonceSeed++,
            deadline: block.timestamp + 1 hours
        });
        bytes32 witness = keccak256(
            abi.encode(
                escrow.USDG_GIFT_TYPEHASH(), p.claimKey, legsHash, keccak256(abi.encode(legs)), p.notBefore, p.expiry, p.guard, buyAtOpen
            )
        );
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitWitnessTransferFrom(TokenPermissions permitted,address spender,uint256 nonce,uint256 deadline,",
                escrow.USDG_GIFT_WITNESS()
            )
        );
        bytes32 tp = keccak256(abi.encode(TP_TYPEHASH, address(usdg), total));
        bytes memory sig =
            _signAs(tester, _p2(keccak256(abi.encode(typeHash, tp, address(escrow), permit.nonce, permit.deadline, witness))));
        return escrow.createGiftWithUsdg(p, legs, buyAtOpen, ep, permit, sig);
    }

    function _stockGift(address claimKey, uint64 expiry, uint256 raw) internal returns (uint256) {
        GiftEscrow.CreateParams memory p =
            GiftEscrow.CreateParams({claimKey: claimKey, notBefore: uint64(block.timestamp), expiry: expiry, guard: address(0)});
        IGiftEscrow.Leg[] memory legs = new IGiftEscrow.Leg[](1);
        legs[0] = IGiftEscrow.Leg({token: address(nvda), raw: raw});
        address[] memory ts = new address[](1);
        uint256[] memory am = new uint256[](1);
        ts[0] = address(nvda);
        am[0] = raw;
        bytes32 legsHash = EntryPermits.legsHash(ts, am);
        EntryPermits.EntryPermit memory ep = _entryPermit(legsHash, 1000e6);
        IST.TokenPermissions[] memory perms = new IST.TokenPermissions[](2);
        perms[0] = IST.TokenPermissions({token: address(nvda), amount: raw});
        perms[1] = IST.TokenPermissions({token: address(usdg), amount: 2e6});
        IST.PermitBatchTransferFrom memory permit =
            IST.PermitBatchTransferFrom({permitted: perms, nonce: nonceSeed++, deadline: block.timestamp + 1 hours});
        bytes32 witness =
            keccak256(abi.encode(escrow.CREATE_GIFT_TYPEHASH(), p.claimKey, legsHash, p.notBefore, p.expiry, p.guard));
        bytes32[] memory hashes = new bytes32[](2);
        hashes[0] = keccak256(abi.encode(TP_TYPEHASH, perms[0].token, perms[0].amount));
        hashes[1] = keccak256(abi.encode(TP_TYPEHASH, perms[1].token, perms[1].amount));
        bytes32 typeHash = keccak256(
            abi.encodePacked(
                "PermitBatchWitnessTransferFrom(TokenPermissions[] permitted,address spender,uint256 nonce,uint256 deadline,",
                escrow.CREATE_GIFT_WITNESS()
            )
        );
        bytes memory sig = _signAs(
            tester,
            _p2(
                keccak256(
                    abi.encode(typeHash, keccak256(abi.encodePacked(hashes)), address(escrow), permit.nonce, permit.deadline, witness)
                )
            )
        );
        return escrow.createGift(p, legs, ep, permit, sig);
    }
}
