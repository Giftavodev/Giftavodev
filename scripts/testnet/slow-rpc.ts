/**
 * Local rehearsal only: an RPC relay on 127.0.0.1:9797 that holds every request for RPC_DELAY_MS (default 1200 ms,
 * about one call to the public 46630 RPC from this Mac on 2026-12-17) before passing it to the local chain on 9790.
 * The services then meet the same slow chain as on the live testnet, so a cycle that is too slow fails here first.
 * RPC_LIMIT_RPS (optional) also limits it like the public RPC: more than that many requests (batch items count) in one
 * second get "429 Too Many Requests", as the 46630 RPC answered 93 times in the run of 2026-12-17.
 *   bun scripts/testnet/slow-rpc.ts   (started by rehearse-local.sh when RPC_DELAY_MS is set)
 */
const DELAY = Number(process.env.RPC_DELAY_MS ?? "1200");
const LIMIT = Number(process.env.RPC_LIMIT_RPS ?? "0");
let windowAt = 0;
let used = 0;
let refused = 0;
// every 60 s: requests per method in that minute (batch items counted), to see what the services ask for
const perMethod = new Map<string, number>();
setInterval(() => {
  const all = [...perMethod.values()].reduce((x, y) => x + y, 0);
  if (!all) return;
  const top = [...perMethod.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12).map(([m, n]) => `${m} ${n}`).join(", ");
  const sec = Number(process.env.RPC_COUNT_S ?? "60");
  console.log(`last ${sec} s: ${all} requests (${(all / sec).toFixed(1)} a second): ${top}`);
  perMethod.clear();
}, Number(process.env.RPC_COUNT_S ?? "60") * 1000);
const TARGET = "http://127.0.0.1:9790";
Bun.serve({
  hostname: "127.0.0.1",
  port: 9797,
  idleTimeout: 120,
  async fetch(req) {
    const body = await req.text();
    try {
      const j = JSON.parse(body) as { method: string; params?: unknown[] } | { method: string; params?: unknown[] }[];
      for (const x of Array.isArray(j) ? j : [j]) {
        const sel = x.method === "eth_call" ? `eth_call:${String((x.params?.[0] as { data?: string })?.data ?? "").slice(0, 10)}` : x.method;
        perMethod.set(sel, (perMethod.get(sel) ?? 0) + 1);
      }
    } catch {
      /* not JSON */
    }
    if (LIMIT > 0) {
      const now = Date.now();
      if (now - windowAt >= 1000) (windowAt = now), (used = 0);
      used += body.startsWith("[") ? Math.max(1, (JSON.parse(body) as unknown[]).length) : 1;
      if (used > LIMIT) {
        if (++refused % 50 === 1) console.log(`429 answered ${refused} times so far`);
        return new Response("Too Many Requests", { status: 429 });
      }
    }
    await Bun.sleep(DELAY);
    const r = await fetch(TARGET, { method: "POST", headers: { "content-type": "application/json" }, body });
    return new Response(await r.text(), { status: r.status, headers: { "content-type": "application/json" } });
  },
});
console.log(`slow RPC relay on 127.0.0.1:9797 (${DELAY} ms per request${LIMIT ? `, 429 above ${LIMIT} a second` : ""}) to ${TARGET}`);
process.on("SIGTERM", () => (console.log(`429 answered ${refused} times in all`), process.exit(0)));
