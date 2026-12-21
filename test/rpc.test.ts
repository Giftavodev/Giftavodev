/** src/lib/rpc.ts: the request budget, patient retries on HTTP 429, the private-RPC fallback and its redaction. */
import { afterAll, describe, expect, test } from "bun:test";
import { createPublicClient } from "viem";
import { countRpc, limitedFetch, methodsIn, redactRpc, rpcTransport, rpcUsageLine } from "../src/lib/rpc.ts";
import { redact } from "../src/lib/log.ts";

let hits = 0;
let refuse = 0; // the next N requests get 429
const server = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  async fetch(req) {
    hits++;
    if (refuse > 0) {
      refuse--;
      return new Response("Too Many Requests", { status: 429, headers: { "retry-after": "0.2" } });
    }
    const body = (await req.json()) as { id: number } | { id: number }[];
    const one = (b: { id: number }) => ({ jsonrpc: "2.0", id: b.id, result: "0xb626" });
    return Response.json(Array.isArray(body) ? body.map(one) : one(body));
  },
});
const URL_ = `http://127.0.0.1:${server.port}/`;
afterAll(() => server.stop(true));

describe("rpc", () => {
  test("usage counting: methods per request (a batch counts each item), one line with the hourly rate, no URL", () => {
    expect(methodsIn(JSON.stringify({ method: "eth_call" }))).toEqual(["eth_call"]);
    expect(methodsIn(JSON.stringify([{ method: "eth_getLogs" }, { method: "eth_call" }]))).toEqual(["eth_getLogs", "eth_call"]);
    countRpc(JSON.stringify([{ method: "eth_getLogs" }, { method: "eth_getLogs" }, { method: "eth_call" }]));
    const l = rpcUsageLine()!;
    expect(l).toMatch(/^rpc usage: .+: \d+ requests in \d+ s \(\d+ an hour, \d+ of them to the private RPC\): eth_getLogs \d+/);
    expect(l).not.toContain("http");
    countRpc(JSON.stringify({ method: "eth_getLogs" }), false);
    expect(rpcUsageLine()!).toMatch(/of them to the private RPC\): .*public eth_getLogs 1/);
  });
  test("a 429 is waited out and retried, not returned", async () => {
    hits = 0;
    refuse = 2;
    const f = limitedFetch(URL_, false);
    const r = await f(URL_, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId" }) });
    expect(r.status).toBe(200);
    expect(hits).toBe(3);
  });

  test("the budget holds requests to the set rate (batch items count)", async () => {
    process.env.GIFTAVO_RPC_RPS = "10";
    const url = `http://127.0.0.1:${server.port}/budget`;
    const f = limitedFetch(url, false);
    const t0 = Date.now();
    // 10 fit at once, the next 10 (a batch of 10) wait about a second
    await f(url, { method: "POST", body: JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "eth_chainId" }))) });
    await f(url, { method: "POST", body: JSON.stringify(Array.from({ length: 10 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "eth_chainId" }))) });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(900);
    delete process.env.GIFTAVO_RPC_RPS;
  });

  test("with a private RPC: log queries and the head public first (testnet: every read), the rest private first", async () => {
    const seen: Record<string, string[]> = { priv: [], pub: [] };
    const mk = (k: "priv" | "pub") =>
      Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        async fetch(req) {
          const b = (await req.json()) as { id: number; method: string };
          seen[k]!.push(b.method);
          return Response.json({ jsonrpc: "2.0", id: b.id, result: b.method === "eth_getLogs" ? [] : "0xb626" });
        },
      });
    const priv = mk("priv"), pub = mk("pub");
    process.env.GIFTAVO_RPC_46630 = `http://127.0.0.1:${priv.port}/v2/private-key-for-the-test-0123456789`;
    process.env.GIFTAVO_RPC_4663 = process.env.GIFTAVO_RPC_46630;
    const keep = process.env.GIFTAVO_RPC;
    delete process.env.GIFTAVO_RPC;
    try {
      const c = createPublicClient({ transport: rpcTransport(`http://127.0.0.1:${pub.port}`, 4663) });
      expect(await c.getChainId()).toBe(46630); // the stand-in answers 0xb626 to everything
      const logs = await c.getLogs({ fromBlock: 1n, toBlock: 2n });
      expect(logs).toEqual([]);
      await c.request({ method: "eth_blockNumber" });
      expect(seen).toEqual({ priv: ["eth_chainId"], pub: ["eth_getLogs", "eth_blockNumber"] });
      // testnet 46630 (owner decision): every read public first, a transaction private first
      seen.priv = [];
      seen.pub = [];
      const t = createPublicClient({ transport: rpcTransport(`http://127.0.0.1:${pub.port}`, 46630) });
      await t.getChainId();
      await t.request({ method: "eth_call", params: [{ to: "0x0000000000000000000000000000000000000001", data: "0x" }, "latest"] } as never);
      await t.request({ method: "eth_sendRawTransaction", params: ["0x00"] } as never);
      expect(seen).toEqual({ priv: ["eth_sendRawTransaction"], pub: ["eth_chainId", "eth_call"] });
    } finally {
      delete process.env.GIFTAVO_RPC_46630;
      delete process.env.GIFTAVO_RPC_4663;
      if (keep) process.env.GIFTAVO_RPC = keep;
      priv.stop(true);
      pub.stop(true);
    }
  });
  test("a private RPC goes first and the public one is the fallback", async () => {
    process.env.GIFTAVO_RPC_46630 = "http://127.0.0.1:9/v2/private-key-for-the-test-0123456789";
    const keep = process.env.GIFTAVO_RPC;
    delete process.env.GIFTAVO_RPC;
    const c = createPublicClient({ transport: rpcTransport(URL_, 46630) });
    expect(await c.getChainId()).toBe(46630); // the private one is unreachable: answered by the fallback
    delete process.env.GIFTAVO_RPC_46630;
    if (keep) process.env.GIFTAVO_RPC = keep;
  });

  test("the private RPC URL and its key never reach a log line", () => {
    process.env.GIFTAVO_RPC_46630 = "https://rpc.provider.test/v2/abcdefghijklmnop0123456789";
    const msg = "HTTP request failed. URL: https://rpc.provider.test/v2/abcdefghijklmnop0123456789 Status: 500 key abcdefghijklmnop0123456789";
    for (const out of [redactRpc(msg), redact(msg)]) {
      expect(out).not.toContain("abcdefghijklmnop0123456789");
      expect(out).toContain("[private RPC]");
    }
    delete process.env.GIFTAVO_RPC_46630;
  });
});
