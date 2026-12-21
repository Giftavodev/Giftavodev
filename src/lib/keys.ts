/**
 * Signing keys for the services. Never printed, never logged, never written anywhere.
 *   local    anvil's own test keys, read from ~/.giftavo/local/anvil.json (anvil --config-out, written by
 *            scripts/local/up.sh with a random mnemonic each start). Valid on the local fork only.
 *   testnet  the giftavo-<role> keystore in ~/.foundry/keystores, opened at a hidden password prompt when the service
 *            starts; the address it holds must match ~/.giftavo/keystore-addresses.txt or the service stops.
 *   mainnet  the same with giftavo-mainnet-<role> keystores and keystore-addresses-mainnet.txt, made by the key ceremony
 *            (scripts/keys/ceremony.sh), so a testnet key can never be opened for mainnet.
 */
import { readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { scryptSync, pbkdf2Sync, createDecipheriv } from "node:crypto";
import { keccak256, getAddress, toHex, type Hex, type Address } from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { GIFTAVO_HOME, type Network } from "./config.ts";

/** Keystore roles (scripts/wallets/make-keystores.sh) and their anvil account index on the local fork. */
export const ROLES = [
  "deployer",
  "admin-1",
  "admin-2",
  "admin-3",
  "guardian-1",
  "guardian-2",
  "policy-signer",
  "guard-signer",
  "order-signer",
  "fulfilment-operator",
  "paymaster-signer",
  "relayer",
  "keeper-a",
  "keeper-b",
  "tester",
  "gftv-deployer",
] as const;
export type Role = (typeof ROLES)[number];
/** Extra local-only accounts for test users (senders, recipients). */
export const LOCAL_USERS = 14;

export function anvilFile() {
  return join(GIFTAVO_HOME, "local", "anvil.json");
}

function localKey(index: number): Hex {
  const f = anvilFile();
  if (!existsSync(f)) throw new Error("no local fork keys: run scripts/local/up.sh");
  const k = (JSON.parse(readFileSync(f, "utf8")) as { private_keys: Hex[] }).private_keys[index];
  if (!k) throw new Error(`the local fork has no account ${index}`);
  return k;
}

export function localAccount(role: Role): PrivateKeyAccount {
  return privateKeyToAccount(localKey(ROLES.indexOf(role)));
}

/** Local test users (not roles): index 0..LOCAL_USERS-1. */
export function localUser(i: number): PrivateKeyAccount {
  return privateKeyToAccount(localKey(ROLES.length + i));
}

/** Keystore name prefix: mainnet keys are separate keys with their own names (key ceremony). */
export const keystorePrefix = (network: Network): string => (network === "mainnet" ? "giftavo-mainnet-" : "giftavo-");

/** The address book written from the owner's list (testnet.sh checks it too); mainnet has its own. */
export function addressBook(network: Network = "testnet"): Map<string, Address> {
  const f = join(GIFTAVO_HOME, network === "mainnet" ? "keystore-addresses-mainnet.txt" : "keystore-addresses.txt");
  const m = new Map<string, Address>();
  if (!existsSync(f)) return m;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const [name, a] = line.trim().split(/\s+/);
    if (name && a) m.set(name, getAddress(a));
  }
  return m;
}

type V3 = {
  crypto: {
    cipher: string;
    ciphertext: string;
    cipherparams: { iv: string };
    kdf: "scrypt" | "pbkdf2";
    kdfparams: { n?: number; r?: number; p?: number; dklen: number; salt: string; c?: number; prf?: string };
    mac: string;
  };
};

/** Decrypts a version 3 keystore (what `cast wallet new` writes). */
export function decryptKeystore(json: string, password: string): Hex {
  const k = JSON.parse(json) as V3;
  const c = k.crypto;
  const salt = Buffer.from(c.kdfparams.salt, "hex");
  let dk: Buffer;
  if (c.kdf === "scrypt") {
    const { n = 0, r = 0, p = 0, dklen } = c.kdfparams;
    dk = scryptSync(password.normalize("NFKC"), salt, dklen, { N: n, r, p, maxmem: 256 * n * r + 1024 * 1024 });
  } else {
    dk = pbkdf2Sync(password.normalize("NFKC"), salt, c.kdfparams.c ?? 0, c.kdfparams.dklen, "sha256");
  }
  const ct = Buffer.from(c.ciphertext, "hex");
  const mac = keccak256(Buffer.concat([dk.subarray(16, 32), ct])).slice(2);
  if (mac !== c.mac.toLowerCase()) throw new Error("wrong password for this keystore");
  if (c.cipher !== "aes-128-ctr") throw new Error(`unsupported keystore cipher ${c.cipher}`);
  const d = createDecipheriv("aes-128-ctr", dk.subarray(0, 16), Buffer.from(c.cipherparams.iv, "hex"));
  return toHex(Buffer.concat([d.update(ct), d.final()]));
}

