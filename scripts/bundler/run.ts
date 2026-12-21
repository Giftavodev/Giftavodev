#!/usr/bin/env bun
/**
 * The self-hosted bundler (Alto, N-008 and N-017) for the chain GIFTAVO_NETWORK names (testnet or mainnet), on
 * 127.0.0.1:9791 only. Opens the bundler keystore (giftavo-bundler on testnet, giftavo-mainnet-bundler on mainnet) from
 * systemd's credential or at a hidden prompt, checks its address against the address book, and hands the key to Alto
 * through its environment only: never written to disk, never printed. Used by the giftavo-bundler unit.
 *   GIFTAVO_NETWORK=mainnet CONFIRM_MAINNET=4663 bun scripts/bundler/run.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { createPublicClient } from "viem";
import { network, recordPath, settings } from "../../src/lib/config.ts";
import { privateRpc, rpcTransport } from "../../src/lib/rpc.ts";
import { openKeystoreRaw } from "../../src/lib/keys.ts";
import { startAlto } from "./alto.ts";

const net = network();
if (net === "local") throw new Error("the local chain has its own bundler: scripts/local/bundler.sh");
const s = settings();
const chain = await createPublicClient({ transport: rpcTransport(s.rpc, s.chainId) }).getChainId();
if (chain !== s.chainId) throw new Error(`the RPC answers chain ${chain}, not ${s.chainId}: stopped`);
const rec = recordPath(s.chainId, "-aa");
if (!existsSync(rec)) throw new Error(`no ${rec}: deploy the paymaster first`);
const ep = (JSON.parse(readFileSync(rec, "utf8")) as { entryPoint: string }).entryPoint;
const { key } = await openKeystoreRaw("bundler", net);
// rehearsal only (the container test of docs/DEPLOY-PROD.md, a throwaway key with no test ETH): Alto starts without
// deploying its simulation helpers. Refused on mainnet.
const noSimulations = process.env.GIFTAVO_BUNDLER_NO_SIM === "1";
if (noSimulations && net === "mainnet") throw new Error("GIFTAVO_BUNDLER_NO_SIM is for the rehearsal only, never on mainnet");
const child = startAlto({ key, rpc: (process.env.GIFTAVO_RPC ? null : privateRpc(s.chainId)) ?? s.rpc, entryPoint: ep, blockTimeMs: 4_000, noSimulations });
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
child.on("exit", (code) => process.exit(code ?? 0));
