/**
 * Testnet budget check (no key, no password, sends nothing). Reads packages/config/testnet-gas.json and
 * ~/.giftavo/keystore-addresses.txt, reads every balance, and prints what the gas split would send and the exact amount
 * of test ETH still missing on giftavo-deployer. Exit 0 when the deployer holds enough, 2 when something is missing.
 *
 *   bun scripts/wallets/budget-check.ts [--rpc <url>] [--book <file>] [--no-keep] [--quiet]
 *     --no-keep  the deploy is already done: the deployer no longer needs its own deploy gas and the paymaster deposit
 *
 * The same arithmetic as contracts/script/FundSplit.s.sol: each role is topped up to its target; the deployer must hold
 * the top-ups plus what it keeps (deployerKeeps + paymasterDeposit).
 */
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { privateRpc, rpcTransport } from "../../src/lib/rpc.ts";
import { createPublicClient, formatEther, parseEther, getAddress, type Address } from "viem";

const arg = (n: string) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const rpc = arg("--rpc") ?? "https://rpc.testnet.chain.robinhood.com";
const bookFile = arg("--book") ?? join(homedir(), ".giftavo", "keystore-addresses.txt");
const noKeep = process.argv.includes("--no-keep");
const quiet = process.argv.includes("--quiet");
const budget = JSON.parse(readFileSync(join(import.meta.dir, "../../packages/config/testnet-gas.json"), "utf8")) as {
  roles: Record<string, string>;
  deployerKeeps: string;
  paymasterDeposit: string;
};

if (!existsSync(bookFile)) {
  console.log(`no ${bookFile}: create the keystores first`);
  process.exit(1);
}
const book = new Map<string, Address>();
for (const line of readFileSync(bookFile, "utf8").split("\n")) {
  const [n, a] = line.trim().split(/\s+/);
  if (n && a) book.set(n, getAddress(a));
}
// testnet: GIFTAVO_RPC_46630 (.env) first with the public RPC as fallback, also when --rpc names the private one
const PUBLIC_46630 = "https://rpc.testnet.chain.robinhood.com";
const isTestnet = /testnet/.test(rpc) || rpc === privateRpc(46630);
const client = createPublicClient({
  transport: rpcTransport(isTestnet ? PUBLIC_46630 : rpc, isTestnet ? 46630 : 0, { timeout: 60_000 }),
});
const chainId = await client.getChainId();
if (chainId !== 46630 && !process.env.BUDGET_CHECK_ANY_CHAIN) {
  console.log(`RPC is chain ${chainId}, not testnet 46630: stopped`);
  process.exit(1);
}

const dep = book.get("giftavo-deployer");
if (!dep) {
  console.log("no giftavo-deployer in the address book");
  process.exit(1);
}
const rows: { role: string; target: bigint; has: bigint; send: bigint }[] = [];
const absent: string[] = [];
for (const [role, eth] of Object.entries(budget.roles)) {
  const a = book.get(`giftavo-${role}`);
  if (!a) {
    absent.push(role);
    continue;
  }
  const target = parseEther(eth);
  const has = await client.getBalance({ address: a });
  rows.push({ role, target, has, send: has < target ? target - has : 0n });
}
if (absent.length) {
  console.log(`missing from the address book: ${absent.map((r) => `giftavo-${r}`).join(", ")} (create ${absent.length > 1 ? "them" : "it"} first)`);
  process.exit(1);
}
const sends = rows.reduce((s, r) => s + r.send, 0n);
const keep = noKeep ? 0n : parseEther(budget.deployerKeeps) + parseEther(budget.paymasterDeposit);
const depHas = await client.getBalance({ address: dep });
const need = sends === 0n && noKeep ? 0n : sends + keep;
const missing = depHas >= need ? 0n : need - depHas;
const total = Object.values(budget.roles).reduce((s, e) => s + parseEther(e), 0n) + parseEther(budget.deployerKeeps) + parseEther(budget.paymasterDeposit);

const f = (w: bigint) => formatEther(w).padStart(10);
if (!quiet) {
  console.log(`Testnet budget (packages/config/testnet-gas.json): ${formatEther(total)} ETH in total`);
  console.log("  role                          target      holds   to send");
  for (const r of rows) console.log(`  giftavo-${r.role.padEnd(20)} ${f(r.target)} ${f(r.has)} ${f(r.send)}`);
  if (!noKeep) {
    console.log(`  deployer keeps for the deploy  ${f(parseEther(budget.deployerKeeps))}`);
    console.log(`  paymaster deposit (later)      ${f(parseEther(budget.paymasterDeposit))}`);
  }
  console.log(`  giftavo-deployer holds ${formatEther(depHas)} ETH and needs ${formatEther(need)} ETH`);
}
if (missing > 0n) {
  console.log(`MISSING: send ${formatEther(missing)} test ETH more to giftavo-deployer ${dep} before starting.`);
  process.exit(2);
}
console.log(sends === 0n ? "every role already holds its budget: nothing to send" : `enough: the split sends ${formatEther(sends)} ETH`);
