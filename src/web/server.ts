/**
 * The web app's own server (FRONTEND-GAPS G14, owner decision N-028): the static export of apps/web, with the API on
 * the same site so the browser needs no CORS. On testnet it runs on the server at 127.0.0.1:5186 and is opened as
 * http://localhost:5186 through an SSH tunnel (a passkey needs a host name, not an IP address).
 *
 *   /trpc/*, /config, /health, /status  -> the API on 127.0.0.1:9787
 *   /bundler                            -> the self-hosted bundler, user-operation methods only, one call per request
 *   /g/<giftId>                         -> the dashboard page (the link secret stays after # in the browser)
 *   everything else                     -> a file of the export, or its 404 page
 *
 * The visitor's country header is always removed; on a test chain WEB_TEST_COUNTRY may set one (refused on mainnet,
 * where a real location source must set it, see deploy/prod/conf/nginx-giftavo.org.conf).
 */
import { Hono } from "hono";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";

export const BUNDLER_METHODS = new Set([
  "eth_chainId",
  "eth_supportedEntryPoints",
  "eth_estimateUserOperationGas",
  "eth_sendUserOperation",
  "eth_getUserOperationReceipt",
  "eth_getUserOperationByHash",
]);
const MAX_BODY = 64 * 1024;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png",
  ".webp": "image/webp", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2", ".glb": "model/gltf-binary",
  ".ktx2": "image/ktx2", ".wasm": "application/wasm", ".webmanifest": "application/manifest+json",
};

export type WebOptions = {
  network: "local" | "testnet" | "mainnet";
  outDir: string;
  api: string;
  bundler: string | null;
  geoHeader: string;
  testCountry?: string | null;
  /** A header the front proxy (nginx) sets from a real location source and overwrites on every request; its value goes
   *  to the API as the country. Unset: no country is passed (the API then refuses gifts: location unknown). */
  countryHeader?: string | null;
  /** /config when the API does not answer (the exit kit must start with the API off, Backend 4). */
  localConfig?: () => unknown;
};

export function webCountry(network: WebOptions["network"], v: string | undefined | null): string | null {
  if (!v) return null;
  if (network === "mainnet") throw new Error("WEB_TEST_COUNTRY is for the test chains only: on mainnet the location comes from a real source");
  if (!/^[A-Z]{2}$/.test(v)) throw new Error(`WEB_TEST_COUNTRY must be a two-letter country code (got ${v})`);
  return v;
}

export function webApp(o: WebOptions) {
  const root = resolve(o.outDir);
  const testCountry = webCountry(o.network, o.testCountry);
  const app = new Hono();
  const security = (h: Headers) => {
    h.set("x-content-type-options", "nosniff");
    h.set("referrer-policy", "no-referrer");
    // framing: CSP frame-ancestors only (x-frame-options beside it makes Firefox log a warning; browser check)
    h.delete("x-frame-options");
    // audit 2026-12-21: framing, base and plugin limits only; scripts, workers, WebGL and blobs stay as the boss's site
    // needs them (a script policy waits for a full browser check on all three engines)
    h.set("content-security-policy", "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
    h.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
    h.delete("server");
  };

  const toApi = async (req: Request, path: string) => {
    const url = new URL(req.url);
    const h = new Headers(req.headers);
    h.delete(o.geoHeader); // never the visitor's own claim about where they are
    h.delete("host");
    const trusted = o.countryHeader ? req.headers.get(o.countryHeader) : null;
    if (o.countryHeader) h.delete(o.countryHeader);
    const country = testCountry ?? (trusted && /^[A-Za-z]{2}$/.test(trusted) ? trusted.toUpperCase() : null);
    if (country) h.set(o.geoHeader, country);
    const r = await fetch(`${o.api}${path}${url.search}`, {
      method: req.method,
      headers: h,
      body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(),
      redirect: "manual",
    });
    const out = new Response(r.body, r);
    security(out.headers);
    return out;
  };
  app.all("/trpc/*", (c) => toApi(c.req.raw, new URL(c.req.url).pathname));
  for (const p of ["/health", "/status", "/status.json"]) app.get(p, (c) => toApi(c.req.raw, p));
  app.get("/config", async (c) => {
    try {
      const r = await toApi(c.req.raw, "/config");
      if (r.ok || !o.localConfig) return r;
    } catch (e) {
      if (!o.localConfig) throw e;
    }
    const h = new Headers({ "content-type": "application/json", "cache-control": "no-cache" });
    security(h);
    return new Response(JSON.stringify(o.localConfig()), { headers: h });
  });

  app.post("/bundler", async (c) => {
    if (!o.bundler) return c.json({ jsonrpc: "2.0", id: null, error: { code: -32601, message: "no bundler on this chain" } }, 404);
    const raw = await c.req.text();
    if (raw.length > MAX_BODY) return c.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "request too large" } }, 413);
    let body: { jsonrpc?: string; id?: unknown; method?: string; params?: unknown };
    try {
      body = JSON.parse(raw);
    } catch {
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } }, 400);
    }
    if (Array.isArray(body) || typeof body !== "object" || body === null) return c.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "one call per request" } }, 400);
    if (!body.method || !BUNDLER_METHODS.has(body.method)) return c.json({ jsonrpc: "2.0", id: body.id ?? null, error: { code: -32601, message: "method not offered here" } }, 403);
    const r = await fetch(o.bundler, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: body.id ?? 1, method: body.method, params: body.params ?? [] }) });
    return new Response(r.body, { status: r.status, headers: { "content-type": "application/json" } });
  });

  const file = (rel: string): string | null => {
    const p = normalize(join(root, rel));
    if (p !== root && !p.startsWith(root + sep)) return null;
    if (existsSync(p) && statSync(p).isFile()) return p;
    if (existsSync(join(p, "index.html"))) return join(p, "index.html");
    if (existsSync(`${p}.html`)) return `${p}.html`;
    return null;
  };
  const send = (p: string, status = 200) => {
    const h = new Headers({ "content-type": TYPES[extname(p)] ?? "application/octet-stream" });
    h.set("cache-control", p.includes(`${sep}_next${sep}static${sep}`) ? "public, max-age=31536000, immutable" : "no-cache");
    security(h);
    return new Response(readFileSync(p), { status, headers: h });
  };
  app.get("/g/*", () => {
    const p = file("dashboard/index.html");
    return p ? send(p) : new Response("not built", { status: 500 });
  });
  app.get("*", (c) => {
    let rel: string;
    try {
      rel = decodeURIComponent(new URL(c.req.url).pathname);
    } catch {
      return new Response("bad path", { status: 400 });
    }
    const p = file(rel);
    if (p) return send(p);
    const nf = file("404.html");
    return nf ? send(nf, 404) : new Response("not found", { status: 404 });
  });
  return app;
}
