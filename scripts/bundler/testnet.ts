/**
 * The self-hosted bundler (Alto, N-008) on testnet 46630, on 127.0.0.1:9791 only.
 * Opens giftavo-bundler (made with `make-keystores.sh --add bundler`) at a hidden prompt, checks its address against
 * keystore-addresses.txt, and hands the key to Alto through its environment only: never written to disk, never printed.
 * The bundler pays for each bundle and is paid back by the EntryPoint in the same transaction, so its test ETH is a
 * float, not a cost (packages/config/testnet-gas.json). Run in the Mac terminal: bun scripts/bundler/testnet.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient } from "viem";
import { privateRpc, rpcTransport } from "../../src/lib/rpc.ts";
import { openKeystoreRaw } from "../../src/lib/keys.ts";
import { startAlto } from "./alto.ts";

const RPC = process.env.GIFTAVO_RPC ?? "https://rpc.testnet.chain.robinhood.com";
const ROOT = join(import.meta.dir, "../..");

const chain = await createPublicClient({ transport: rpcTransport(RPC, 46630) }).getChainId();
if (chain !== 46630) throw new Error(`the RPC is chain ${chain}, not testnet 46630: stopped`);
const rec = join(ROOT, "contracts/deployments/46630-aa.json");
if (!existsSync(rec)) throw new Error("no deployments/46630-aa.json: deploy the paymaster first (docs/TESTNET.md)");
const ep = (JSON.parse(readFileSync(rec, "utf8")) as { entryPoint: string }).entryPoint;
const { key } = await openKeystoreRaw("bundler");
const child = startAlto({ key, rpc: (process.env.GIFTAVO_RPC ? null : privateRpc(46630)) ?? RPC, entryPoint: ep, blockTimeMs: 4_000 });
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("exit", (code) => process.exit(code ?? 0));
