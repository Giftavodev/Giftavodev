/**
 * A software passkey for tests: a P-256 key and the WebAuthn assertion a browser would make, in the signature format of
 * Coinbase Smart Wallet v1.1 (SignatureWrapper{ownerIndex, abi.encode(WebAuthnAuth)}), challenge = abi.encode(hash).
 */
import { createHash, createSign, generateKeyPairSync, type KeyObject } from "node:crypto";
import { encodeAbiParameters, type Hex } from "viem";
import { passkeyOwner } from "../../src/lib/aa.ts";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;

export class SoftPasskey {
  readonly x: bigint;
  readonly y: bigint;
  readonly #key: KeyObject;
  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.#key = privateKey;
    const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
    this.x = BigInt(`0x${Buffer.from(jwk.x, "base64url").toString("hex")}`);
    this.y = BigInt(`0x${Buffer.from(jwk.y, "base64url").toString("hex")}`);
  }
  get owner(): Hex {
    return passkeyOwner(this.x, this.y);
  }
  get xHex(): Hex {
    return `0x${this.x.toString(16).padStart(64, "0")}`;
  }
  get yHex(): Hex {
    return `0x${this.y.toString(16).padStart(64, "0")}`;
  }

  /** The account signature over a 32-byte hash (the user operation hash), as a browser passkey would give it. */
  sign(hash: Hex, ownerIndex = 0n, origin = "https://giftavo.local"): Hex {
    const challenge = Buffer.from(hash.slice(2), "hex").toString("base64url");
    const clientDataJSON = `{"type":"webauthn.get","challenge":"${challenge}","origin":"${origin}","crossOrigin":false}`;
    const rpIdHash = createHash("sha256").update("giftavo.local").digest();
    const authenticatorData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.alloc(4)]); // UP and UV set, counter 0
    const msg = Buffer.concat([authenticatorData, createHash("sha256").update(clientDataJSON).digest()]);
    const s1 = createSign("sha256");
    s1.update(msg);
    const sig = s1.sign({ key: this.#key, dsaEncoding: "ieee-p1363" });
    const r = BigInt(`0x${sig.subarray(0, 32).toString("hex")}`);
    let s = BigInt(`0x${sig.subarray(32).toString("hex")}`);
    if (s > N / 2n) s = N - s; // the verifier takes low-s only
    const auth = encodeAbiParameters(
      [{ type: "tuple", components: [{ name: "authenticatorData", type: "bytes" }, { name: "clientDataJSON", type: "string" }, { name: "challengeIndex", type: "uint256" }, { name: "typeIndex", type: "uint256" }, { name: "r", type: "uint256" }, { name: "s", type: "uint256" }] }],
      [{ authenticatorData: `0x${authenticatorData.toString("hex")}`, clientDataJSON, challengeIndex: BigInt(clientDataJSON.indexOf('"challenge"')), typeIndex: BigInt(clientDataJSON.indexOf('"type"')), r, s }],
    );
    return encodeAbiParameters([{ type: "tuple", components: [{ name: "ownerIndex", type: "uint256" }, { name: "signatureData", type: "bytes" }] }], [{ ownerIndex, signatureData: auth }]);
  }
}
