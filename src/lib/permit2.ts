/**
 * The Permit2 messages a sender signs (Backend 3.2, F1 step 4): a witness transfer of USDG whose witness is the hash
 * of the gift parameters (createGiftWithUsdg), or a batch witness transfer of the stock plus the flat fee (createGift).
 * gift.prepare answers with them as EIP-712 typed data, ready for the wallet.
 */
import { randomBytes } from "node:crypto";
import { encodeAbiParameters, keccak256, type Address, type Hex } from "viem";

export type BuyLeg = { token: Address; usdg: bigint; minRawOut: bigint; poolId: Hex };
export type GiftParams = { claimKey: Address; notBefore: bigint; expiry: bigint; guard: Address };

export const permit2Domain = (chainId: number, permit2: Address) => ({ name: "Permit2", chainId, verifyingContract: permit2 }) as const;

export function buyHash(legs: BuyLeg[]): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "tuple[]", components: [{ name: "token", type: "address" }, { name: "usdg", type: "uint256" }, { name: "minRawOut", type: "uint256" }, { name: "poolId", type: "bytes32" }] }],
      [legs],
    ),
  );
}

export function randomNonce(): bigint {
  return BigInt(`0x${randomBytes(30).toString("hex")}`);
}

export function usdgGiftTypedData(o: { chainId: number; permit2: Address; escrow: Address; usdg: Address; total: bigint; nonce: bigint; deadline: bigint; p: GiftParams; legsHash: Hex; legs: BuyLeg[]; buyAtOpen: boolean }) {
  return {
    domain: permit2Domain(o.chainId, o.permit2),
    primaryType: "PermitWitnessTransferFrom" as const,
    types: {
      PermitWitnessTransferFrom: [
        { name: "permitted", type: "TokenPermissions" },
        { name: "spender", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "witness", type: "UsdgGift" },
      ],
      TokenPermissions: [
        { name: "token", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      UsdgGift: [
        { name: "claimKey", type: "address" },
        { name: "legsHash", type: "bytes32" },
        { name: "buyHash", type: "bytes32" },
        { name: "notBefore", type: "uint64" },
        { name: "expiry", type: "uint64" },
        { name: "guard", type: "address" },
        { name: "buyAtOpen", type: "bool" },
      ],
    },
    message: {
      permitted: { token: o.usdg, amount: o.total },
      spender: o.escrow,
      nonce: o.nonce,
      deadline: o.deadline,
      witness: { claimKey: o.p.claimKey, legsHash: o.legsHash, buyHash: buyHash(o.legs), notBefore: o.p.notBefore, expiry: o.p.expiry, guard: o.p.guard, buyAtOpen: o.buyAtOpen },
    },
  };
}

export function stockGiftTypedData(o: { chainId: number; permit2: Address; escrow: Address; permitted: { token: Address; amount: bigint }[]; nonce: bigint; deadline: bigint; p: GiftParams; legsHash: Hex }) {
  return {
    domain: permit2Domain(o.chainId, o.permit2),
    primaryType: "PermitBatchWitnessTransferFrom" as const,
    types: {
      PermitBatchWitnessTransferFrom: [
        { name: "permitted", type: "TokenPermissions[]" },
        { name: "spender", type: "address" },
        { name: "nonce", type: "uint256" },
        { name: "deadline", type: "uint256" },
        { name: "witness", type: "CreateGift" },
      ],
      TokenPermissions: [
        { name: "token", type: "address" },
        { name: "amount", type: "uint256" },
      ],
      CreateGift: [
        { name: "claimKey", type: "address" },
        { name: "legsHash", type: "bytes32" },
        { name: "notBefore", type: "uint64" },
        { name: "expiry", type: "uint64" },
        { name: "guard", type: "address" },
      ],
    },
    message: {
      permitted: o.permitted,
      spender: o.escrow,
      nonce: o.nonce,
      deadline: o.deadline,
      witness: { claimKey: o.p.claimKey, legsHash: o.legsHash, notBefore: o.p.notBefore, expiry: o.p.expiry, guard: o.p.guard },
    },
  };
}

/** The pot contribution witness is not a gift: GroupGift pulls USDG with a plain Permit2 transfer. Checked in tests. */
