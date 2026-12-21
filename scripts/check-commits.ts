#!/usr/bin/env bun
/**
 * Fails if any commit in history is not authored and committed by the project account, or if a commit message
 * carries an attribution line or a tool name (playbook 1.4).   bun scripts/check-commits.ts
 */
import { resolve } from "node:path";
import { lintText, RULES } from "../tools/banned-words.ts";
import { AUTHOR } from "./publish.ts";

const ROOT = resolve(import.meta.dir, "..");
const SEP = "\u001e";
const r = Bun.spawnSync(["git", "log", "--all", `--format=%H%x1f%an%x1f%ae%x1f%cn%x1f%ce%x1f%B${SEP}`], { cwd: ROOT });
if (r.exitCode !== 0) {
  const err = r.stderr.toString();
  if (/does not have any commits/.test(err)) {
    console.log("commits: none yet");
    process.exit(0);
  }
  console.error(`commits: git log failed: ${err.split("\n")[0]}`);
  process.exit(1);
}
const toolRules = new Set(RULES.filter((x) => x.id.startsWith("tool-")).map((x) => x.id));
const bad: string[] = [];
const entries = r.stdout.toString().split(SEP).map((s) => s.trim()).filter(Boolean);
for (const e of entries) {
  const [sha, an, ae, cn, ce, ...msg] = e.split("\u001f");
  const id = sha!.slice(0, 10);
  if (an !== AUTHOR.name || ae !== AUTHOR.email) bad.push(`${id}: author is not the project account`);
  if (cn !== AUTHOR.name || ce !== AUTHOR.email) bad.push(`${id}: committer is not the project account`);
  for (const h of lintText("commit-message", msg.join("\u001f"))) if (toolRules.has(h.rule)) bad.push(`${id}: message line ${h.line}: [${h.rule}] ${h.why}`);
}
for (const x of bad) console.error(`  ${x}`);
if (bad.length) {
  console.error(`commits: FAIL, ${bad.length} problem(s)`);
  process.exit(1);
}
console.log(`commits: clean (${entries.length} commits, all by ${AUTHOR.name})`);
