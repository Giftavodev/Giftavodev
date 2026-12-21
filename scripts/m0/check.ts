#!/usr/bin/env bun
/**
 * Fails the build if chain-facts.json is missing a required row, or a row has no value, block number or status.
 * Reads only the committed file: no network.   bun scripts/m0/check.ts [path]
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ChainFacts } from "./lib.ts";
import { problems, requiredRowIds, summarize } from "./required.ts";

const path = resolve(process.argv[2] ?? resolve(import.meta.dir, "../../chain-facts.json"));
let facts: ChainFacts;
try {
  facts = JSON.parse(readFileSync(path, "utf8"));
} catch (e) {
  console.error(`m0 check: cannot read ${path}: ${(e as Error).message}`);
  process.exit(1);
}
const p = problems(facts);
for (const x of p) console.error(`  ${x}`);
if (p.length) {
  console.error(`m0 check: FAIL, ${p.length} problem(s) in ${path}`);
  process.exit(1);
}
const s = summarize(facts.rows);
console.log(
  `m0 check: PASS, ${requiredRowIds().length} required rows present (${facts.rows.length} rows): ` +
    `${s.verified} verified, ${s.replaced} replaced, ${s.unverified} unverified, ${s.pending} pending, ${s.mock} mock, ${s.deploy} deploy`,
);
