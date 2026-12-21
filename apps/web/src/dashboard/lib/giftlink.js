// Gift links and the messages a browser signs, byte for byte as the backend checks them (src/lib/notes.ts,
// src/services/link-svc.ts, src/lib/eip712.ts). test/services/web-giftlink.test.ts compares the two.
import {
  bytesToHex,
  encodePacked,
  getAddress,
  hexToBytes,
  keccak256,
  toHex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

export const ZERO = "0x0000000000000000000000000000000000000000";
export const ZERO32 = "0x" + "00".repeat(32);

/** A new link: the secret stays in the link; its address is the gift's claim key. */
export function newLink() {
  const secret = generatePrivateKey();
  return { secret, claimKey: privateKeyToAccount(secret).address };
}

export const newLinkFrom = (secret) => privateKeyToAccount(secret).address;

/** `/g/<id>#<64 hex>`. A monthly plan's link is `/g/p<planId>#…`, a chip-in pot's contribution link `/g/c<potId>`. */
export const linkUrl = (origin, id, secret) =>
  origin + "/g/" + id + (secret ? "#" + secret.slice(2) : "");

export function parseLink(url) {
  let u;
  try {
    u = new URL(url, "http://x");
  } catch {
    return null;
  }
  const m = /^\/g\/(p|c)?(\d{1,30})\/?$/.exec(u.pathname);
  if (!m) return null;
  const frag = u.hash.slice(1);
  const kind = m[1] === "p" ? "plan" : m[1] === "c" ? "pot" : "gift";
  if (kind === "pot") return { kind, id: m[2], secret: null };
  if (!/^[0-9a-fA-F]{64}$/.test(frag)) return null;
  return { kind, id: m[2], secret: "0x" + frag.toLowerCase() };
}

const subtle = () => globalThis.crypto.subtle;
async function noteKey(secret, usage) {
  const base = await subtle().importKey("raw", hexToBytes(secret), "HKDF", false, [
    "deriveKey",
  ]);
  return subtle().deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new TextEncoder().encode("giftavo note"),
      info: new TextEncoder().encode("note v1"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

/** 0x01 | iv(12) | ciphertext | tag(16), AES-256-GCM, key = HKDF-SHA256(secret, "giftavo note", "note v1"). */
export async function encryptNote(secret, text) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await subtle().encrypt(
      { name: "AES-GCM", iv },
      await noteKey(secret, "encrypt"),
      new TextEncoder().encode(text),
    ),
  );
  const out = new Uint8Array(1 + 12 + ct.length);
  out[0] = 1;
  out.set(iv, 1);
  out.set(ct, 13);
  return bytesToHex(out);
}

export async function decryptNote(secret, ct) {
  const b = hexToBytes(ct);
  if (b[0] !== 1) throw Error("not a note");
  const pt = await subtle().decrypt(
    { name: "AES-GCM", iv: b.subarray(1, 13) },
    await noteKey(secret, "decrypt"),
    b.subarray(13),
  );
  return new TextDecoder().decode(pt);
}

export const metaMessage = (giftId, noteCt, design, labelCt) =>
  keccak256(
    encodePacked(
      ["string", "uint256", "bytes32", "string", "bytes32"],
      [
        "giftavo meta",
        BigInt(giftId),
        keccak256(noteCt ?? "0x"),
        design,
        keccak256(labelCt ?? "0x"),
      ],
    ),
  );

// a chip-in pot's guard email, signed by the organiser (src/services/link-svc.ts potContactMessage)
export const potContactMessage = (potId, guardEmail) =>
  keccak256(
    encodePacked(
      ["string", "uint256", "string"],
      ["giftavo pot contact", BigInt(potId), guardEmail.toLowerCase()],
    ),
  );

export const contactMessage = (giftId, senderEmail, guardEmail) =>
  keccak256(
    encodePacked(
      ["string", "uint256", "string", "string"],
      [
        "giftavo contacts",
        BigInt(giftId),
        (senderEmail ?? "").toLowerCase(),
        (guardEmail ?? "").toLowerCase(),
      ],
    ),
  );

export const historyMessage = (address, ts) =>
  "Giftavo: show my gifts\naddress: " + getAddress(address) + "\ntime: " + ts;

export const domain = (name, chainId, verifyingContract) => ({
  name: "Giftavo " + name,
  version: "1",
  chainId,
  verifyingContract,
});

const CLAIM_HEAD = [
  { name: "giftId", type: "uint256" },
  { name: "recipient", type: "address" },
  { name: "cardUsdg", type: "uint256" },
  { name: "orderHash", type: "bytes32" },
  { name: "sellOrderHash", type: "bytes32" },
];
const CLAIM_TAIL = [
  { name: "sellLimit", type: "uint256" },
  { name: "fallbackKeep", type: "bool" },
  { name: "deadline", type: "uint256" },
];
/** The claim voucher of the current contracts: the sell pools are signed (final audit fix). */
export const claimTypes = { Claim: [...CLAIM_HEAD, { name: "sellPoolsHash", type: "bytes32" }, ...CLAIM_TAIL] };
/** The claim voucher of escrows deployed before that fix (testnet deployment 3). */
export const claimTypesPreFix = { Claim: [...CLAIM_HEAD, ...CLAIM_TAIL] };
const typeString = (t) => `Claim(${t.Claim.map((f) => `${f.type} ${f.name}`).join(",")})`;
export const CLAIM_TYPEHASH = keccak256(toHex(typeString(claimTypes)));
export const CLAIM_TYPEHASH_PRE_FIX = keccak256(toHex(typeString(claimTypesPreFix)));
/** The escrow's CLAIM_TYPEHASH view, read once to know which voucher it checks. */
export const claimTypehashAbi = [
  { type: "function", name: "CLAIM_TYPEHASH", inputs: [], outputs: [{ name: "", type: "bytes32" }], stateMutability: "view" },
];
/** Which types to sign for an escrow's CLAIM_TYPEHASH; any other value is an unknown escrow and is refused. */
export function claimTypesFor(typehash) {
  const t = String(typehash).toLowerCase();
  if (t === CLAIM_TYPEHASH.toLowerCase()) return claimTypes;
  if (t === CLAIM_TYPEHASH_PRE_FIX.toLowerCase()) return claimTypesPreFix;
  throw new Error("this gift's contract is not one the site knows");
}
export const bindTypes = {
  Bind: [
    { name: "planId", type: "uint256" },
    { name: "recipient", type: "address" },
  ],
};

/** The claim voucher, signed in the browser by the link key. */
export async function voucher(secret, chainId, escrow, a, typehash = CLAIM_TYPEHASH) {
  const args = {
    cardUsdg: 0n,
    orderHash: ZERO32,
    sellOrder: [],
    sellPools: [],
    sellLimit: 0n,
    fallbackKeep: true,
    ...a,
    giftId: BigInt(a.giftId),
    recipient: getAddress(a.recipient),
    deadline: BigInt(a.deadline),
  };
  const sig = await privateKeyToAccount(secret).signTypedData({
    domain: domain("GiftEscrow", chainId, escrow),
    types: claimTypesFor(typehash),
    primaryType: "Claim",
    message: {
      giftId: args.giftId,
      recipient: args.recipient,
      cardUsdg: args.cardUsdg,
      orderHash: args.orderHash,
      sellOrderHash: keccak256(encodePacked(["uint256[]"], [args.sellOrder])),
      sellPoolsHash: keccak256(encodePacked(["bytes32[]"], [args.sellPools])),
      sellLimit: args.sellLimit,
      fallbackKeep: args.fallbackKeep,
      deadline: args.deadline,
    },
  });
  return { args, sig };
}

export const bindSignature = (secret, chainId, recurring, planId, recipient) =>
  privateKeyToAccount(secret).signTypedData({
    domain: domain("RecurringGift", chainId, recurring),
    types: bindTypes,
    primaryType: "Bind",
    message: { planId: BigInt(planId), recipient: getAddress(recipient) },
  });

/** What the sender's wallet signs once a day so only it can spend its gift limits (the API: sender-proof.ts). */
export const senderProofMessage = (sender, chainId, validUntil) =>
  keccak256(
    encodePacked(
      ["string", "address", "uint256", "uint64"],
      ["giftavo sender", getAddress(sender), BigInt(chainId), BigInt(validUntil)],
    ),
  );

/** What the link key signs to ask for a claim code (the API checks the same bytes: claim-relayer.ts). */
export const guardStartMessage = (giftId) =>
  keccak256(encodePacked(["string", "uint256"], ["giftavo guard code", BigInt(giftId)]));

/** The claim-code request signature by the link key. */
export const signGuardStart = (secret, giftId) =>
  privateKeyToAccount(secret).signMessage({ message: { raw: guardStartMessage(giftId) } });

/** The meta signature (note, design, sender name) by the link key. */
export const signMeta = (secret, giftId, noteCt, design, labelCt) =>
  privateKeyToAccount(secret).signMessage({
    message: { raw: metaMessage(giftId, noteCt, design, labelCt) },
  });

/** Values for the wire: bigints as decimal strings, deep. */
export const wire = (x) =>
  typeof x === "bigint"
    ? x.toString()
    : Array.isArray(x)
      ? x.map(wire)
      : x && typeof x === "object"
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, wire(v)]))
        : x;

/** The reverse for values the API sends as strings: digit strings to bigints, deep. */
export const bigs = (x) =>
  typeof x === "string" && /^\d+$/.test(x)
    ? BigInt(x)
    : Array.isArray(x)
      ? x.map(bigs)
      : x && typeof x === "object"
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, bigs(v)]))
        : x;
