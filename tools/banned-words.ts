#!/usr/bin/env bun
/**
 * Copy linter (Backend design law 9, milestone E2): fails the build if a banned word appears anywhere in the repo.
 * One full list everywhere: the shared list, the names of writing tools, and the spec's own "What not to say"
 * (Overview sections 4 and 13). Words are assembled from fragments so this file does not flag itself.
 *
 * Allowed uses are named in tools/banned-words.allow.json: a path prefix, the rule ids allowed there, and the reason.
 * That file is the only one not scanned (it names the rules it allows).
 *
 *   bun tools/banned-words.ts [root]
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const f = (...p: string[]) => p.join("");
const r = (src: string, flags = "i") => new RegExp(src, flags);

export type Rule = { id: string; re: RegExp; why: string; fileUnless?: RegExp };

/** The disclosure sentence that must travel with any use of the word for the gift (Overview 4, 14). */
export const DISCLOSURE = f("It is not a ", "sha", "re and carries no ", "sha", "reholder rights");

export const RULES: Rule[] = [
  // Shared list (playbook, release words check)
  { id: f("yi", "eld"), re: r(`\\b${f("yi", "eld")}(s|ed|ing)?\\b`), why: "pay-out wording" },
  { id: f("a", "py"), re: r(`\\b${f("a", "py")}\\b`), why: "pay-out wording" },
  { id: f("a", "pr"), re: r(`\\b${f("a", "pr")}\\b`), why: "pay-out wording" },
  { id: f("ea", "rn"), re: r(`\\b${f("ea", "rn")}(s|ed|ing|ings)?\\b`), why: "pay-out wording" },
  { id: f("ret", "urns"), re: r(`\\b${f("retu", "rns")}\\b`), why: "pay-out wording" },
  { id: f("pass", "ive-", "inc", "ome"), re: r(`\\b${f("pass", "ive")}\\s+${f("inc", "ome")}\\b`), why: "pay-out wording" },
  { id: f("guar", "antee"), re: r(`\\b${f("guaran", "tee")}(d|s)?\\b`), why: "promise wording (Overview 13)" },
  { id: f("risk", "-free"), re: r(`\\b${f("ris", "k")}[\\s-]*${f("fr", "ee")}\\b`), why: "promise wording" },
  { id: f("sa", "fe"), re: r(`\\b${f("sa", "fe")}(ly|ty)?\\b`), why: "promise wording (Overview 13)" },
  { id: f("investm", "ent-club"), re: r(`\\b${f("invest", "ment")}\\s+club\\b`), why: "not a club" },
  { id: f("fu", "nd"), re: r(`\\b${f("fu", "nd")}(s|ed|ing)?\\b`), why: "say money" },
  { id: f("ba", "nk"), re: r(`\\b${f("ba", "nk")}(s|ing)?\\b`), why: f("Giftavo is not a ba", "nk (Overview 13)") },
  { id: f("par", "tner"), re: r(`\\b${f("part", "ner")}(s|ship|ships|ed|ing)?\\b`), why: "endorsement wording" },
  { id: f("offi", "cial"), re: r(`\\b${f("offic", "ial")}(ly)?\\b`), why: "endorsement wording" },
  { id: f("le", "arn"), re: r(`\\b${f("lea", "rn")}(s|ed|ing)?\\b`), why: "playbook list" },
  { id: f("aud", "ited"), re: r(`\\b${f("audi", "ted")}\\b`), why: "say automated pre-audit grade" },
  { id: f("pro", "fit"), re: r(`\\b${f("prof", "it")}(s|able)?\\b`), why: "pay-out wording" },
  { id: f("perfo", "rmance"), re: r(`\\b${f("perfor", "mance")}\\b`), why: "pay-out wording" },
  { id: f("inc", "ome"), re: r(`\\b${f("inc", "ome")}\\b`), why: "pay-out wording" },
  { id: f("passke", "y-only"), re: r(`\\b${f("pass", "key")}[\\s-]${f("on", "ly")}\\b`), why: "your key means a passkey or a wallet" },
  // Names of writing tools and attribution lines (playbook 1.4)
  { id: f("too", "l-1"), re: r(`\\b${f("cla", "ude")}\\b`), why: "no tool names" },
  { id: f("too", "l-2"), re: r(`\\b${f("anthr", "opic")}\\b`), why: "no tool names" },
  { id: f("too", "l-3"), re: r(`\\b${f("A", "I")}\\b`, ""), why: "no tool names" },
  { id: f("too", "l-4"), re: r(`\\b${f("assis", "tant")}s?\\b`), why: "no tool names" },
  { id: f("too", "l-5"), re: r(`\\b${f("chat", "-?", "gpt")}\\b`), why: "no tool names" },
  { id: f("too", "l-6"), re: r(`\\b${f("ope", "n-?a", "i")}\\b`), why: "no tool names" },
  { id: f("too", "l-7"), re: r(f("co-auth", "ored-by")), why: "no attribution lines" },
  { id: f("too", "l-8"), re: r(f("gener", "ated\\s+with")), why: "no attribution lines" },
  // The spec's own "What not to say" (Overview 13) and unsafe wordings (Overview 4)
  { id: f("ga", "ins"), re: r(`\\b${f("ga", "ins")}\\b`), why: "no wording about price going up (Overview 13)" },
  { id: f("per-", "year"), re: r(`%\\s*(per|a)\\s+${f("ye", "ar")}|\\b${f("annu", "al")}(ly)?\\s+(%|percent|rate)`), why: "no percentages per year (Overview 13)" },
  { id: f("sh", "are-word"), re: r(`\\b${f("sha", "re")}(s|holders?)?\\b|\\bown a piece of the company\\b`), why: "only with the disclosure sentence close by (Overview 4, 13)", fileUnless: new RegExp(DISCLOSURE.replace(/ /g, "\\s+"), "i") },
  { id: f("loose-", "tagline"), re: r(`\\bsend\\s+a\\s+${f("sha", "re")}\\b`), why: "the tagline is \"Send a stock token. They keep it or spend it.\" (N-020)" },
  { id: f("no-l", "imits"), re: r(`\\bno\\s+${f("lim", "its")}\\b`), why: "the card has programme limits (Overview 13)" },
  { id: f("anonymo", "us-card"), re: r(`\\b${f("anony", "mous")}\\s+card\\b`), why: "the card needs a name (Overview 13)" },
  { id: f("untra", "ceable"), re: r(`\\b${f("untrace", "able")}\\b`), why: "Overview 13" },
  { id: f("ins", "tant"), re: r(`\\b${f("inst", "ant")}(ly)?\\b`), why: "say usually about a minute, once test orders show it (Overview 13)" },
  { id: f("ins", "ured"), re: r(`\\b${f("insu", "red")}\\b`), why: "Overview 13" },
  { id: f("prot", "ected"), re: r(`\\b${f("prote", "cted")}\\b`), why: "Overview 13" },
  { id: f("bro", "ker"), re: r(`\\b${f("bro", "ker")}(s|age)?\\b`), why: f("Giftavo is not a bro", "ker (Overview 13)") },
  { id: f("held-at", "-giftavo"), re: r(`\\b(account|${f("bal", "ance")})\\s+at\\s+giftavo\\b`), why: "Giftavo holds nothing for anyone (Overview 13)" },
  { id: f("token", "-pays"), re: r(`\\b(the\\s+)?(token|gftv)\\s+${f("pa", "ys")}\\b`), why: "$GFTV is access, discount and burn (Overview 13)" },
  { id: f("unsafe", "-first"), re: r(`\\bfirst\\s+(stock\\s+gift\\s+card|on-?chain\\s+gift|crypto\\s+gift\\s+link)\\b`), why: "unsafe wording (Overview 4)" },
  { id: f("unsaf", "e-back"), re: r(`\\bstock\\s+gift\\s+card\\s+is\\s+back\\b`), why: "unsafe wording (Overview 4)" },
  { id: f("unsaf", "e-real"), re: r(`\\bgift\\s+real\\s+${f("sha", "res")}\\b|\\bbecomes?\\s+a\\s+${f("sha", "reholder")}\\b`), why: "unsafe wording (Overview 4)" },
  { id: f("unsaf", "e-cash"), re: r(`\\bredeem\\s+for\\s+cash\\b`), why: "unsafe wording (Overview 4)" },
  { id: f("unsafe-e", "verywhere"), re: r(`\\bworks\\s+everywhere\\b`), why: "unsafe wording (Overview 4)" },
  { id: f("affil", "iation"), re: r(`\\b(backed|approved|endorsed|sponsored|supported)\\s+by\\s+(robinhood|visa|mastercard|chainlink|uniswap)\\b|\\bin\\s+${f("part", "nership")}\\s+with\\b`), why: "no affiliation wording (Overview 4, 13)" },
];

