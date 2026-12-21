/**
 * The mainnet site check (owner launch-day rule, SPEC_NOTES N-032). A mainnet site must read 100% mainnet: no testnet
 * line, no word testnet / test / mock / faucet / sandbox / devnet, no testnet chain id (46630, 0xb626), no testnet RPC or
 * explorer host, and no address from a testnet deployment. It scans every text file of a built site:
 *   - pages, data and styles (.html .txt .json .css .xml .svg .webmanifest): every word, as the visitor could see it;
 *   - scripts (.js .mjs): the text inside string literals for the words (code names such as a regex's .test() are
 *     not visible text), and the whole file for chain ids, hosts and addresses.
 * Used by: the web server at start on mainnet (refuses to serve, so the install's health check fails and rolls back),
 * the mainnet bundle step (scripts/prod/make-bundle.ts --chain 4663) and CI (a mainnet build, scanned).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";

export type SiteHit = { file: string; rule: string; text: string };

const TEXT = new Set([".html", ".txt", ".json", ".css", ".xml", ".svg", ".webmanifest", ".js", ".mjs", ".map", ".rsc"]);
const WORDS: Array<{ rule: string; re: RegExp }> = [
  { rule: "testnet", re: /test[\s_-]?net/i },
  { rule: "test", re: /\btests?\b/i },
  { rule: "mock", re: /\bmock/i },
  { rule: "faucet", re: /faucet/i },
  { rule: "sandbox", re: /\bsandbox\b/i },
  { rule: "devnet", re: /\bdevnet\b/i },
];
const RAW: Array<{ rule: string; re: RegExp }> = [
  { rule: "testnet chain id", re: /(?<![0-9])46630(?![0-9])/ },
  { rule: "testnet chain id (hex)", re: /0xb626(?![0-9a-f])/i },
  { rule: "testnet host", re: /[a-z0-9.-]*testnet[a-z0-9.-]*\.[a-z]{2,}/i },
];
/** String literals of a script, roughly: enough to read the visible text out of minified code. */
function literals(src: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\\n]|\\.){2,})"|'((?:[^'\\\n]|\\.){2,})'|`((?:[^`\\]|\\.){2,})`/g;
  for (let m; (m = re.exec(src)); ) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  return out;
}

function walk(dir: string, files: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, files);
    else files.push(p);
  }
  return files;
}

/** Every hit in a built site. `testnetAddresses`: lower-case addresses of the testnet deployments. */
export function checkSite(dir: string, testnetAddresses: Iterable<string> = []): SiteHit[] {
  const addrs = [...testnetAddresses].map((a) => a.toLowerCase().replace(/^0x/, "")).filter((a) => /^[0-9a-f]{40}$/.test(a));
  const hits: SiteHit[] = [];
  const near = (s: string, i: number) => s.slice(Math.max(0, i - 40), i + 40).replace(/\s+/g, " ");
  for (const f of walk(dir)) {
    const ext = extname(f).toLowerCase();
    if (!TEXT.has(ext)) continue;
    const src = readFileSync(f, "utf8");
    const rel = relative(dir, f);
    const script = ext === ".js" || ext === ".mjs" || ext === ".map";
    // the pages' and the data's words: in scripts, only inside string literals
    // (a regular expression's .test() method is code, never text: removed before reading the literals)
    const texts = script ? literals(src.replace(/\.test\(/g, ".t(")) : [src];
    for (const t of texts) {
      for (const w of WORDS) {
        // in scripts the bare word "test" counts as text only inside a phrase ("a test", "test money"); a method or a
        // library's feature check named test is code
        const re = script && w.rule === "test" ? /[A-Za-z]+ tests?\b|\btests? [A-Za-z]+/i : w.re;
        const m = re.exec(t);
        if (m) hits.push({ file: rel, rule: w.rule, text: near(t, m.index) });
      }
    }
    for (const r of RAW) {
      const m = r.re.exec(src);
      if (m) hits.push({ file: rel, rule: r.rule, text: near(src, m.index) });
    }
    if (addrs.length) {
      const low = src.toLowerCase();
      for (const a of addrs) {
        const i = low.indexOf(a);
        if (i >= 0) hits.push({ file: rel, rule: "testnet address", text: `0x${a}` });
      }
    }
  }
  return hits;
}
