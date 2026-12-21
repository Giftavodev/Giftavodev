/**
 * The mainnet site check from the command line (SPEC_NOTES N-032).
 *
 *   bun scripts/prod/site-check.ts <builtSiteDir>       scan a mainnet build; exit 1 and list every hit if any
 *   bun scripts/prod/site-check.ts --refresh-addresses   rewrite packages/config/testnet-addresses.json from the
 *                                                       testnet deployment records (current and retired)
 *
 * The address list holds every address of every testnet deployment except the ones the same on both chains (contracts
 * at one address on every chain, such as Permit2 or the EntryPoint, listed in packages/config/chains.ts MAINNET).
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSite } from "../../src/web/site-check.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const LIST = join(root, "packages/config/testnet-addresses.json");

function recordFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) recordFiles(p, out);
    else if (/^46630.*\.json$/.test(n)) out.push(p);
  }
  return out;
}

if (process.argv.includes("--refresh-addresses")) {
  const both = new Set((readFileSync(join(root, "packages/config/chains.ts"), "utf8").match(/0x[0-9a-fA-F]{40}/g) ?? []).map((a) => a.toLowerCase()));
  const found = new Set<string>();
  for (const f of recordFiles(join(root, "contracts/deployments"))) {
    for (const a of readFileSync(f, "utf8").match(/0x[0-9a-fA-F]{40}/g) ?? []) {
      const l = a.toLowerCase();
      if (!both.has(l) && !/^0x0{40}$/.test(l)) found.add(l);
    }
  }
  const prev = existsSync(LIST) ? (JSON.parse(readFileSync(LIST, "utf8")).addresses as string[]) : [];
  const all = [...new Set([...prev, ...found])].sort();
  writeFileSync(LIST, JSON.stringify({ source: "bun scripts/prod/site-check.ts --refresh-addresses (testnet deployment records; never shrinks)", addresses: all }, null, 2) + "\n");
  console.log(`testnet addresses: ${all.length} (${all.length - prev.length} new)`);
  process.exit(0);
}

const dir = process.argv[2];
if (!dir || !existsSync(dir)) throw new Error("usage: bun scripts/prod/site-check.ts <builtSiteDir>");
const addrs = existsSync(LIST) ? (JSON.parse(readFileSync(LIST, "utf8")).addresses as string[]) : [];
if (addrs.length === 0) throw new Error("packages/config/testnet-addresses.json is missing or empty: run --refresh-addresses");
const hits = checkSite(dir, addrs);
if (hits.length) {
  for (const h of hits.slice(0, 60)) console.log(`HIT  ${h.rule.padEnd(24)} ${h.file}  …${h.text}…`);
  console.log(`site check: FAILED, ${hits.length} hit(s): this build is not a mainnet site`);
  process.exit(1);
}
console.log(`site check: passed (${dir}: no testnet wording, chain id, host or address; ${addrs.length} testnet addresses checked)`);
