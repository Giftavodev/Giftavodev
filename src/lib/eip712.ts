/**
 * The EIP-712 messages the services sign or check, exactly as the contracts hash them (chain id and contract address
 * in every domain, Backend 3.2 and 3.4). Tests compare each digest with the contract's own `*Digest` view.
 */
import { encodeAbiParameters, encodePacked, keccak256, type Address, type Hex } from "viem";

export const domain = (name: "GiftEscrow" | "CardRedeemer" | "GroupGift" | "RecurringGift", chainId: number, verifyingContract: Address) =>
  ({ name: `Giftavo ${name}`, version: "1", chainId, verifyingContract }) as const;

export const entryPermitTypes = {
  EntryPermit: [
    { name: "sender", type: "address" },
    { name: "legsHash", type: "bytes32" },
    { name: "usdCap", type: "uint256" },
    { name: "guardRequired", type: "bool" },
    { name: "validUntil", type: "uint256" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export const claimTypes = {
  Claim: [
    { name: "giftId", type: "uint256" },
    { name: "recipient", type: "address" },
    { name: "cardUsdg", type: "uint256" },
    { name: "orderHash", type: "bytes32" },
    { name: "sellOrderHash", type: "bytes32" },
    { name: "sellLimit", type: "uint256" },
    { name: "fallbackKeep", type: "bool" },
    { name: "deadline", type: "uint256" },
  ],
} as const;

export const orderPermitTypes = {
  OrderPermit: [
    { name: "orderHash", type: "bytes32" },
    { name: "recipient", type: "address" },
    { name: "cardUsdg", type: "uint256" },
    { name: "validUntil", type: "uint256" },
  ],
} as const;

export const bindTypes = {
  Bind: [
    { name: "planId", type: "uint256" },
    { name: "recipient", type: "address" },
  ],
} as const;

/** EntryPermits.legsHash: keccak256(abi.encode(address[] tokens, uint256[] amounts)). */
export function legsHash(tokens: Address[], amounts: bigint[]): Hex {
  return keccak256(encodeAbiParameters([{ type: "address[]" }, { type: "uint256[]" }], [tokens, amounts]));
}

export function sellOrderHash(sellOrder: bigint[]): Hex {
  return keccak256(encodePacked(["uint256[]"], [sellOrder]));
}

/** GiftEscrow.ClaimArgs, the voucher the link key signs (sellPools are not signed, SPEC_NOTES S-014). */
export type ClaimArgs = {
  giftId: bigint;
  recipient: Address;
  cardUsdg: bigint;
  orderHash: Hex;
  sellOrder: bigint[];
  sellPools: Hex[];
  sellLimit: bigint;
  fallbackKeep: boolean;
  deadline: bigint;
};

export function claimMessage(a: ClaimArgs) {
  return {
    giftId: a.giftId,
    recipient: a.recipient,
    cardUsdg: a.cardUsdg,
    orderHash: a.orderHash,
    sellOrderHash: sellOrderHash(a.sellOrder),
    sellLimit: a.sellLimit,
    fallbackKeep: a.fallbackKeep,
    deadline: a.deadline,
  };
}

export type EntryPermit = {
  sender: Address;
  legsHash: Hex;
  usdCap: bigint;
  guardRequired: boolean;
  validUntil: bigint;
  nonce: bigint;
  signature: Hex;
};

export type OrderPermit = { orderHash: Hex; recipient: Address; cardUsdg: bigint; validUntil: bigint; signature: Hex };

export const NO_ORDER: OrderPermit = {
  orderHash: `0x${"00".repeat(32)}`,
  recipient: "0x0000000000000000000000000000000000000000",
  cardUsdg: 0n,
  validUntil: 0n,
  signature: "0x",
};

export const ZERO32: Hex = `0x${"00".repeat(32)}`;
export const SPEND_ALL = (1n << 256n) - 1n;
