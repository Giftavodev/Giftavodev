/**
 * RUNBOOKS.md section 3, "Unpause", on a test chain: the admin multisig moves BUY_PAUSED tokens back to ACTIVE through
 * the timelock, the only path the registry allows (setStatus is onlyTimelock; a guardian can only tighten).
 *
 *   1. the batch: registry.setStatus(token, ACTIVE) for each token asked for that is BUY_PAUSED now;
 *   2. multisig transaction A: timelock.scheduleBatch(batch, delay = the timelock's minimum delay, 0 s on 46630);
 *      multisig transaction B: timelock.executeBatch(batch);
 *      each approved by two of the three owners: giftavo-admin-2 approves its hash on chain (approveHash on the multisig),
 *      giftavo-admin-1 executes it (the sender counts as the second owner);
 *   3. read back every status, and write the evidence (why, statuses before and after, the four transactions).
 *
 * Testnet and the local chain only: on mainnet the delay is 48 hours and the signers are the boss's (S-007).
 *   Mac terminal: GIFTAVO_NETWORK=testnet bun scripts/testnet/admin-resume.ts --tokens=ALL --why="<reason>"
 *   (giftavo-admin-1, then giftavo-admin-2, at hidden prompts)
 * Rehearsal on a fork of the live testnet, no key: an anvil fork with chain id 46630 on 127.0.0.1:9793 and
 *   GIFTAVO_NETWORK=testnet GIFTAVO_RPC=http://127.0.0.1:9793 bun scripts/testnet/admin-resume.ts --impersonate ...
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { encodeFunctionData, getAddress, type Address } from "viem";
import { GIFTAVO_HOME } from "../../src/lib/config.ts";
import { registryAbi } from "../../packages/abi/generated.ts";
import { adminContext, adminTimelockBatch } from "./admin-timelock.ts";

const STATUS = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];
const x = adminContext();
const { net, impersonate, s, d, pub } = x;
const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const why = arg("why")?.trim();
if (!why) throw new Error('say why the pause is lifted: --why="..." (RUNBOOKS 3: write down why it is lifted)');

// which tokens
const tickers = d.tickers ?? [];
const want = (arg("tokens") ?? "ALL").toUpperCase().split(",").map((t) => t.trim());
const status = async (t: Address) => STATUS[Number(await pub.readContract({ address: d.registry, abi: registryAbi, functionName: "status", args: [t] }))]!;
const before: Record<string, string> = {};
for (const [i, t] of d.tokens.entries()) before[tickers[i] ?? t] = await status(t as Address);
const targets = d.tokens.filter((t, i) => (want.includes("ALL") || want.includes(tickers[i] ?? "")) && before[tickers[i] ?? t] === "BUY_PAUSED") as Address[];
console.log(`statuses now: ${Object.entries(before).map(([k, v]) => `${k} ${v}`).join(", ")}`);
if (targets.length === 0) {
  console.log("nothing to resume: no asked-for token is BUY_PAUSED");
  process.exit(0);
}
const names = targets.map((t) => tickers[d.tokens.indexOf(t)] ?? t);
console.log(`to resume (BUY_PAUSED -> ACTIVE): ${names.join(", ")}\nwhy: ${why}`);

// the timelock batch: every call goes to the registry (setStatus is onlyTimelock)
const run = await adminTimelockBatch(x, {
  targets: targets.map(() => getAddress(d.registry)),
  payloads: targets.map((t) => encodeFunctionData({ abi: registryAbi, functionName: "setStatus", args: [t, 1] })),
  label: `resume ${names.join(",")}`,
});

const after: Record<string, string> = {};
for (const [i, t] of d.tokens.entries()) after[tickers[i] ?? t] = await status(t as Address);
const bad = names.filter((n) => after[n] !== "ACTIVE");
console.log(`statuses after: ${Object.entries(after).map(([k, v]) => `${k} ${v}`).join(", ")}`);

const commit = execSync("git rev-parse --short HEAD", { cwd: join(import.meta.dir, "../..") }).toString().trim();
const day = new Date().toISOString().slice(0, 10).replace(/-/g, "");
const label = impersonate ? `fork${s.chainId}` : net === "local" ? "local" : String(s.chainId);
const dir = join(GIFTAVO_HOME, "evidence", `${label}-${day}-${commit}-runbook-unpause`);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `unpause-${Date.now()}.json`), JSON.stringify({ runbook: "RUNBOOKS.md 3, Unpause (admin multisig through the timelock)", chainId: s.chainId, rehearsal: impersonate, at: new Date().toISOString(), why, adminMultisig: run.admin, timelock: run.timelock, delaySeconds: run.delaySeconds, salt: run.salt, resumed: names, before, after, txs: run.txs }, null, 2));
if (bad.length) throw new Error(`still not ACTIVE: ${bad.join(", ")}`);
console.log(`resumed ${names.join(", ")} through the admin multisig and the timelock. Evidence: ${dir}`);
process.exit(0);
