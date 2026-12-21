/**
 * The HTTP server on 127.0.0.1:9787 (Backend 7): /trpc (the API), /webhooks/supplier (authenticated, refused on
 * replay), /status (the public status page, E2), /health, and /internal/keeper/* for the keepers' fresh permits
 * (bearer token KEEPER_API_TOKEN; a permit there only allows a call anyone may make).
 */
import { DISCLOSURE, TAGLINE } from "../../packages/config/brand.ts";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { trpcServer } from "@hono/trpc-server";
import { timingSafeEqual } from "node:crypto";
import { getAddress } from "viem";
import { appRouter, ser, type Services } from "./router.ts";
import { PolicyRefused } from "../services/policy-svc.ts";
import { chainNow } from "../lib/chain.ts";
import { MONITORING } from "../../packages/config/limits.ts";
import { logger } from "../lib/log.ts";
import { MAINNET, TESTNET } from "../../packages/config/chains.ts";
import type { Settings } from "../lib/config.ts";

const log = logger("api");

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The public status page is built at most once every STATUS_CACHE_MS for everyone (audit 2026-12-21: each request read
 * the chain and called the card supplier); requests that arrive together wait for the same build.
 */
export const STATUS_CACHE_MS = 15_000;
let statusCache: { at: number; svc: Services; p: ReturnType<typeof statusData> } | null = null;
export function statusDataCached(svc: Services): ReturnType<typeof statusData> {
  if (statusCache && statusCache.svc === svc && Date.now() - statusCache.at < STATUS_CACHE_MS) return statusCache.p;
  const p = statusData(svc);
  const entry = { at: Date.now(), svc, p };
  statusCache = entry;
  p.catch(() => {
    if (statusCache === entry) statusCache = null;
  });
  return p;
}

export async function statusData(svc: Services) {
  const ctx = svc.ctx;
  const head = await ctx.chain.pub.getBlockNumber().catch(() => null);
  const now = head ? Number(await chainNow(ctx.chain)) : null;
  const indexed = await ctx.redis.get(`${ctx.kp}indexer:cursor`);
  const beats: Record<string, string> = {};
  for (const n of ["indexer", "price-svc", "notifier", "claim-relayer", "keeper-a", "keeper-b"]) {
    const v = await ctx.redis.get(`${ctx.kp}hb:${n}`);
    const age = v ? (Date.now() - Number(v)) / 1000 : null;
    beats[n] = age === null ? "no heartbeat yet" : age > MONITORING.keeperHeartbeatMissS ? `late (${Math.round(age / 60)} min)` : "ok";
  }
  const tokens = [];
  // one shared read and the tokens together: the health check asks for this page every minute (server measurement
  // 2026-12-20: about 67 RPC requests a call when each token was read on its own)
  const views = await svc.price.views().catch(() => svc.price.tokens.map(() => null));
  for (const [i, t] of svc.price.tokens.entries()) {
    const v = views[i] ?? null;
    tokens.push({ ticker: svc.price.tickerOf(t), status: v?.status ?? "unknown", regime: v?.label ?? "price unavailable", reason: v?.reason ?? null, buy: v?.buy ?? false, sell: v?.sell ?? false });
  }
  // Spend off (N-019): the status page names no card supplier at all
  const supplier = !ctx.s.cardSpend ? "off" : await ctx.supplier.float().then(() => "reachable").catch(() => "not reachable");
  return { network: ctx.s.network, chainId: ctx.s.chainId, head, chainTime: now ? new Date(now * 1000).toISOString() : null, indexedTo: indexed, services: beats, tokens, cardSupplier: supplier, sponsorship: svc.sponsor ? "on" : "off" };
}

