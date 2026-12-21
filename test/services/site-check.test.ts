import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkSite } from "../../src/web/site-check.ts";

const site = (files: Record<string, string>) => {
  const d = mkdtempSync(join(tmpdir(), "site-"));
  for (const [p, c] of Object.entries(files)) {
    mkdirSync(join(d, p, ".."), { recursive: true });
    writeFileSync(join(d, p), c);
  }
  return d;
};
const ADDR = "0x1234567890abcdef1234567890abcdef12345678";

describe("mainnet site check (launch-day rule, N-032)", () => {
  test("a clean mainnet site passes, code named test included", () => {
    const d = site({
      "index.html": "<p>Stock Token gifts by link</p>",
      "_next/a.js": 'if(/^\\d+$/.test(x))y();class L{test(e){return 1}};var s="Install a browser wallet";',
      "books.json": '{"t":"When can an order be retried?"}',
    });
    expect(checkSite(d, [ADDR])).toEqual([]);
  });
  test("the testnet line, words, chain id, hosts and addresses are caught", () => {
    const d = site({
      "index.html": '<p role="note">Testnet: no real money</p>',
      "a/page.txt": "get test money from the faucet",
      "_next/b.js": 'var m="mock feed",h="https://explorer.testnet.chain.robinhood.com",c=46630,x="0xB626",a="' + ADDR.toUpperCase().replace("0X", "0x") + '",t="a test chain";',
      "s.css": ".gf-testnet{left:50%}",
    });
    const rules = new Set(checkSite(d, [ADDR]).map((h) => h.rule));
    for (const r of ["testnet", "test", "faucet", "mock", "testnet host", "testnet chain id", "testnet chain id (hex)", "testnet address"]) expect(rules.has(r)).toBe(true);
  });
  test("other numbers and addresses are not mistaken", () => {
    const d = site({ "_next/c.js": 'var n=466300,m=146630,a="0x000000000022D473030F116dDEE9F6B43aC78BA3";' });
    expect(checkSite(d, [ADDR])).toEqual([]);
  });
});
