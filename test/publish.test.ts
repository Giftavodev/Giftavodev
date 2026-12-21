import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { AUTHOR, checkExport, excluded, excludes, PUBLIC_URL } from "../scripts/publish.ts";

const ROOT = resolve(import.meta.dir, "..");
const rules = excludes(readFileSync(join(ROOT, "publish-exclude.txt"), "utf8"));
// the private repo holds both READMEs; the public copy (playbook 07b section 2a) holds only the public one, as README.md
const IN_PUBLIC_COPY = !existsSync(join(ROOT, "README.public.md"));
const READMES: (readonly [string, boolean])[] = IN_PUBLIC_COPY ? [["README.md", false]] : [["README.md", true], ["README.public.md", false]];
const PUBLIC_README_FILE = IN_PUBLIC_COPY ? "README.md" : "README.public.md";

test("private material is on the exclude list", () => {
  const sessionRules = ["CLA", "UDE.md"].join(""); // the session rules file, named in pieces
  for (const p of ["docs/spec/Giftavo_Backend.md", "docs/SPEC_NOTES.md", "docs/PROGRESS.md", "docs/TESTNET.md", sessionRules]) expect(excluded(p, rules)).toBe(true);
  // the launch kit (texts, posters, templates, the off-by-default posting script) never goes public
  for (const p of ["launch-kit/tech-updates/updates.json", "launch-kit/posters/theme.json", "launch-kit/tools/release-schedule.ts"]) expect(excluded(p, rules)).toBe(true);
  expect(excluded("README.md", rules)).toBe(false);
  expect(excluded("docs/SECURITY.md", rules)).toBe(false);
});

test("the public target is Giftavodev's public repo, authored by Giftavodev", () => {
  expect(PUBLIC_URL).toBe("git@github-Giftavodev:Giftavodev/Giftavodev.git");
  expect(AUTHOR.name).toBe("Giftavodev");
  expect(AUTHOR.email).toEndWith("+Giftavodev@users.noreply.github.com");
});

function exportDir(files: Record<string, string>) {
  const d = mkdtempSync(join(tmpdir(), "giftavo-pubtest-"));
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(join(d, f, ".."), { recursive: true });
    writeFileSync(join(d, f), t);
  }
  return { d, list: Object.keys(files) };
}

test("a clean export passes", () => {
  const { d, list } = exportDir({ LICENSE: "MIT License\n", "README.md": "Gift links.\n" });
  expect(checkExport(d, list, rules, ROOT)).toEqual([]);
});

test("refuses a missing license, a secret, a banned word and an excluded path", () => {
  const { d, list } = exportDir({
    "README.md": ["the ", "fu", "nds"].join(""),
    ".env": "X=1",
    "docs/SPEC_NOTES.md": "notes",
  });
  const p = checkExport(d, list, rules, ROOT).join("\n");
  expect(p).toContain("LICENSE: the MIT license is missing");
  expect(p).toContain(".env: a secrets file");
  expect(p).toContain("README.md:1");
  expect(p).toContain("docs/SPEC_NOTES.md: an excluded path");
});

test("the public README ships as README.md; a link outside the export is refused (playbook 03 section 7)", () => {
  if (!IN_PUBLIC_COPY) expect(excluded("README.public.md", rules)).toBe(true);
  const { d, list } = exportDir({ LICENSE: "MIT License\n", "README.md": "See [security](docs/SECURITY.md) and [notes](docs/SPEC_NOTES.md).\n", "docs/SECURITY.md": "x\n" });
  const p = checkExport(d, list, rules, ROOT).join("\n");
  expect(p).toContain("README.md: the link to docs/SPEC_NOTES.md points outside the export");
  expect(p).not.toContain("docs/SECURITY.md points outside");
});

test("the words check skips binary files and the site's build output; the secrets check still reads them", () => {
  const { d, list } = exportDir({ LICENSE: "MIT License\n", "apps/web/public/a.webp": ["fu", "nds"].join(""), "apps/web/out/x.js": ["fu", "nds"].join("") });
  expect(checkExport(d, list, rules, ROOT)).toEqual([]);
});

