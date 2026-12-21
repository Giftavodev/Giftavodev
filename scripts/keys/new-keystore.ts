#!/usr/bin/env bun
/**
 * Makes one new key as a standard version 3 keystore (scrypt, AES-128-CTR: the format `cast wallet new` writes and
 * src/lib/keys.ts reads), for hosts without Foundry (the server). Used by scripts/keys/ceremony.sh only.
 * The password is read from stdin (the ceremony asks it twice at a hidden prompt); the key is made here and written only
 * encrypted. Prints the public address and nothing else. Never overwrites a file.
 *   printf '%s' "$PW" | bun scripts/keys/new-keystore.ts <dir> <name>
 */
import { createCipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { keccak256 } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { decryptKeystore } from "../../src/lib/keys.ts";

// scrypt cost: n = 2^17 (about 0.5 s and 128 MB per open), r = 8, p = 1
const N = 131_072, R = 8, P = 1, DKLEN = 32;

export function encryptKeystore(key: `0x${string}`, password: string): string {
  const salt = randomBytes(32);
  const iv = randomBytes(16);
  const dk = scryptSync(password.normalize("NFKC"), salt, DKLEN, { N, r: R, p: P, maxmem: 256 * N * R + 1024 * 1024 });
  const c = createCipheriv("aes-128-ctr", dk.subarray(0, 16), iv);
  const ct = Buffer.concat([c.update(Buffer.from(key.slice(2), "hex")), c.final()]);
  const mac = keccak256(Buffer.concat([dk.subarray(16, 32), ct])).slice(2);
  const address = privateKeyToAccount(key).address.slice(2).toLowerCase();
  return JSON.stringify({ address, crypto: { cipher: "aes-128-ctr", cipherparams: { iv: iv.toString("hex") }, ciphertext: ct.toString("hex"), kdf: "scrypt", kdfparams: { dklen: DKLEN, n: N, p: P, r: R, salt: salt.toString("hex") }, mac }, id: randomUUID(), version: 3 });
}

if (import.meta.main) {
  const [dir, name] = process.argv.slice(2);
  if (!dir || !name || !/^giftavo-[a-z0-9-]+$/.test(name)) { console.error("usage: new-keystore.ts <dir> <giftavo-...name>"); process.exit(2); }
  const file = join(dir, name);
  if (existsSync(file)) { console.error(`${name} already exists: not overwritten`); process.exit(1); }
  const pw = (await Bun.stdin.text()).replace(/\r?\n$/, "");
  if (pw.length < 12) { console.error("the password must be at least 12 characters"); process.exit(1); }
  const key = generatePrivateKey();
  const json = encryptKeystore(key, pw);
  // proves the file opens with this password and holds this key before it is kept
  if (decryptKeystore(json, pw) !== key) { console.error("the new keystore did not open again: nothing kept"); process.exit(1); }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(file, json, { mode: 0o600, flag: "wx" });
  console.log(privateKeyToAccount(key).address);
}
