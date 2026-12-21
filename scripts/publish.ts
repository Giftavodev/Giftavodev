#!/usr/bin/env bun
/**
 * Publishes the public copy of Giftavo to the public repo (Giftavodev/Giftavodev) from this private repo
 * (origin: Giftavodev/Giftavodev-private). The owner runs it by hand, and only when the owner says "publish".
 *
 *   bun scripts/publish.ts                   prepare and check only: export, checks, the file list; touches no remote
 *   bun scripts/publish.ts --push            the same, then commit on the public repo's own history and push (owner only)
 *   bun scripts/publish.ts --worktree --list preview of the working tree instead of HEAD; never with --push
 *
 * 1. Export the committed tree at HEAD (never uncommitted work) into a temp folder, minus publish-exclude.txt.
 * 2. Refuse if an excluded path is still there, if any file is a secrets file or matches a secret pattern, if the
 *    banned-words check finds anything, if the MIT LICENSE is missing, or if the public README (README.public.md,
 *    shipped as the export's README.md) links a file that is not in the export.
 * 3. With --push: clone the public repo fresh, replace its files with the export, commit as Giftavodev on the public
 *    repo's own history (no private history, ever), push main. Never forced.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { lintText, loadAllows } from "../tools/banned-words.ts";
import { secretFindings } from "./secrets.ts";

const ROOT = resolve(import.meta.dir, "..");
export const PUBLIC_URL = "git@github-Giftavodev:Giftavodev/Giftavodev.git";
export const AUTHOR = { name: "Giftavodev", email: "368310339+Giftavodev@users.noreply.github.com" };

const sh = (cmd: string[], cwd = ROOT, env?: Record<string, string>) => {
  const r = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe", env: env ? { ...process.env, ...env } : undefined });
  if (r.exitCode !== 0) throw new Error(`${cmd.slice(0, 3).join(" ")} failed: ${r.stderr.toString().split("\n")[0]}`);
  return r.stdout.toString();
};

export function excludes(text: string): string[] {
  return text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
}
export const PUBLIC_README = "README.public.md";
export const NOT_TEXT = /\.(webp|png|jpe?g|gif|ico|avif|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|pdf|zip|gz)$/i;

/** Relative links in a Markdown file that do not reach a file or folder in the export (playbook 03 section 7). */
export function brokenLinks(dir: string, file: string): string[] {
  const text = readFileSync(join(dir, file), "utf8");
  const out: string[] = [];
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = m[1]!.split("#")[0]!;
    if (!target || /^(https?:|mailto:)/.test(m[1]!)) continue;
    if (!existsSync(join(dir, dirname(file), target))) out.push(`${file}: the link to ${target} points outside the export`);
  }
  return out;
}
export const excluded = (path: string, rules: string[]) => rules.some((r) => (r.endsWith("/") ? path.startsWith(r) : path === r));

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p)];
  });
}

export type Prepared = { dir: string; files: string[]; submodules: { path: string; sha: string }[]; head: string; problems: string[] };

/** Every check on an export folder. Exported for tests. */
export function checkExport(dir: string, files: string[], rules: string[], root = ROOT): string[] {
  const problems: string[] = [];
  const allows = loadAllows(root);
  const lic = join(dir, "LICENSE");
  if (!existsSync(lic) || !/MIT License/.test(readFileSync(lic, "utf8"))) problems.push("LICENSE: the MIT license is missing");
  if (files.includes("README.md")) problems.push(...brokenLinks(dir, "README.md"));
  if (files.includes(PUBLIC_README)) problems.push(`${PUBLIC_README}: must not be in the export (it ships as README.md)`);
  for (const f of files) {
    if (excluded(f, rules)) problems.push(`${f}: an excluded path is still in the export`);
    const text = readFileSync(join(dir, f), "latin1");
    problems.push(...secretFindings(f, text));
    if (f === "tools/banned-words.allow.json" || f.endsWith("bun.lock") || f.endsWith("foundry.lock")) continue;
    // the words check reads texts: binary files (images, fonts, video) and the site's generated build output (made from
    // apps/web/src, which is checked) only give false hits in their bytes; the secrets check above still reads them all
    if (NOT_TEXT.test(f) || f.startsWith("apps/web/out/")) continue;
    for (const h of lintText(f, text, allows)) problems.push(`${f}:${h.line}: [${h.rule}] ${h.why}`);
  }
  return problems;
}

