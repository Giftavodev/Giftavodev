#!/usr/bin/env bun
/**
 * Fails if any file git would commit (tracked, or new and not ignored) is a secrets file or holds a secret pattern.
 * Prints file names and the kind of secret only, never the secret.   bun scripts/check-secrets.ts
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { secretFindings } from "./secrets.ts";

const ROOT = resolve(import.meta.dir, "..");
const r = Bun.spawnSync(["git", "ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT });
if (r.exitCode !== 0) {
  console.error("secrets: git ls-files failed");
  process.exit(1);
}
const files = r.stdout.toString().split("\n").filter(Boolean);
const found: string[] = [];
for (const f of files) {
  const p = join(ROOT, f);
  if (!existsSync(p) || statSync(p).isDirectory()) continue;
  found.push(...secretFindings(f, readFileSync(p, "latin1")));
}
for (const x of found) console.error(`  ${x}`);
if (found.length) {
  console.error(`secrets: FAIL, ${found.length} finding(s)`);
  process.exit(1);
}
console.log(`secrets: clean (${files.length} files checked)`);
