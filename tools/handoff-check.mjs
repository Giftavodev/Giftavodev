#!/usr/bin/env node
// The boss's frontend stays as handed over except the files changed on purpose (owner decisions N-026 to N-030).
// Compares apps/web with HANDOFF-MANIFEST.json: every file that differs, is missing or is new must be listed in
// tools/handoff-changes.json with its reason, and every listed file must really differ. The rebuilt export (out/)
// is one entry. Run from the repo root: node tools/handoff-check.mjs
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const WEB = join(ROOT, "apps", "web");
const manifest = JSON.parse(readFileSync(join(WEB, "HANDOFF-MANIFEST.json"), "utf8")).files;
const changes = JSON.parse(readFileSync(join(ROOT, "tools", "handoff-changes.json"), "utf8"));
const SKIP = new Set(["node_modules", ".next", "tsconfig.tsbuildinfo", "HANDOFF-MANIFEST.json", "out-mainnet"]); // out-mainnet: the gitignored mainnet bundle build
const sha = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
const tracked = new Set(
  (process.env.HANDOFF_FILES ?? "").split("\n").filter(Boolean), // optional: git ls-files apps/web, for CI
);
const files = [];
const walk = (d) => {
  for (const e of readdirSync(d)) {
    if (SKIP.has(e)) continue;
    const p = join(d, e);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(relative(WEB, p));
  }
};
walk(WEB);
const onDisk = tracked.size ? files.filter((f) => tracked.has("apps/web/" + f)) : files;
const group = (f) => (f.startsWith("out/") ? "out/" : f);
const diff = new Map();
for (const [f, h] of Object.entries(manifest)) {
  if (!existsSync(join(WEB, f))) diff.set(group(f), "missing");
  else if (sha(join(WEB, f)) !== h) diff.set(group(f), "changed");
}
for (const f of onDisk) if (!(f in manifest)) diff.set(group(f), diff.get(group(f)) ?? "new");
const listed = new Map(changes.map((c) => [c.path, c]));
const bad = [];
for (const [f, how] of diff) if (!listed.has(f)) bad.push(`${f}: ${how}, but not in tools/handoff-changes.json`);
for (const [f, c] of listed) {
  if (!c.reason) bad.push(`${f}: no reason given`);
  if (!diff.has(f)) bad.push(`${f}: listed, but it is the same as the handoff (remove it from the list)`);
}
if (bad.length) {
  console.error(bad.join("\n"));
  console.error(`handoff check: ${bad.length} problem(s)`);
  process.exit(1);
}
console.log(`handoff check: ${Object.keys(manifest).length} handoff files; ${diff.size} changed on purpose, each listed with its reason`);