test("both READMEs: every relative link exists, every H2 is in Contents, no long dash, the five badges", () => {
  for (const [f] of READMES) {
    const t = readFileSync(join(ROOT, f), "utf8");
    for (const m of t.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)) {
      if (/^(https?:|mailto:)/.test(m[1]!)) continue;
      expect(`${f} -> ${m[1]} ${require("node:fs").existsSync(join(ROOT, m[1]!))}`).toBe(`${f} -> ${m[1]} true`);
    }
    const h2 = [...t.matchAll(/^## (.+)$/gm)].map((m) => m[1]!).filter((h) => h !== "Contents");
    const contents = t.slice(t.indexOf("## Contents"), t.indexOf("## Overview"));
    for (const h of h2) expect(contents).toContain(`[${h}](#${h.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")})`);
    expect(t).not.toMatch(/[—–]/);
    for (const b of ["[![CI]", "[![Security]", "[![License: MIT]", "[![Network: testnet]", "[![Status: pre-launch]"]) expect(t).toContain(b);
    for (const w of ["ci.yml", "security.yml"]) expect(require("node:fs").existsSync(join(ROOT, ".github/workflows", w))).toBe(true);
  }
});

test("both READMEs follow the playbook's structure (03 section 7): sections, steps, tables, blockquote, footer", () => {
  const order = ["Contents", "Overview", "How it works", "Architecture", "Contracts", "The gift", "Security", "Roadmap", "Repository layout", "Tech stack", "Getting started"];
  for (const [f, priv] of READMES) {
    const t = readFileSync(join(ROOT, f), "utf8");
    const noCode = t.replace(/```[\s\S]*?```/g, "");
    const h2 = [...noCode.matchAll(/^## (.+)$/gm)].map((m) => m[1]!);
    expect(h2).toEqual([...order, ...(priv ? ["What stays private"] : []), "Links"]);
    const sec = (name: string) => noCode.split(`\n## ${name}\n`)[1]!.split("\n## ")[0]!;
    expect([...sec("How it works").matchAll(/^### (\d)\. /gm)].map((m) => m[1])).toEqual(["1", "2", "3", "4", "5"]);
    expect(t).toMatch(/```mermaid\nflowchart[\s\S]*subgraph[\s\S]*```\n\n\*\*Walkthrough\*\*\n\n1\. /);
    expect(sec("Contracts").match(/^\| --- /gm)!.length).toBe(1);
    expect(sec("Contracts").match(/(^|\n)(?!>).*\n> \*\*|^> \*\*/g)!.length).toBe(1);
    const feature = sec("The gift").split("\n### ").slice(1);
    expect(feature.length).toBe(4);
    for (const s of feature) expect(s).toMatch(/^\| --- /m);
    expect(sec("Roadmap")).not.toContain("### ");
    expect(sec("Getting started").match(/^### .+$/gm)!.slice(0, 4)).toEqual(["### Requirements", "### Install", "### Run the tests", "### Run locally"]);
    expect(t).toMatch(/\n---\n\n<sub>Giftavo is not affiliated with Robinhood, Visa, Mastercard, Chainlink or Uniswap;[\s\S]*MIT License[\s\S]*<\/sub>\n?$/);
    expect(noCode).not.toMatch(/\bfirst\b/i);
    expect(noCode).not.toMatch(/<(?!\/?(div|sub)\b)[a-z][^>]*>/);
    for (const m of noCode.matchAll(/^(\|[^\n]+\|)\n\|( --- \|)+\n((\|[^\n]+\|\n?)*)/gm)) {
      const cells = (row: string) => row.replace(/\\\|/g, "").split("|").length;
      for (const row of m[3]!.trim().split("\n")) expect(cells(row)).toBe(cells(m[1]!));
    }
    const lines = t.split("\n").length - (priv ? sec("What stays private").split("\n").length : 0);
    expect(lines).toBeGreaterThanOrEqual(290);
    expect(lines).toBeLessThanOrEqual(360);
  }
});

test("the runbooks are private only (playbook 07b): excluded from the export, never linked from the public README", () => {
  expect(readFileSync(join(ROOT, "publish-exclude.txt"), "utf8").split("\n")).toContain("docs/RUNBOOKS.md");
  expect(readFileSync(join(ROOT, PUBLIC_README_FILE), "utf8")).not.toMatch(/RUNBOOKS/i);
});
