// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

interface ISafeProxyFactory {
    function createProxyWithNonce(address singleton, bytes memory initializer, uint256 saltNonce) external returns (address);
    function proxyCreationCode() external pure returns (bytes memory);
}

interface ISafe {
    function setup(
        address[] calldata owners,
        uint256 threshold,
        address to,
        bytes calldata data,
        address fallbackHandler,
        address paymentToken,
        uint256 payment,
        address payable paymentReceiver
    ) external;
    function getOwners() external view returns (address[] memory);
    function getThreshold() external view returns (uint256);
    function isOwner(address owner) external view returns (bool);
}

/// @notice Multisigs from Safe's canonical 1.4.1 contracts (the same code on 46630 and 4663, checked 2026-12-20):
///         each 2 of 3 of the given owners (owner decision N-024), no module, no guard. Whoever sends the creation
///         pays its gas and gets no power over the Safe. Deterministic per chain and name; one path for the script
///         and the mainnet-fork rehearsal.
abstract contract SafeCore {
    ISafeProxyFactory internal constant SAFE_FACTORY = ISafeProxyFactory(0x4e1DCf7AD4e460CfD30791CCC4F9c8a4f820ec67);
    address internal constant SAFE_L2 = 0x29fcB43b46531BcA003ddC8FCB67FFE91900C762;
    address internal constant SAFE_FALLBACK = 0xfd0732Dc9E303f09fCEf3a7388Ad10A83459Ec99;
    uint256 internal constant SAFE_THRESHOLD = 2;

    error CanonicalSafeMissing();
    error OwnersNotThreeDistinct();

    function _requireSafeContracts() internal view {
        if (SAFE_L2.code.length == 0 || address(SAFE_FACTORY).code.length == 0 || SAFE_FALLBACK.code.length == 0) {
            revert CanonicalSafeMissing();
        }
    }

    /// @notice Three owners, none zero, all different.
    function _requireThreeOwners(address[] memory owners) internal pure {
        if (owners.length != 3) revert OwnersNotThreeDistinct();
        for (uint256 i; i < 3; ++i) {
            if (owners[i] == address(0)) revert OwnersNotThreeDistinct();
            for (uint256 j; j < i; ++j) if (owners[i] == owners[j]) revert OwnersNotThreeDistinct();
        }
    }

    function _safeInit(address[] memory owners) internal pure returns (bytes memory) {
        return abi.encodeCall(ISafe.setup, (owners, SAFE_THRESHOLD, address(0), "", SAFE_FALLBACK, address(0), 0, payable(address(0))));
    }

    /// @notice "giftavo-<chain id>-<name>" (on 46630 the same salts as before).
    function _safeSalt(uint256 chainId, string memory name) internal pure returns (uint256) {
        return uint256(keccak256(abi.encodePacked("giftavo-", Strings.toString(chainId), "-", name)));
    }

    /// @notice The address the factory gives a Safe for this initializer and salt.
    function _predictSafe(bytes memory init, uint256 saltNonce) internal view returns (address) {
        bytes32 s = keccak256(abi.encodePacked(keccak256(init), saltNonce));
        bytes memory code = abi.encodePacked(SAFE_FACTORY.proxyCreationCode(), uint256(uint160(SAFE_L2)));
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(SAFE_FACTORY), s, keccak256(code))))));
    }

    /// @notice Creates the Safe unless it already exists at its address (a second run creates nothing).
    function _makeSafe(bytes memory init, uint256 saltNonce) internal returns (address a) {
        a = _predictSafe(init, saltNonce);
        if (a.code.length == 0) {
            address made = SAFE_FACTORY.createProxyWithNonce(SAFE_L2, init, saltNonce);
            require(made == a, "address differs from prediction");
        }
    }
}