function statusHtml(d: Awaited<ReturnType<typeof statusData>>) {
  const rows = d.tokens.map((t) => `<tr><td>${esc(t.ticker)}</td><td>${esc(t.regime)}</td><td>${t.buy ? "yes" : "no"}</td><td>${t.sell ? "yes" : "no"}</td><td>${esc(t.reason ?? "")}</td></tr>`).join("");
  const svcRows = Object.entries(d.services).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Giftavo status</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:760px;margin:2rem auto;padding:0 1rem;color:#1d1d1f}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border-bottom:1px solid #ddd;padding:.4rem;text-align:left}h1{font-size:1.4rem}.note{color:#555}</style></head><body>
<h1>Giftavo status</h1>
<p class="note">Chain ${esc(String(d.chainId))} (${esc(d.network)}), block ${esc(String(d.head ?? "unreachable"))}, chain time ${esc(d.chainTime ?? "-")}.</p>
<p>Claiming as stock, cancelling and refunds never depend on these services: they work straight on the contracts.</p>
<h2>Prices</h2><table><tr><th>Stock</th><th>Price state</th><th>Buy</th><th>Sell</th><th>Why</th></tr>${rows}</table>
<p class="note">LIVE: the market is open and the price is fresh. HELD: the last price, while the market is closed. PAUSED or STALE: buying and selling stop; keeping the stock still works.</p>
<h2>Services</h2><table><tr><th>Service</th><th>State</th></tr>${svcRows}${d.cardSupplier === "off" ? "" : `<tr><td>card supplier</td><td>${esc(d.cardSupplier)}</td></tr>`}<tr><td>gas sponsorship</td><td>${esc(d.sponsorship)}</td></tr></table>
<p class="note">${esc(TAGLINE)} ${esc(DISCLOSURE)}</p>
<p class="note">Not affiliated with Robinhood, Visa, Mastercard, Chainlink or Uniswap.</p></body></html>`;
}

/**
 * Seconds an API request may stay open. Bun closes a quiet request after 10 s by default, shorter than a claim that
 * waits for its transaction or a prepare that reads a slow public RPC; the client then sees ECONNRESET. 255 is Bun's top.
 */
export const API_IDLE_TIMEOUT_S = 120;

/** Everything public the web app needs to start (N-026): chain, public RPC, contracts, accounts, the phase switch.
 *  Never a private RPC or a key. `spend` stays for older callers: Spend is open only with CARD_SPEND and the phase. */
export function webConfig(s: Settings) {
  const d = s.deployment;
  return {
    network: s.network,
    chainId: s.chainId,
    origin: s.publicOrigin,
    passkeyRpId: s.passkeyRpId,
    spend: s.cardSpend && s.phase.spend,
    phase: { ...s.phase, spend: s.cardSpend && s.phase.spend, split: s.cardSpend && s.phase.split },
    rpc: s.network === "mainnet" ? MAINNET.rpc : s.network === "testnet" ? TESTNET.rpc : s.rpc,
    contracts: {
      escrow: d.escrow, usdg: d.usdg, permit2: d.permit2, registry: d.registry, group: d.group, recurring: d.recurring,
      redeemer: d.redeemer, fees: d.fees, router: d.router, tokens: d.tokens, tickers: d.tickers, indexFromBlock: d.indexFromBlock,
    },
    aa: s.aa ? { entryPoint: s.aa.entryPoint, accountFactory: s.aa.accountFactory, paymaster: s.aa.paymaster, bundler: s.aa.bundlerUrl ? "/bundler" : null } : null,
  };
}

export function createApp(svc: Services, o: { keeperToken?: string } = {}) {
  const app = new Hono();
  // CORS: only the public origin (GIFTAVO_DOMAIN); no credentials; other origins get no CORS headers
  app.use("/trpc/*", cors({ origin: (o) => (svc.ctx.s.corsOrigins.includes(o) ? o : null), allowMethods: ["GET", "POST"], allowHeaders: ["content-type", "x-device-id"], maxAge: 600 }));
  app.use("/config", cors({ origin: (o) => (svc.ctx.s.corsOrigins.includes(o) ? o : null), allowMethods: ["GET"] }));
  app.use(
    "/trpc/*",
    trpcServer({
      router: appRouter,
      createContext: (_opts, c) => ({ svc, country: c.req.header(svc.ctx.s.geoHeader) ?? null, device: c.req.header("x-device-id") ?? null }),
      onError: ({ error, path }) => {
        if (error.code === "INTERNAL_SERVER_ERROR") log.error("procedure failed", { path, err: error.cause ?? error });
      },
    }),
  );
  app.post("/webhooks/supplier", async (c) => {
    const body = await c.req.text();
    const r = await svc.card.webhook(body, c.req.raw.headers);
    return c.json({ result: r.result }, r.status as 200);
  });
  app.get("/health", (c) => c.json({ ok: true }));
  // what the web app needs to start: the chain, the public origin, the passkey domain, and whether Spend is offered
  app.get("/config", (c) => c.json(webConfig(svc.ctx.s)));
  app.get("/status", async (c) => c.html(statusHtml(await statusDataCached(svc))));
  app.get("/status.json", async (c) => c.json(ser(await statusDataCached(svc)) as object));

  const authed = (h: string | undefined) => {
    const want = o.keeperToken ?? process.env.KEEPER_API_TOKEN;
    if (!want || !h?.startsWith("Bearer ")) return false;
    const got = Buffer.from(h.slice(7));
    const w = Buffer.from(want);
    return got.length === w.length && timingSafeEqual(got, w);
  };
  app.post("/internal/keeper/plan-run-permit", async (c) => {
    if (!authed(c.req.header("authorization"))) return c.json({ error: "unauthorised" }, 401);
    const q = await c.req.json<{ sender: string; planId: string; period: string; usdgPerPeriod: string; guardRequired: boolean }>();
    try {
      const r = await svc.policy.planRunPermit({ sender: getAddress(q.sender), planId: BigInt(q.planId), period: BigInt(q.period), usdgPerPeriod: BigInt(q.usdgPerPeriod), guardRequired: q.guardRequired });
      return c.json(ser(r) as object);
    } catch (e) {
      // a policy refusal (velocity, screening) is an answer, not a server fault: the keeper logs the reason
      if (e instanceof PolicyRefused) return c.json({ error: e.message }, 422);
      throw e;
    }
  });
  app.post("/internal/keeper/order-permit", async (c) => {
    if (!authed(c.req.header("authorization"))) return c.json({ error: "unauthorised" }, 401);
    const q = await c.req.json<{ queueId: string }>();
    return c.json(ser(await svc.card.freshPermitForQueue(BigInt(q.queueId))) as object);
  });
  return app;
}
