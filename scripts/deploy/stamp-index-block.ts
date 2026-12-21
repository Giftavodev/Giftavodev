#!/usr/bin/env bun
/**
 * Writes "indexFromBlock" into a deployment record: the L2 block of the deploy's first transaction, from forge's own
 * broadcast file. Needed because on an Arbitrum-style chain (Robinhood Chain) `block.number` inside a contract or a
 * forge script is the L1 block estimate, so the record's "deployedAtBlock" cannot start a log scan.
 *   bun scripts/deploy/stamp-index-block.ts <chainId>      (run from the repo root or contracts/)
 * Leaves an existing value alone. Reads only public data; changes only the record file.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const chain = process.argv[2];
if (!chain || !/^\d+$/.test(chain)) {
  console.error("usage: bun scripts/deploy/stamp-index-block.ts <chainId>");
  process.exit(2);
}
const contracts = existsSync("foundry.toml") ? resolve(".") : resolve("contracts");
const rec = join(contracts, "deployments", `${chain}.json`);
const run = join(contracts, "broadcast", "DeployTestnet.s.sol", chain, "run-latest.json");
if (!existsSync(rec)) throw new Error(`no record at ${rec}`);
const r = JSON.parse(readFileSync(rec, "utf8"));
if (typeof r.indexFromBlock === "number") {
  console.log(`indexFromBlock already set: ${r.indexFromBlock}`);
  process.exit(0);
}
if (!existsSync(run)) throw new Error(`no broadcast file at ${run}: run this right after the deploy step`);
const receipts: { blockNumber: string }[] = JSON.parse(readFileSync(run, "utf8")).receipts ?? [];
if (!receipts.length) throw new Error("the broadcast file has no receipts");
const first = receipts.map((x) => Number(BigInt(x.blockNumber))).reduce((a, b) => Math.min(a, b));
r.indexFromBlock = first;
writeFileSync(rec, JSON.stringify(r, null, 2) + "\n");
console.log(`indexFromBlock = ${first} written to deployments/${chain}.json`);
