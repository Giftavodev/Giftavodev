/**
 * Starts the self-hosted bundler (Alto, N-008) against testnet 46630 on 127.0.0.1:9791 only, with the executor key
 * handed over through its environment only (never written to disk, never printed). Used by scripts/bundler/testnet.ts
 * and scripts/testnet/stack.ts. Alto must be installed once (scripts/local/bundler.sh does it).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, type ChildProcess } from "node:child_process";
import type { Hex } from "viem";
import { GIFTAVO_HOME } from "../../src/lib/config.ts";
import { redactRpc } from "../../src/lib/rpc.ts";

export const BUNDLER_PORT = Number(process.env.BUNDLER_PORT || 9791);

/** Copies a child's output line by line through redactRpc: Alto prints its RPC URL (with the key) in its errors. */
function redactLines(from: NodeJS.ReadableStream, to: NodeJS.WriteStream) {
  let buf = "";
  from.setEncoding("utf8");
  from.on("data", (d: string) => {
    buf += d;
    const i = buf.lastIndexOf("\n");
    if (i < 0) return;
    to.write(redactRpc(buf.slice(0, i + 1)));
    buf = buf.slice(i + 1);
  });
  from.on("end", () => buf && to.write(redactRpc(buf)));
}

export function startAlto(o: { key: Hex; rpc: string; entryPoint: string; logLevel?: string; blockTimeMs?: number; noSimulations?: boolean }): ChildProcess {
  const B = join(GIFTAVO_HOME, "bundler");
  const alto = join(B, "node_modules/@pimlico/alto/esm/cli/alto.js");
  if (!existsSync(alto) || !existsSync(join(B, "loopback.mjs"))) throw new Error("Alto is not installed: run scripts/local/bundler.sh once on the local chain first");
  const child = spawn("node", [alto], {
    cwd: B,
    stdio: ["ignore", "pipe", "pipe"], // never inherited: every line goes through redactRpc first
    env: {
      PATH: process.env.PATH ?? "",
      // loopback.mjs keeps Alto on 127.0.0.1; rpc-count.mjs counts its RPC requests (one usage line every 10 minutes)
      NODE_OPTIONS: `--import=${join(B, "loopback.mjs")} --import=${fileURLToPath(new URL("./rpc-count.mjs", import.meta.url))}`,
      ...(process.env.GIFTAVO_RPC_USAGE_S ? { GIFTAVO_RPC_USAGE_S: process.env.GIFTAVO_RPC_USAGE_S } : {}),
      ALTO_ENTRYPOINTS: o.entryPoint,
      ALTO_EXECUTOR_PRIVATE_KEYS: o.key,
      ALTO_RPC_URL: o.rpc,
      ALTO_PORT: String(BUNDLER_PORT),
      ALTO_SAFE_MODE: "false", // as on the local chain
      ALTO_CHAIN_TYPE: "arbitrum", // Robinhood Chain is Arbitrum Orbit
      ALTO_REFILLING_WALLETS: "false", // one executor; it never refills other wallets
      // Bundling (not only validation) runs Alto's filterOps through its PimlicoSimulations contract: without one,
      // every bundle fails "pimlicoSimulationContract not set" and the op is dropped (live run 2026-12-17, F3). Alto
      // deploys its helpers once with the utility key, by CREATE2 at addresses fixed by that key, and finds them on
      // later starts. The utility key is the executor key itself (giftavo-bundler): no other key, no other password.
      ALTO_UTILITY_PRIVATE_KEY: o.key,
      ALTO_DEPLOY_SIMULATIONS_CONTRACT: o.noSimulations ? "false" : "true",
      // Receipts: Alto answers from its own cache once it records a bundle, and before that searches the chain with
      // eth_getLogs over its last max-block-range blocks (default 2000). The private RPC's plan accepts 10 blocks, so a
      // wider search fails, the wallet's wait stops on that error, and a landed operation reads as failed (browser
      // test 2026-12-20, exit kit). 9 back from the latest block = 10 blocks: an early poll gets "not yet" and waits.
      ALTO_MAX_BLOCK_RANGE: "9",
      ALTO_LOG_LEVEL: o.logLevel ?? "warn",
      // Alto polls the chain every half block time: 4 s on the public testnet RPC keeps it to one poll every 2 s
      ...(o.blockTimeMs ? { ALTO_BLOCK_TIME: String(o.blockTimeMs) } : {}),
    },
  });
  redactLines(child.stdout!, process.stdout);
  redactLines(child.stderr!, process.stderr);
  return child;
}
