/**
 * Envelope encryption (Backend 5 link-svc: "scheduled link secrets under envelope encryption, deleted on send"; Backend
 * 2: recipient email and cardholder name encrypted at rest). Each value gets its own random data key (AES-256-GCM);
 * the data key is wrapped by the key-encryption key (KEK). The KEK never leaves this process and is never logged.
 *   local    a random KEK in ~/.giftavo/local/vault.kek (mode 600), made on first use
 *   testnet  ~/.giftavo/vault-<chain>.kek holds the KEK sealed under a passphrase (scrypt), typed at a hidden prompt
 *            when the service starts; made once by `bun scripts/keys/make-vault-key.ts`
 * Format: 0x01 | iv(12) | wrapped data key(32+16) | iv(12) | ciphertext | tag(16). The associated data binds a value to
 * its row (for example "scheduled_sends.link_secret_ct:<gift id>"), so a ciphertext cannot be moved to another row.
 */
import { randomBytes, createCipheriv, createDecipheriv, scryptSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
import { secretOrPrompt } from "./keys.ts";
import type { Network } from "./config.ts";

function gcm(key: Buffer, iv: Buffer, data: Buffer, aad?: Buffer): Buffer {
  const c = createCipheriv("aes-256-gcm", key, iv);
  if (aad) c.setAAD(aad);
  return Buffer.concat([c.update(data), c.final(), c.getAuthTag()]);
}

function ungcm(key: Buffer, iv: Buffer, data: Buffer, aad?: Buffer): Buffer {
  const d = createDecipheriv("aes-256-gcm", key, iv);
  if (aad) d.setAAD(aad);
  d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
}

export class Vault {
  readonly #kek: Buffer;
  constructor(kek: Buffer) {
    if (kek.length !== 32) throw new Error("the KEK is 32 bytes");
    this.#kek = Buffer.from(kek);
  }

  seal(plain: string | Uint8Array, aad: string): Buffer {
    const dek = randomBytes(32);
    const iv0 = randomBytes(12);
    const iv1 = randomBytes(12);
    const wrapped = gcm(this.#kek, iv0, dek, Buffer.from(aad));
    const body = gcm(dek, iv1, Buffer.from(plain as Uint8Array), Buffer.from(aad));
    dek.fill(0);
    return Buffer.concat([Buffer.from([1]), iv0, wrapped, iv1, body]);
  }

  open(blob: Uint8Array, aad: string): Buffer {
    const b = Buffer.from(blob);
    if (b[0] !== 1 || b.length < 1 + 12 + 48 + 12 + 16) throw new Error("not a vault value");
    const dek = ungcm(this.#kek, b.subarray(1, 13), b.subarray(13, 61), Buffer.from(aad));
    const out = ungcm(dek, b.subarray(61, 73), b.subarray(73), Buffer.from(aad));
    dek.fill(0);
    return out;
  }

  openText(blob: Uint8Array, aad: string): string {
    return this.open(blob, aad).toString("utf8");
  }
}

const SCRYPT = { N: 1 << 17, r: 8, p: 1, maxmem: 512 * 1024 * 1024 };

export function sealKek(kek: Buffer, passphrase: string): Buffer {
  const salt = randomBytes(16);
  const key = scryptSync(passphrase.normalize("NFKC"), salt, 32, SCRYPT);
  const iv = randomBytes(12);
  return Buffer.concat([Buffer.from([2]), salt, iv, gcm(key, iv, kek)]);
}

export function unsealKek(blob: Buffer, passphrase: string): Buffer {
  if (blob[0] !== 2) throw new Error("not a sealed KEK file");
  const key = scryptSync(passphrase.normalize("NFKC"), blob.subarray(1, 17), 32, SCRYPT);
  try {
    return ungcm(key, blob.subarray(17, 29), blob.subarray(29));
  } catch {
    throw new Error("wrong passphrase for the vault key");
  }
}

export async function openVault(network: Network, file: string): Promise<Vault> {
  if (network === "local") {
    if (!existsSync(file)) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileSync(file, randomBytes(32), { mode: 0o600 });
    }
    chmodSync(file, 0o600);
    return new Vault(readFileSync(file));
  }
  if (!existsSync(file)) throw new Error(`no vault key at ${file}: run bun scripts/keys/make-vault-key.ts`);
  const pass = await secretOrPrompt("vault", "Passphrase for the Giftavo vault key: ");
  return new Vault(unsealKek(readFileSync(file), pass));
}
