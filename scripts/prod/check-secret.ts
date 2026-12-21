#!/usr/bin/env bun
/**
 * Used by giftavo-unlock on the server (docs/DEPLOY-PROD.md): reads one secret from stdin (never from the command line)
 * and says only "ok" or "wrong". It decrypts the keystore giftavo-<network>-<role> and checks its address against the
 * address book, or, for "vault", unseals the vault key. Prints no key, no password, no address.
 *   printf '%s' "$PW" | bun scripts/prod/check-secret.ts <role|vault>
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { privateKeyToAccount } from "viem/accounts";
import { network, settings } from "../../src/lib/config.ts";
import { addressBook, decryptKeystore, keystorePrefix } from "../../src/lib/keys.ts";
import { unsealKek } from "../../src/lib/vault.ts";

const what = process.argv[2] ?? "";
const pw = (await Bun.stdin.text()).replace(/\r?\n$/, "");
const net = network();
if (net === "local") { console.log("wrong: the local chain has no keystores"); process.exit(1); }
try {
  if (what === "vault") {
    unsealKek(readFileSync(settings().kekFile), pw);
  } else {
    if (!/^[a-z0-9-]+$/.test(what)) throw new Error("bad role");
    const name = `${keystorePrefix(net)}${what}`;
    const file = join(process.env.KEYSTORE_DIR || join(homedir(), ".foundry", "keystores"), name);
    if (!existsSync(file)) { console.log(`wrong: no keystore ${name} on this host`); process.exit(1); }
    const want = addressBook(net).get(name);
    if (!want) { console.log(`wrong: ${name} is not in the address book`); process.exit(1); }
    if (privateKeyToAccount(decryptKeystore(readFileSync(file, "utf8"), pw)).address !== want) { console.log("wrong: the keystore holds another address than the book"); process.exit(1); }
  }
  console.log("ok");
} catch {
  console.log("wrong");
  process.exit(1);
}