export type Allow = { path: string; rules: string[]; reason: string; ext?: string };
export const ALLOW_FILE = "tools/banned-words.allow.json";

const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "out", "out-mainnet", "out-v3", "out-v4", "out-permit2", "out-aa06", "cache", "artifacts", "dist", "broadcast"]);
/** Third-party code, not ours to word: Foundry libraries. */
const SKIP_PATHS = new Set(["contracts/lib"]);
const EXT = /\.(ts|tsx|js|mjs|sol|md|json|toml|ya?ml|sql|html|css|txt|sh)$|\.env\.example$|^LICENSE$/;
const SKIP_FILES = new Set(["bun.lock", "package-lock.json"]);

export type Hit = { file: string; line: number; rule: string; why: string; text: string };

export function allowed(file: string, rule: string, allows: Allow[]): boolean {
  return allows.some((a) => file.startsWith(a.path) && (!a.ext || file.endsWith(a.ext)) && a.rules.includes(rule));
}

/** Hits in one text. `file` is the repo-relative path, used for the allow list. */
export function lintText(file: string, text: string, allows: Allow[] = []): Hit[] {
  const hits: Hit[] = [];
  const lines = text.split("\n");
  for (const rule of RULES) {
    if (rule.fileUnless?.test(text)) continue;
    if (allowed(file, rule.id, allows)) continue;
    lines.forEach((line, i) => {
      if (rule.re.test(line)) hits.push({ file, line: i + 1, rule: rule.id, why: rule.why, text: line.trim().slice(0, 120) });
    });
  }
  return hits;
}

export function loadAllows(root: string): Allow[] {
  try {
    return JSON.parse(readFileSync(join(root, ALLOW_FILE), "utf8")) as Allow[];
  } catch {
    return [];
  }
}

export function scan(root: string, allows = loadAllows(root)): Hit[] {
  const hits: Hit[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) {
        if (!SKIP_DIRS.has(name) && !SKIP_PATHS.has(relative(root, p))) walk(p);
        continue;
      }
      const rel = relative(root, p);
      if (!EXT.test(name) || SKIP_FILES.has(name) || rel === ALLOW_FILE) continue;
      hits.push(...lintText(rel, readFileSync(p, "utf8"), allows));
    }
  };
  walk(root);
  return hits;
}

if (import.meta.main) {
  const root = resolve(process.argv[2] ?? join(import.meta.dir, ".."));
  const hits = scan(root);
  for (const h of hits) console.error(`${h.file}:${h.line}  [${h.rule}] ${h.why}  ${h.text}`);
  if (hits.length) {
    console.error(`banned-words: ${hits.length} hit(s)`);
    process.exit(1);
  }
  console.log("banned-words: clean");
}
