// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {DeploySettings} from "./DeploySettings.sol";

interface IVerifyingPaymasterV06 {
    function deposit() external payable;
    function getDeposit() external view returns (uint256);
    function verifyingSigner() external view returns (address);
    function owner() external view returns (address);
    function transferOwnership(address newOwner) external;
}

/// @notice Backend 4: the verifying paymaster that sponsors user operations signed by sponsor-svc. The open-source
///         eth-infinitism v0.6.0 VerifyingPaymaster (built by `FOUNDRY_PROFILE=aa06 forge build`), for the canonical
///         EntryPoint v0.6 that the passkey account factory on 46630 and 4663 uses (chain-facts T8). Giftavo writes no
///         paymaster code. One path for the deploy script and the mainnet-fork rehearsal.
abstract contract PaymasterCore {
    address internal constant ENTRY_POINT_V06 = 0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789;
    address internal constant CSW_FACTORY_V1_1 = 0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842;

    error PaymasterDepositNotGiven();
    error PaymasterOwnerNotAMultisig();

    /// @notice The same guard as the core deploy: mainnet only with CONFIRM_MAINNET=4663; there the deposit is an
    ///         amount the owner gives (PAYMASTER_DEPOSIT, the preflight's figure), never a default, and the paymaster
    ///         goes to the admin multisig (ADMIN_SAFE, a contract), so the deployer owns nothing afterwards. Test chains
    ///         as before (a new owner there is optional).
    function _checkPaymaster(uint256 chainId, uint256 confirm, uint256 deposit, address newOwner) internal view {
        if (chainId == DeploySettings.MAINNET) {
            if (confirm != DeploySettings.MAINNET) revert DeploySettings.MainnetNotConfirmed();
            if (deposit == 0) revert PaymasterDepositNotGiven();
            if (newOwner == address(0) || newOwner.code.length == 0) revert PaymasterOwnerNotAMultisig();
            return;
        }
        if (chainId != DeploySettings.TESTNET && chainId != DeploySettings.ANVIL) revert DeploySettings.WrongChain(chainId);
    }

    /// @notice Deploys the paymaster for `signer`, makes its EntryPoint deposit, then hands ownership to `newOwner`
    ///         (zero: the caller stays owner, test chains only). Refills stay open to anyone (`deposit()` is public);
    ///         withdrawing the deposit and staking need the owner.
    function _deployPaymaster(bytes memory creation, address signer, uint256 deposit, address newOwner) internal returns (address pm) {
        require(ENTRY_POINT_V06.code.length > 0 && CSW_FACTORY_V1_1.code.length > 0, "EntryPoint v0.6 or factory missing");
        bytes memory code = abi.encodePacked(creation, abi.encode(ENTRY_POINT_V06, signer));
        assembly {
            pm := create(0, add(code, 0x20), mload(code))
        }
        require(pm != address(0), "paymaster deploy failed");
        IVerifyingPaymasterV06(pm).deposit{value: deposit}();
        require(IVerifyingPaymasterV06(pm).verifyingSigner() == signer, "signer");
        if (newOwner != address(0)) {
            IVerifyingPaymasterV06(pm).transferOwnership(newOwner);
            require(IVerifyingPaymasterV06(pm).owner() == newOwner, "owner");
        }
    }
}
