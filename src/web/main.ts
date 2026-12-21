/** Starts the web app's server (src/web/server.ts) on 127.0.0.1:5186. No keys, no database. */
import { join } from "node:path";
import { network, settings, ROOT, PORTS } from "../lib/config.ts";
import { logger } from "../lib/log.ts";
import { webApp } from "./server.ts";
import { API_IDLE_TIMEOUT_S, webConfig } from "../api/server.ts";
import { checkSite } from "./site-check.ts";
import { existsSync, readFileSync } from "node:fs";

const log = logger("web");
const s = settings();
const outDir = process.env.WEB_OUT_DIR || join(ROOT, "apps", "web", "out");
const port = Number(process.env.WEB_PORT || PORTS.web);
// launch-day rule (N-032): on mainnet the site must read 100% mainnet. Any testnet wording, chain id, host or address
// and the server does not start, so the install's health check fails and the install rolls back by itself.
if (network() === "mainnet") {
  const list = join(ROOT, "packages/config/testnet-addresses.json");
  const addrs = existsSync(list) ? (JSON.parse(readFileSync(list, "utf8")).addresses as string[]) : [];
  if (addrs.length === 0) throw new Error("packages/config/testnet-addresses.json is missing: the mainnet site cannot be checked, not served");
  const hits = checkSite(outDir, addrs);
  if (hits.length) {
    for (const h of hits.slice(0, 20)) log.error("not a mainnet site", h);
    throw new Error(`the site in ${outDir} is not a mainnet site (${hits.length} testnet hits): build it with GIFTAVO_SITE=mainnet`);
  }
  log.info("site check passed: a mainnet site", { outDir });
}
const app = webApp({
  network: network(),
  outDir,
  api: `http://127.0.0.1:${s.apiPort}`,
  bundler: s.aa?.bundlerUrl ?? null,
  geoHeader: s.geoHeader,
  testCountry: process.env.WEB_TEST_COUNTRY || null,
  countryHeader: process.env.WEB_COUNTRY_HEADER || null,
  localConfig: () => webConfig(s),
});
// the same idle time as the API it forwards to (audit 2026-12-21: at Bun's 10 s default a slow /status build behind it
// made the web process close nginx's connection, a 502)
Bun.serve({ hostname: "127.0.0.1", port, idleTimeout: API_IDLE_TIMEOUT_S, fetch: app.fetch });
log.info("web app listening", { port, outDir, network: s.network });