/** Steps 1 and 2: the export and every check. Touches no remote. */
export function prepare(fromWorktree = false, root = ROOT, ref = "HEAD"): Prepared {
  const rules = excludes(readFileSync(join(root, "publish-exclude.txt"), "utf8"));
  const head = sh(["git", "rev-parse", "--short", ref], root).trim();
  const dir = mkdtempSync(join(tmpdir(), "giftavo-publish-"));
  if (fromWorktree) {
    const list = sh(["git", "ls-files", "--cached", "--others", "--exclude-standard"], root).split("\n").filter(Boolean);
    const subs = new Set(sh(["git", "ls-files", "-s"], root).split("\n").filter((l) => l.startsWith("160000")).map((l) => l.split("\t")[1]));
    for (const f of list) {
      if (subs.has(f) || !existsSync(join(root, f)) || statSync(join(root, f)).isDirectory()) continue;
      mkdirSync(dirname(join(dir, f)), { recursive: true });
      cpSync(join(root, f), join(dir, f));
    }
  } else {
    const tar = `${dir}.tar`;
    sh(["git", "archive", "--format=tar", "-o", tar, ref], root);
    sh(["tar", "-xf", tar, "-C", dir], root);
    rmSync(tar, { force: true });
  }
  // the public README (playbook 03 section 7): README.public.md ships as the export's README.md; the private README stays
  if (existsSync(join(dir, PUBLIC_README))) cpSync(join(dir, PUBLIC_README), join(dir, "README.md"));
  for (const f of walk(dir)) if (excluded(f, rules)) rmSync(join(dir, f), { force: true });
  for (const r of rules) if (r.endsWith("/")) rmSync(join(dir, r), { recursive: true, force: true });
  const submodules = sh(["git", "ls-tree", "-r", ref], root)
    .split("\n")
    .filter((l) => l.split(/\s+/)[1] === "commit")
    .map((l) => ({ sha: l.split(/\s+/)[2]!, path: l.split("\t")[1]! }));
  const files = walk(dir).sort();
  return { dir, files, submodules, head, problems: checkExport(dir, files, rules, root) };
}

/** Commits the export on the public repo's own history (a fresh clone) and pushes main, never forced. */
export function pushExport(p: Prepared, message: string): { pushed: boolean; commit: string } {
  const env = { GIT_AUTHOR_NAME: AUTHOR.name, GIT_AUTHOR_EMAIL: AUTHOR.email, GIT_COMMITTER_NAME: AUTHOR.name, GIT_COMMITTER_EMAIL: AUTHOR.email, GIT_TERMINAL_PROMPT: "0" };
  const work = mkdtempSync(join(tmpdir(), "giftavo-public-"));
  try {
    sh(["git", "clone", "--quiet", PUBLIC_URL, work], ROOT, env);
    for (const f of readdirSync(work)) if (f !== ".git") rmSync(join(work, f), { recursive: true, force: true });
    cpSync(p.dir, work, { recursive: true });
    // -f: the export holds only committed files, some of them under a folder's .gitignore (apps/web/out is committed on
    // purpose); without it the public tree would silently lose them
    sh(["git", "add", "-A", "-f"], work);
    for (const s of p.submodules) sh(["git", "update-index", "--add", "--cacheinfo", `160000,${s.sha},${s.path}`], work);
    const staged = sh(["git", "ls-files"], work).split("\n").filter(Boolean);
    const want = [...p.files, ...p.submodules.map((s) => s.path)].sort();
    if (staged.sort().join("\n") !== want.join("\n")) throw new Error(`staged ${staged.length} paths, the export has ${want.length}: nothing pushed`);
    if (!sh(["git", "status", "--porcelain"], work).trim()) return { pushed: false, commit: sh(["git", "rev-parse", "HEAD"], work).trim() };
    sh(["git", "commit", "--quiet", "-m", message], work, env);
    sh(["git", "push", "--quiet", "origin", "HEAD:main"], work, env);
    return { pushed: true, commit: sh(["git", "rev-parse", "HEAD"], work).trim() };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const doPush = process.argv.includes("--push");
  const fromWorktree = process.argv.includes("--worktree");
  if (doPush && fromWorktree) throw new Error("--worktree is a preview: a publish always exports committed HEAD");
  const p = prepare(fromWorktree);
  const dirs = new Map<string, number>();
  for (const f of p.files) {
    const d = f.includes("/") ? f.split("/").slice(0, 2).join("/") : ".";
    dirs.set(d, (dirs.get(d) ?? 0) + 1);
  }
  console.log(`export of ${fromWorktree ? `the working tree (preview, on top of HEAD ${p.head})` : `private HEAD ${p.head}`}: ${p.files.length} files and ${p.submodules.length} submodule pointers`);
  writeFileSync(`${p.dir}-files.txt`, p.files.join("\n") + "\n");
  if (process.argv.includes("--list")) for (const f of p.files) console.log(`  ${f}`);
  else for (const [d, n] of [...dirs].sort()) console.log(`  ${String(n).padStart(4)}  ${d}`);
  for (const s of p.submodules) console.log(`  submodule ${s.path} @ ${s.sha.slice(0, 12)}`);
  if (p.problems.length) {
    console.log(`\nREFUSED: ${p.problems.length} problem${p.problems.length === 1 ? "" : "s"}`);
    for (const x of p.problems) console.log(`  ${x}`);
    rmSync(p.dir, { recursive: true, force: true });
    process.exit(1);
  }
  console.log("\nchecks: no excluded path, no secret, banned words clean, MIT license present");
  if (!doPush) {
    console.log(`prepared only (no --push): nothing committed, no remote touched (target ${PUBLIC_URL})`);
  } else {
    const name = sh(["git", "config", "user.name"]).trim();
    if (name !== AUTHOR.name) throw new Error(`the commit author must be ${AUTHOR.name} (git config user.name is "${name}")`);
    const r = pushExport(p, `Publish ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`);
    console.log(r.pushed ? `pushed to ${PUBLIC_URL} (main)` : "nothing changed since the last publish: nothing pushed");
  }
  rmSync(p.dir, { recursive: true, force: true });
}
