/**
 * Refreshes the policy lists (policy-svc): the public sanctions ETH address list into packages/config/sanctions-eth.json,
 * and checks the issuer's restricted-jurisdictions page still names the countries in packages/config/geofence.ts.
 * Exits 1 if the issuer's wording changed (a person updates geofence.ts from the page). Read-only network calls.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { ISSUER_RESTRICTED } from "../../packages/config/geofence.ts";

const ROOT = join(import.meta.dir, "..", "..");
const LIST = "https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_ETH.json";
const COMMITS = "https://api.github.com/repos/0xB10C/ofac-sanctioned-digital-currency-addresses/commits?sha=lists&per_page=1";

const addrs = (await (await fetch(LIST)).json()) as string[];
if (!Array.isArray(addrs) || addrs.length < 50 || !addrs.every((a) => /^0x[0-9a-fA-F]{40}$/.test(a))) throw new Error("sanctions list looks wrong: not written");
const c = ((await (await fetch(COMMITS)).json()) as Array<{ sha: string; commit: { committer: { date: string } } }>)[0]!;
writeFileSync(
  join(ROOT, "packages/config/sanctions-eth.json"),
  JSON.stringify({ source: "OFAC SDN digital currency addresses (ETH), as extracted by github.com/0xB10C/ofac-sanctioned-digital-currency-addresses, branch lists", sourceCommit: c.sha, sourceUpdated: c.commit.committer.date, fetchedAt: new Date().toISOString().slice(0, 10), note: "Refresh with bun scripts/policy/fetch-lists.ts. EVM addresses: the same address on Robinhood Chain.", addresses: [...new Set(addrs)].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())) }, null, 1) + "\n",
);
console.log(`sanctions: ${addrs.length} addresses (source updated ${c.commit.committer.date})`);

const page = (await (await fetch(ISSUER_RESTRICTED.url)).text()).replace(/\s+/g, " ");
if (!page.includes(ISSUER_RESTRICTED.prohibitedSentence)) {
  console.error(`issuer page changed: "${ISSUER_RESTRICTED.prohibitedSentence}" not found at ${ISSUER_RESTRICTED.url}; update geofence.ts by hand`);
  process.exit(1);
}
console.log("issuer restricted list: unchanged");
