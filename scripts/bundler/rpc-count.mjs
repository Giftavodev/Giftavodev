// Loaded before Alto (scripts/bundler/alto.ts): counts the JSON-RPC requests Alto sends, per method, and prints one
// line every GIFTAVO_RPC_USAGE_S seconds (default 600), the same line as src/lib/rpc.ts. Counting only: every request
// goes out unchanged. The line names methods and counts, never the URL (it holds a key).
const usage = new Map();
let since = Date.now();
const methods = (body) => {
  if (typeof body !== "string") return [];
  try {
    const j = JSON.parse(body);
    return (Array.isArray(j) ? j : [j]).map((x) => String(x?.method ?? "?"));
  } catch {
    return [];
  }
};
const line = () => {
  const total = [...usage.values()].reduce((a, b) => a + b, 0);
  if (!total) return null;
  const s = Math.max(1, (Date.now() - since) / 1000);
  const top = [...usage.entries()].sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(", ");
  return `rpc usage: bundler (Alto): ${total} requests in ${Math.round(s)} s (${Math.round((total * 3600) / s)} an hour): ${top}`;
};
const orig = globalThis.fetch;
globalThis.fetch = function (input, init) {
  try {
    const u = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (u.hostname !== "127.0.0.1" && u.hostname !== "localhost") for (const m of methods(init?.body)) usage.set(m, (usage.get(m) ?? 0) + 1);
  } catch {
    /* counting never blocks a request */
  }
  return orig.apply(this, arguments);
};
const every = Number(process.env.GIFTAVO_RPC_USAGE_S) > 0 ? Number(process.env.GIFTAVO_RPC_USAGE_S) : 600;
setInterval(() => {
  const l = line();
  if (l) console.error(l);
  usage.clear();
  since = Date.now();
}, every * 1000).unref();
process.once("exit", () => {
  const l = line();
  if (l) console.error(l);
});
