/** The public testnet record (playbook 07b section 2a, owner 2026-12-21): addresses only, nothing else. */
import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const D = join(resolve(import.meta.dir, ".."), "contracts/deployments");
const rec = JSON.parse(readFileSync(join(D, "46630-addresses.json"), "utf8")) as Record<string, unknown>;

test("every value is an address and every key a plain name", () => {
  expect(Object.keys(rec).length).toBeGreaterThan(30);
  for (const [k, v] of Object.entries(rec)) {
    expect(k).toMatch(/^[a-zA-Z][a-zA-Z0-9]*$/);
    expect(typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)).toBe(true);
  }
});

test("on the Mac, each address matches the full deployment record (skipped where the full record is not kept)", () => {
  const full = join(D, "46630.json");
  if (!existsSync(full)) return; // the public copy keeps only this record
  const core = JSON.parse(readFileSync(full, "utf8")) as Record<string, unknown> & { tickers: string[]; tokens: string[]; feeds: string[] };
  for (const [k, v] of Object.entries(core)) if (typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v)) expect(rec[k]).toBe(v);
  core.tickers.forEach((t, i) => {
    expect(rec[`token${t}`]).toBe(core.tokens[i]);
    expect(rec[`feed${t}`]).toBe(core.feeds[i]);
  });
  const g = JSON.parse(readFileSync(join(D, "46630-gftv.json"), "utf8"));
  const aa = JSON.parse(readFileSync(join(D, "46630-aa.json"), "utf8"));
  expect([rec.gftv, rec.gftvHolder, rec.entryPoint, rec.accountFactory, rec.paymaster]).toEqual([g.gftv, g.holder, aa.entryPoint, aa.accountFactory, aa.paymaster]);
});
