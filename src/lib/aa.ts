/** ERC-4337 v0.6 parts (Backend 4): EntryPoint, the passkey account (factory present on 46630 and 4663, chain-facts T8),
 *  the verifying paymaster. Minimal ABIs, written as JSON. */
import { encodeAbiParameters, type Address, type Hex } from "viem";

export const entryPointAbi = [{"type": "function", "name": "balanceOf", "inputs": [{"name": "account", "type": "address"}], "outputs": [{"name": "", "type": "uint256"}], "stateMutability": "view"}, {"type": "function", "name": "getUserOpHash", "inputs": [{"name": "userOp", "type": "tuple", "components": [{"name": "sender", "type": "address"}, {"name": "nonce", "type": "uint256"}, {"name": "initCode", "type": "bytes"}, {"name": "callData", "type": "bytes"}, {"name": "callGasLimit", "type": "uint256"}, {"name": "verificationGasLimit", "type": "uint256"}, {"name": "preVerificationGas", "type": "uint256"}, {"name": "maxFeePerGas", "type": "uint256"}, {"name": "maxPriorityFeePerGas", "type": "uint256"}, {"name": "paymasterAndData", "type": "bytes"}, {"name": "signature", "type": "bytes"}]}], "outputs": [{"name": "", "type": "bytes32"}], "stateMutability": "view"}, {"type": "function", "name": "getNonce", "inputs": [{"name": "sender", "type": "address"}, {"name": "key", "type": "uint192"}], "outputs": [{"name": "", "type": "uint256"}], "stateMutability": "view"}, {"type": "function", "name": "handleOps", "inputs": [{"name": "ops", "type": "tuple[]", "components": [{"name": "sender", "type": "address"}, {"name": "nonce", "type": "uint256"}, {"name": "initCode", "type": "bytes"}, {"name": "callData", "type": "bytes"}, {"name": "callGasLimit", "type": "uint256"}, {"name": "verificationGasLimit", "type": "uint256"}, {"name": "preVerificationGas", "type": "uint256"}, {"name": "maxFeePerGas", "type": "uint256"}, {"name": "maxPriorityFeePerGas", "type": "uint256"}, {"name": "paymasterAndData", "type": "bytes"}, {"name": "signature", "type": "bytes"}]}, {"name": "beneficiary", "type": "address"}], "outputs": [], "stateMutability": "nonpayable"}] as const;

export const paymasterAbi = [{"type": "function", "name": "getHash", "inputs": [{"name": "userOp", "type": "tuple", "components": [{"name": "sender", "type": "address"}, {"name": "nonce", "type": "uint256"}, {"name": "initCode", "type": "bytes"}, {"name": "callData", "type": "bytes"}, {"name": "callGasLimit", "type": "uint256"}, {"name": "verificationGasLimit", "type": "uint256"}, {"name": "preVerificationGas", "type": "uint256"}, {"name": "maxFeePerGas", "type": "uint256"}, {"name": "maxPriorityFeePerGas", "type": "uint256"}, {"name": "paymasterAndData", "type": "bytes"}, {"name": "signature", "type": "bytes"}]}, {"name": "validUntil", "type": "uint48"}, {"name": "validAfter", "type": "uint48"}], "outputs": [{"name": "", "type": "bytes32"}], "stateMutability": "view"}, {"type": "function", "name": "verifyingSigner", "inputs": [], "outputs": [{"name": "", "type": "address"}], "stateMutability": "view"}] as const;

export const accountAbi = [{"type": "function", "name": "execute", "inputs": [{"name": "target", "type": "address"}, {"name": "value", "type": "uint256"}, {"name": "data", "type": "bytes"}], "outputs": [], "stateMutability": "payable"}, {"type": "function", "name": "executeBatch", "inputs": [{"name": "calls", "type": "tuple[]", "components": [{"name": "target", "type": "address"}, {"name": "value", "type": "uint256"}, {"name": "data", "type": "bytes"}]}], "outputs": [], "stateMutability": "payable"}, {"type": "function", "name": "addOwnerAddress", "inputs": [{"name": "owner", "type": "address"}], "outputs": [], "stateMutability": "nonpayable"}, {"type": "function", "name": "addOwnerPublicKey", "inputs": [{"name": "x", "type": "bytes32"}, {"name": "y", "type": "bytes32"}], "outputs": [], "stateMutability": "nonpayable"}, {"type": "function", "name": "isOwnerAddress", "inputs": [{"name": "account", "type": "address"}], "outputs": [{"name": "", "type": "bool"}], "stateMutability": "view"}] as const;

export const factoryAbi = [{"type": "function", "name": "getAddress", "inputs": [{"name": "owners", "type": "bytes[]"}, {"name": "nonce", "type": "uint256"}], "outputs": [{"name": "", "type": "address"}], "stateMutability": "view"}, {"type": "function", "name": "createAccount", "inputs": [{"name": "owners", "type": "bytes[]"}, {"name": "nonce", "type": "uint256"}], "outputs": [{"name": "account", "type": "address"}], "stateMutability": "payable"}] as const;

export const erc20TransferAbi = [{"type": "function", "name": "transfer", "inputs": [{"name": "to", "type": "address"}, {"name": "amount", "type": "uint256"}], "outputs": [{"name": "", "type": "bool"}], "stateMutability": "nonpayable"}] as const;

export type UserOp = {
  sender: Address;
  nonce: bigint;
  initCode: Hex;
  callData: Hex;
  callGasLimit: bigint;
  verificationGasLimit: bigint;
  preVerificationGas: bigint;
  maxFeePerGas: bigint;
  maxPriorityFeePerGas: bigint;
  paymasterAndData: Hex;
  signature: Hex;
};

/** A passkey owner as the account stores it: abi.encode(x, y). */
export function passkeyOwner(x: bigint, y: bigint): Hex {
  return encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [x, y]);
}
