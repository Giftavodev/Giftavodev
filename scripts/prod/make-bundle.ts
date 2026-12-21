#!/usr/bin/env bun
/**
 * Builds the fingerprinted bundle for the server (playbook 02 section 6.5, docs/DEPLOY-PROD.md). Mac only.
 *   bun scripts/prod/make-bundle.ts --chain 4663     (or 46630 for the testnet rehearsal)
 * Holds: the tracked files at the current commit (git archive: no .env, no key, no private file outside git), the
 * chain's public deployment records (contracts/deployments/<chain>*.json), the production package (deploy/prod), and a
 * MANIFEST.sha256 of every file. Written to ~/.giftavo/prod-bundles/giftavo-<commit>-<chain>.tar with its .sha256.
 * Refuses a working tree with changes to tracked files (the bundle must be exactly a commit).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { GIFTAVO_HOME, ROOT } from "../../src/lib/config.ts";
import { checkSite } from "../../src/web/site-check.ts";

const sh = (cmd: string[], cwd = ROOT) => {
  // COPYFILE_DISABLE: the Mac's tar adds no ._ resource files
  const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, COPYFILE_DISABLE: "1" } });
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr.toString().slice(0, 300)}`);
  return r.stdout.toString();
};
const i = process.argv.indexOf("--chain");
const chain = Number(i >= 0 ? process.argv[i + 1] : NaN);
if (chain !== 4663 && chain !== 46630) { console.error("usage: bun scripts/prod/make-bundle.ts --chain 4663 | 46630"); process.exit(2); }
if (sh(["git", "status", "--porcelain", "--untracked-files=no"]).trim()) { console.error("STOP: tracked files have changes; commit first. Nothing was made."); process.exit(1); }
const records = readdirSync(join(ROOT, "contracts/deployments")).filter((f) => new RegExp(`^${chain}(-[a-z0-9]+)?\\.json$`).test(f));
if (!records.includes(`${chain}.json`)) { console.error(`STOP: no contracts/deployments/${chain}.json: that chain is not deployed yet. Nothing was made.`); process.exit(1); }

const commit = sh(["git", "rev-parse", "--short=12", "HEAD"]).trim();
const work = mkdtempSync(join(tmpdir(), "giftavo-bundle-"));
const tree = join(work, `giftavo-${commit}`);
mkdirSync(tree);
// the reference screenshots (docs/reference-look, about 213 MB) stay out: the server never uses them
sh(["bash", "-c", `git archive --format=tar HEAD -- . ':(exclude)docs/reference-look' | tar -x -C "${tree}"`]);
for (const f of records) writeFileSync(join(tree, "contracts/deployments", f), readFileSync(join(ROOT, "contracts/deployments", f)));
if (chain === 4663) {
  // launch-day rule (N-032): the mainnet site is built with GIFTAVO_SITE=mainnet (never the committed testnet export)
  // and must pass the site check, or no bundle is made
  const node = join(GIFTAVO_HOME, "tools/node-v24.12.0-darwin-x64/bin");
  const env = { ...process.env, GIFTAVO_SITE: "mainnet", GIFTAVO_DIST: "out-mainnet", PATH: existsSync(node) ? `${node}:${process.env.PATH}` : process.env.PATH! };
  const b = Bun.spawnSync(["yarn", "-s", "build"], { cwd: join(ROOT, "apps/web"), env, stdout: "inherit", stderr: "inherit" });
  if (b.exitCode !== 0) { console.error("STOP: the mainnet site did not build. Nothing was made."); process.exit(1); }
  const built = join(ROOT, "apps/web/out-mainnet");
  const addrs = JSON.parse(readFileSync(join(ROOT, "packages/config/testnet-addresses.json"), "utf8")).addresses as string[];
  const hits = checkSite(built, addrs);
  if (hits.length) {
    for (const h of hits.slice(0, 30)) console.error(`HIT  ${h.rule}  ${h.file}  …${h.text}…`);
    console.error(`STOP: the mainnet site has ${hits.length} testnet hit(s). Nothing was made.`);
    process.exit(1);
  }
  sh(["bash", "-c", `rm -rf "${tree}/apps/web/out" && cp -R "${built}" "${tree}/apps/web/out" && rm -rf "${tree}/apps/web/out/cache" "${tree}/apps/web/out/server" "${tree}/apps/web/out/types"`]);
  if (checkSite(join(tree, "apps/web/out"), addrs).length) { console.error("STOP: the copied site failed the check. Nothing was made."); process.exit(1); }
  console.log("mainnet site: built with GIFTAVO_SITE=mainnet, site check passed");
}
writeFileSync(join(tree, "BUNDLE"), `commit ${commit}\nchain ${chain}\nmade ${new Date().toISOString()}\n`);

const files: string[] = [];
const walk = (d: string) => { for (const e of readdirSync(d)) { const p = join(d, e); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
walk(tree);
const manifest = files.sort().map((f) => `${createHash("sha256").update(readFileSync(f)).digest("hex")}  ${relative(tree, f)}`).join("\n") + "\n";
writeFileSync(join(tree, "MANIFEST.sha256"), manifest);

const outDir = join(GIFTAVO_HOME, "prod-bundles");
mkdirSync(outDir, { recursive: true, mode: 0o700 });
const name = `giftavo-${commit}-${chain}.tar`;
const out = join(outDir, name);
if (existsSync(out)) { console.error(`STOP: ${out} already exists. Nothing was made.`); process.exit(1); }
sh(["tar", "--no-xattrs", "-cf", join(work, name), "-C", work, `giftavo-${commit}`]);
renameSync(join(work, name), out);
const sum = createHash("sha256").update(readFileSync(out)).digest("hex");
writeFileSync(`${out}.sha256`, `${sum}  ${name}\n`);
console.log(`bundle: ${out}\nsha256: ${sum}\nfiles: ${files.length}, records: ${records.join(", ")}`);
