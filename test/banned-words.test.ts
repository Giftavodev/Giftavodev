import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { DISCLOSURE, lintText, RULES, scan, type Allow } from "../tools/banned-words.ts";

const f = (...p: string[]) => p.join("");
const ids = (file: string, text: string, allows: Allow[] = []) => lintText(file, text, allows).map((h) => h.rule);

test("the repo is clean", () => {
  expect(scan(resolve(import.meta.dir, ".."))).toEqual([]);
});

test("each sample trips its rule", () => {
  const samples: [string, string][] = [
    [f("yi", "eld"), f("Get ", "yi", "eld")],
    [f("ea", "rn"), f("you ", "ea", "rn")],
    [f("fu", "nd"), f("the ", "fu", "nds")],
    [f("sa", "fe"), f("totally ", "sa", "fe")],
    [f("guaran", "tee"), f("guaran", "teed value")],
    [f("inst", "ant"), f("an ", "inst", "ant card")],
    [f("bro", "ker"), f("our ", "bro", "kerage")],
    [f("tool-", "3"), f("Built with ", "A", "I")],
    [f("tool-", "7"), f("Co-Auth", "ored-By: someone")],
    [f("unsafe-", "first"), f("the first stock gift ", "card")],
    [f("affil", "iation"), f("approved by ", "Visa")],
    [f("token-", "pays"), f("the token ", "pays you")],
    [f("loose-", "tagline"), f("Send a ", "sha", "re. They keep it or spend it.")],
  ];
  for (const [rule, text] of samples) expect(ids("x.md", text)).toContain(rule);
});

test("tool-name rule is case-sensitive for the two-letter word only", () => {
  expect(ids("x.md", "maintain the chain")).toEqual([]);
  expect(ids("x.md", "said")).toEqual([]);
});

test("the gift word is allowed only next to the disclosure sentence", () => {
  const line = f("Send a ", "sha", "re.");
  expect(ids("x.md", line)).toContain(f("sh", "are-word"));
  expect(ids("x.md", `${line}\nA Stock Token is a debt security that tracks the stock's price. ${DISCLOSURE}.`)).not.toContain(f("sh", "are-word"));
});

test("the loose tagline is refused even with the disclosure close by (N-020); the stricter line passes", () => {
  const disc = `A Stock Token is a debt security that tracks the stock's price. ${DISCLOSURE}.`;
  expect(ids("x.md", `${f("Send a ", "sha", "re. They keep it or spend it.")}\n${disc}`)).toContain(f("loose-", "tagline"));
  expect(ids("x.md", `Send a stock token. They keep it or spend it.\n${disc}`)).toEqual([]);
});

test("allows are scoped by path, extension and rule", () => {
  const text = f("function x() view ", "retu", "rns (uint256)");
  const allows: Allow[] = [{ path: "contracts/", ext: ".sol", rules: [f("retu", "rns")], reason: "keyword" }];
  expect(ids("contracts/src/A.sol", text, allows)).toEqual([]);
  expect(ids("contracts/src/A.ts", text, allows)).toContain(f("retu", "rns"));
  expect(ids("docs/A.sol", text, allows)).toContain(f("retu", "rns"));
});

test("rule ids are unique", () => {
  expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
});
