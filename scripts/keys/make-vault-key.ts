#!/usr/bin/env bun
/**
 * Makes the vault key (KEK) for link-svc and card-order-svc on testnet or mainnet: 32 random bytes, sealed with a
 * passphrase the owner types twice at a hidden prompt (scrypt, AES-256-GCM), written to ~/.giftavo/vault-<chain>.kek
 * (mode 600). The services ask for the same passphrase when they start. Nothing is printed but the file path.
 * Never overwrites an existing key: the values sealed with it would be lost.
 *   GIFTAVO_NETWORK=testnet bun scripts/keys/make-vault-key.ts
 * The local chain needs none: its throwaway key is made on first start.
 */
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { network, settings } from "../../src/lib/config.ts";
import { hiddenPrompt } from "../../src/lib/keys.ts";
import { sealKek, unsealKek } from "../../src/lib/vault.ts";

const n = network();
if (n === "local") {
  console.log("the local chain makes its own throwaway vault key; nothing to do");
  process.exit(0);
}
const file = settings().kekFile;
if (existsSync(file)) {
  console.error(`a vault key already exists at ${file}; it is kept (the values sealed with it need it)`);
  process.exit(1);
}
const a = await hiddenPrompt("New passphrase for the Giftavo vault key (at least 12 characters): ");
if (a.length < 12) {
  console.error("the passphrase needs at least 12 characters; nothing was written");
  process.exit(1);
}
const b = await hiddenPrompt("The same passphrase again: ");
if (a !== b) {
  console.error("the two passphrases differ; nothing was written");
  process.exit(1);
}
const kek = randomBytes(32);
const sealed = sealKek(kek, a);
if (!unsealKek(sealed, a).equals(kek)) throw new Error("self-check failed; nothing was written");
kek.fill(0);
mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
writeFileSync(file, sealed, { mode: 0o600, flag: "wx" });
console.log(`vault key written to ${file} (sealed with your passphrase)`);
