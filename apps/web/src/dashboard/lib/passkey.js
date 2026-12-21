// Passkey accounts (Backend 4): the phone's own passkey screen makes a P-256 key; the account address comes from it
// (Coinbase Smart Wallet v1.1 factory, SPEC_NOTES S-026). Outgoing operations go through a bundler as ERC-4337 user
// operations, sponsored by the paymaster when the sponsor service signs, or paid by the account's own ETH (exit kit).
import {
  bytesToHex,
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  hexToBytes,
  toHex,
} from "viem";
import { abi } from "./abi";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const b64u = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const unb64u = (s) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );

export const owner = (x, y) =>
  encodeAbiParameters(
    [{ type: "uint256" }, { type: "uint256" }],
    [BigInt(x), BigInt(y)],
  );

/** A new passkey on this device. Returns the public key and the credential id; nothing secret leaves the device. */
export async function createPasskey(rpId) {
  const cred = await navigator.credentials.create({
    publicKey: {
      rp: { id: rpId, name: "Giftavo" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: "Giftavo",
        displayName: "Giftavo",
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "required",
      },
      timeout: 120000,
    },
  });
  const spki = new Uint8Array(cred.response.getPublicKey());
  const xy = spki.slice(spki.length - 64);
  return {
    credentialId: b64u(cred.rawId),
    x: bytesToHex(xy.slice(0, 32)),
    y: bytesToHex(xy.slice(32)),
  };
}

function derToRS(der) {
  let i = 2;
  if (der[1] & 0x80) i += der[1] & 0x7f;
  const read = () => {
    if (der[i++] !== 0x02) throw Error("bad signature");
    const len = der[i++];
    const v = BigInt(bytesToHex(der.slice(i, i + len)));
    i += len;
    return v;
  };
  const r = read();
  let s = read();
  if (s > N / 2n) s = N - s; // the verifier takes low-s only
  return { r, s };
}

/** The account signature over a 32-byte hash, from the device's passkey screen. */
export async function passkeySign(pk, rpId, hash) {
  const a = await navigator.credentials.get({
    publicKey: {
      challenge: hexToBytes(hash),
      rpId,
      allowCredentials: [{ type: "public-key", id: unb64u(pk.credentialId) }],
      userVerification: "required",
      timeout: 120000,
    },
  });
  const clientDataJSON = new TextDecoder().decode(a.response.clientDataJSON);
  const { r, s } = derToRS(new Uint8Array(a.response.signature));
  const auth = encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "authenticatorData", type: "bytes" },
          { name: "clientDataJSON", type: "string" },
          { name: "challengeIndex", type: "uint256" },
          { name: "typeIndex", type: "uint256" },
          { name: "r", type: "uint256" },
          { name: "s", type: "uint256" },
        ],
      },
    ],
    [
      {
        authenticatorData: bytesToHex(new Uint8Array(a.response.authenticatorData)),
        clientDataJSON,
        challengeIndex: BigInt(clientDataJSON.indexOf('"challenge"')),
        typeIndex: BigInt(clientDataJSON.indexOf('"type"')),
        r,
        s,
      },
    ],
  );
  return encodeAbiParameters(
    [
      {
        type: "tuple",
        components: [
          { name: "ownerIndex", type: "uint256" },
          { name: "signatureData", type: "bytes" },
        ],
      },
    ],
    [{ ownerIndex: 0n, signatureData: auth }],
  );
}

export const callsData = (calls) =>
  calls.length === 1
    ? encodeFunctionData({
        abi: abi.account,
        functionName: "execute",
        args: [calls[0].to, 0n, calls[0].data],
      })
    : encodeFunctionData({
        abi: abi.account,
        functionName: "executeBatch",
        args: [calls.map((c) => ({ target: c.to, value: 0n, data: c.data }))],
      });

export async function bundlerCall(url, method, params) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const j = await r.json();
  if (j.error) throw Error(j.error.message || method + " failed");
  return j.result;
}

const GAS = { call: 400000n, verify: 2000000n, pre: 400000n };

/** The user operation for `calls`, unsigned. The ETH it can cost at most (without a paymaster) is `maxCost`. */
export async function buildOp(pub, aa, pk, calls) {
  const owners = [owner(pk.x, pk.y)];
  const deployed = (await pub.getCode({ address: pk.address })) || "0x";
  const initCode =
    deployed !== "0x"
      ? "0x"
      : concat([
          aa.accountFactory,
          encodeFunctionData({
            abi: abi.factory,
            functionName: "createAccount",
            args: [owners, 0n],
          }),
        ]);
  const nonce = await pub.readContract({
    address: aa.entryPoint,
    abi: abi.entryPoint,
    functionName: "getNonce",
    args: [pk.address, 0n],
  });
  const gasPrice = await pub.getGasPrice();
  const op = {
    sender: pk.address,
    nonce,
    initCode,
    callData: callsData(calls),
    callGasLimit: GAS.call,
    verificationGasLimit: GAS.verify,
    preVerificationGas: GAS.pre,
    maxFeePerGas: gasPrice * 3n + 1000000n,
    maxPriorityFeePerGas: 1000000n,
    paymasterAndData: "0x",
    signature: "0x",
  };
  return { op, maxCost: (GAS.call + GAS.verify + GAS.pre) * op.maxFeePerGas };
}

export const hexOp = (op) =>
  Object.fromEntries(
    Object.entries(op).map(([k, v]) => [k, typeof v === "bigint" ? toHex(v) : v]),
  );

/** Signs with the passkey, sends through the bundler and waits for the receipt. */
export async function sendOp(pub, aa, pk, rpId, op, bundler) {
  const hash = await pub.readContract({
    address: aa.entryPoint,
    abi: abi.entryPoint,
    functionName: "getUserOpHash",
    args: [op],
  });
  op.signature = await passkeySign(pk, rpId, hash);
  await bundlerCall(bundler, "eth_sendUserOperation", [hexOp(op), aa.entryPoint]);
  for (let i = 0; i < 90; i++) {
    const r = await bundlerCall(bundler, "eth_getUserOperationReceipt", [hash]);
    if (r) {
      if (!r.success) throw Error("The operation did not go through.");
      return r.receipt?.transactionHash || hash;
    }
    await new Promise((ok) => setTimeout(ok, 2000));
  }
  throw Error("No answer from the network yet. Check again in a minute.");
}
