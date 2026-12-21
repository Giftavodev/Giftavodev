/** The web app's server (G14): same-site API, bundler allowlist, gift links to the dashboard, no path escapes. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webApp, webCountry } from "../../src/web/server.ts";

let out: string;
let api: ReturnType<typeof Bun.serve>;
let bundler: ReturnType<typeof Bun.serve>;
const seen: { path: string; country: string | null; body: string }[] = [];
const bundled: string[] = [];

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "web-"));
  mkdirSync(join(out, "dashboard"));
  writeFileSync(join(out, "index.html"), "home");
  writeFileSync(join(out, "dashboard", "index.html"), "dashboard");
  writeFileSync(join(out, "404.html"), "nope");
  writeFileSync(join(tmpdir(), "outside.txt"), "secret-outside");
  api = Bun.serve({ port: 0, fetch: async (r) => { seen.push({ path: new URL(r.url).pathname + new URL(r.url).search, country: r.headers.get("cf-ipcountry"), body: await r.text() }); return Response.json({ ok: true }); } });
  bundler = Bun.serve({ port: 0, fetch: async (r) => { const b = await r.json() as { method: string }; bundled.push(b.method); return Response.json({ jsonrpc: "2.0", id: 1, result: "0x1" }); } });
});
afterAll(() => { api.stop(true); bundler.stop(true); });

const app = (country: string | null = null) => webApp({ network: "testnet", outDir: out, api: `http://127.0.0.1:${api.port}`, bundler: `http://127.0.0.1:${bundler.port}`, geoHeader: "cf-ipcountry", testCountry: country });

describe("web server", () => {
  test("pages, the gift link path and the 404 page", async () => {
    const a = app();
    expect(await (await a.request("/")).text()).toBe("home");
    expect(await (await a.request("/dashboard/")).text()).toBe("dashboard");
    expect(await (await a.request("/g/42")).text()).toBe("dashboard");
    const nf = await a.request("/nothing-here");
    expect([nf.status, await nf.text()]).toEqual([404, "nope"]);
    expect((await a.request("/")).headers.get("referrer-policy")).toBe("no-referrer");
    const csp = (await a.request("/g/42")).headers.get("content-security-policy") ?? "";
    expect(csp).toContain("frame-ancestors 'self'"); // the claim page cannot be framed by another site
    expect((await a.request("/g/42")).headers.get("x-frame-options")).toBeNull(); // replaced by frame-ancestors
    expect(csp).not.toContain("script-src"); // the 3D site's scripts, workers and blobs are not limited here
    expect((await a.request("/")).headers.get("permissions-policy")).toContain("camera=()");
  });
  test("no path leaves the export folder", async () => {
    for (const p of ["/../outside.txt", "/%2e%2e/outside.txt", "/dashboard/../../outside.txt"]) {
      expect(await (await app().request(p)).text()).not.toContain("secret-outside");
    }
  });
  test("the API on the same site; the visitor's country header is dropped, the test country set", async () => {
    seen.length = 0;
    await app().request("/trpc/catalog.tokens?input=1", { headers: { "cf-ipcountry": "US" } });
    await app("DE").request("/trpc/gift.prepare", { method: "POST", body: "{\"a\":1}", headers: { "cf-ipcountry": "US" } });
    await app().request("/config");
    expect(seen).toEqual([
      { path: "/trpc/catalog.tokens?input=1", country: null, body: "" },
      { path: "/trpc/gift.prepare", country: "DE", body: "{\"a\":1}" },
      { path: "/config", country: null, body: "" },
    ]);
  });
  test("a trusted country header from the front proxy is passed on; the visitor's own is not", async () => {
    seen.length = 0;
    const a = webApp({ network: "mainnet", outDir: out, api: `http://127.0.0.1:${api.port}`, bundler: null, geoHeader: "cf-ipcountry", countryHeader: "x-giftavo-country" });
    await a.request("/trpc/x", { headers: { "x-giftavo-country": "de", "cf-ipcountry": "US" } });
    await a.request("/trpc/x", { headers: { "cf-ipcountry": "US" } });
    await a.request("/trpc/x", { headers: { "x-giftavo-country": "nope" } });
    expect(seen.map((x) => x.country)).toEqual(["DE", null, null]);
  });
  test("the bundler: user-operation methods only, one call per request", async () => {
    bundled.length = 0;
    const call = (body: unknown) => app().request("/bundler", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } });
    expect((await call({ jsonrpc: "2.0", id: 1, method: "eth_sendUserOperation", params: [] })).status).toBe(200);
    expect((await call({ jsonrpc: "2.0", id: 1, method: "debug_bundler_clearState", params: [] })).status).toBe(403);
    expect((await call([{ jsonrpc: "2.0", id: 1, method: "eth_chainId" }])).status).toBe(400);
    expect(bundled).toEqual(["eth_sendUserOperation"]);
  });
  test("/config: the API's answer, or the local copy when the API is down", async () => {
    expect(await (await app().request("/config")).json()).toEqual({ ok: true });
    const down = webApp({ network: "testnet", outDir: out, api: "http://127.0.0.1:1", bundler: null, geoHeader: "cf-ipcountry", localConfig: () => ({ chainId: 46630 }) });
    expect(await (await down.request("/config")).json()).toEqual({ chainId: 46630 });
  });
  test("a test country is refused on mainnet and must be two letters", () => {
    expect(() => webCountry("mainnet", "DE")).toThrow("test chains only");
    expect(() => webCountry("testnet", "Germany")).toThrow("two-letter");
    expect(webCountry("mainnet", null)).toBeNull();
    expect(webCountry("testnet", "DE")).toBe("DE");
  });
});