/**
 * A secret handed to this service by systemd (LoadCredential, docs/DEPLOY-PROD.md): the file
 * $CREDENTIALS_DIRECTORY/<name>, readable by this service alone and held in memory only. Names: pw-<role> (a keystore
 * password), vault (the vault passphrase), keeper-api-token, email-key, teambot-token. An empty file means "not set".
 * Outside systemd there is no such directory and every key is asked at a hidden prompt as before.
 */
export function credentialFile(name: string): string | null {
  const d = process.env.CREDENTIALS_DIRECTORY;
  if (!d || !/^[a-z0-9-]+$/.test(name)) return null;
  const f = join(d, name);
  return existsSync(f) && statSync(f).size > 0 ? f : null;
}

/** The secret's text: the credential if systemd gave one (one trailing newline dropped), else the hidden prompt. */
export async function secretOrPrompt(name: string, question: string): Promise<string> {
  const f = credentialFile(name);
  if (f) return readFileSync(f, "utf8").replace(/\r?\n$/, "");
  return await hiddenPrompt(question);
}

/** Reads a line from the terminal without showing it. */
export async function hiddenPrompt(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) throw new Error("a password prompt needs a terminal");
  process.stderr.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  const keepAlive = setInterval(() => {}, 1 << 30); // the process waits for the answer, never ends quietly mid-prompt
  return await new Promise((resolve, reject) => {
    let buf = "";
    const onData = (d: Buffer) => {
      for (const ch of d.toString("utf8")) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stderr.write("\n");
          resolve(buf);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          reject(new Error("cancelled"));
          return;
        }
        if (ch === "\u007f") buf = buf.slice(0, -1);
        else buf += ch;
      }
    };
    // a terminal that closes while the prompt waits (a dropped connection, a closed window) must fail loudly: with
    // nothing left to wait on, the process would otherwise end quietly with exit 0 (the server flows run 2026-12-20)
    const onEnd = () => {
      stdin.off("data", onData);
      reject(new Error("the terminal closed before the password was typed"));
    };
    stdin.once("end", onEnd);
    stdin.once("close", onEnd);
    stdin.on("data", onData);
  }).finally(() => {
    clearInterval(keepAlive);
    stdin.removeAllListeners("end");
    stdin.removeAllListeners("close");
  }) as Promise<string>;
}

/** Opens a role's key for a service. On testnet and mainnet: the keystore at a hidden prompt, address checked. */
export async function openKey(network: Network, role: Role): Promise<PrivateKeyAccount> {
  if (network === "local") return localAccount(role);
  return openKeystore(role, network);
}

/** A giftavo-<role> keystore at a hidden prompt, its address checked against keystore-addresses.txt. Also for roles
 *  made with an add-one option (make-keystores.sh --add), such as the bundler's executor key. */
export async function openKeystore(role: string, network: Network = "testnet"): Promise<PrivateKeyAccount> {
  return (await openKeystoreRaw(role, network)).account;
}

/** As openKeystore, plus the raw key, for a process that must be handed the key itself (the bundler, which takes it
 *  only through its environment). Callers never print, log or write it. */
export async function openKeystoreRaw(role: string, network: Network = "testnet"): Promise<{ account: PrivateKeyAccount; key: Hex }> {
  if (network === "local") throw new Error("the local chain uses anvil's test keys, not keystores");
  const name = `${keystorePrefix(network)}${role}`;
  const bookName = network === "mainnet" ? "keystore-addresses-mainnet.txt" : "keystore-addresses.txt";
  const want = addressBook(network).get(name);
  if (!want) throw new Error(`${name} is not in ~/.giftavo/${bookName}`);
  const file = join(process.env.KEYSTORE_DIR || join(homedir(), ".foundry", "keystores"), name);
  if (!existsSync(file)) throw new Error(`keystore ${name} not found`);
  const pw = await secretOrPrompt(`pw-${role}`, `Password for ${name}: `);
  const key = decryptKeystore(readFileSync(file, "utf8"), pw);
  const account = privateKeyToAccount(key);
  if (account.address !== want) {
    throw new Error(`STOPPED: the keystore ${name} holds a different address than ${bookName} says (${want})`);
  }
  process.stderr.write(`address check: ${name} opened at its password prompt is ${want}, as in ${bookName}\n`);
  return { account, key };
}
