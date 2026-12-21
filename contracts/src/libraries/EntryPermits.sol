// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Backend 3.2. The EntryPermit: an EIP-712 signature from the policy signer over (sender, legs hash, USD cap,
///         guard-required flag, valid-until, nonce). It carries the off-chain geofence, screening and velocity decision
///         on-chain and gates entries only. Each contract hashes it under its own domain (chain id and address).
library EntryPermits {
    struct EntryPermit {
        address sender;
        bytes32 legsHash;
        uint256 usdCap;
        bool guardRequired;
        uint256 validUntil;
        uint256 nonce;
        bytes signature;
    }

    bytes32 internal constant TYPEHASH = keccak256(
        "EntryPermit(address sender,bytes32 legsHash,uint256 usdCap,bool guardRequired,uint256 validUntil,uint256 nonce)"
    );

    function structHash(EntryPermit calldata p) internal pure returns (bytes32) {
        return keccak256(abi.encode(TYPEHASH, p.sender, p.legsHash, p.usdCap, p.guardRequired, p.validUntil, p.nonce));
    }

    /// @notice The legs hash the policy signer signs: tokens and amounts (raw for stock, USDG for purchases).
    function legsHash(address[] memory tokens, uint256[] memory amounts) internal pure returns (bytes32) {
        return keccak256(abi.encode(tokens, amounts));
    }
}
