/**
 * The testnet signing helper (FRONTEND-GAPS G4, owner decision N-029). It stands in for a browser wallet while the web
 * app is tested on testnet 46630: it opens the giftavo-tester keystore at a hidden prompt and answers the wallet calls
 * the app makes (accounts, chain id, message and typed-data signatures, transactions) on 127.0.0.1:9790.
 *
 * Mac terminal:  bun scripts/wallets/helper.ts
 *
 * Refuses: any network but testnet (GIFTAVO_NETWORK must be testnet), a chain that does not answer 46630 (mainnet 4663
 * above all), a request from any page but the testnet web app (Origin http://localhost:5186), and every other method.
 * The key stays in this process; nothing is written or printed. On mainnet the app uses an injected wallet (Rabby).
 */
import { createPublicClient, createWalletClient, http, type Address, type Hex } from "viem";
import { network, settings, PORTS } from "../../src/lib/config.ts";
import { openKeystore } from "../../src/lib/keys.ts";
import { TESTNET } from "../../packages/config/chains.ts";

export const HELPER_PORT = 9790;
export const HELPER_ORIGINS = new Set([`http://localhost:${PORTS.web}`]);
export const HELPER_CHAIN = 46630;
export const HELPER_METHODS = new Set(["eth_chainId", "eth_accounts", "eth_requestAccounts", "personal_sign", "eth_signTypedData_v4", "eth_sendTransaction", "wallet_switchEthereumChain"]);

export type Signer = {
  address: Address;
  signMessage(a: { message: { raw: Hex } | string }): Promise<Hex>;
  signTypedData(a: unknown): Promise<Hex>;
  send(tx: { to: Address; data?: Hex; value?: bigint; gas?: bigint }): Promise<Hex>;
};

/** One wallet call. Throws with a plain message on anything not offered. */
export async function answer(signer: Signer, method: string, params: unknown[]): Promise<unknown> {
  if (!HELPER_METHODS.has(method)) throw new Error(`the helper does not offer ${method}`);
  switch (method) {
    case "eth_chainId":
      return `0x${HELPER_CHAIN.toString(16)}`;
    case "eth_accounts":
    case "eth_requestAccounts":
      return [signer.address];
    case "wallet_switchEthereumChain": {
      const id = (params[0] as { chainId?: string } | undefined)?.chainId;
      if (!id || Number(BigInt(id)) !== HELPER_CHAIN) throw new Error("the helper signs on testnet 46630 only");
      return null;
    }
    case "personal_sign": {
      const [msg, who] = params as [Hex, Address];
      if (who.toLowerCase() !== signer.address.toLowerCase()) throw new Error("not this helper's address");
      return await signer.signMessage({ message: { raw: msg } });
    }
    case "eth_signTypedData_v4": {
      const [who, json] = params as [Address, string];
      if (who.toLowerCase() !== signer.address.toLowerCase()) throw new Error("not this helper's address");
      const t = typeof json === "string" ? JSON.parse(json) : json;
      const id = t?.domain?.chainId;
      if (id !== undefined && Number(id) !== HELPER_CHAIN) throw new Error("the helper signs on testnet 46630 only");
      const types = { ...t.types };
      delete types.EIP712Domain;
      return await signer.signTypedData({ domain: t.domain, types, primaryType: t.primaryType, message: t.message });
    }
    case "eth_sendTransaction": {
      const tx = params[0] as { from?: Address; to?: Address; data?: Hex; value?: Hex; gas?: Hex; chainId?: Hex };
      if (tx.from && tx.from.toLowerCase() !== signer.address.toLowerCase()) throw new Error("not this helper's address");
      if (tx.chainId && Number(BigInt(tx.chainId)) !== HELPER_CHAIN) throw new Error("the helper signs on testnet 46630 only");
      if (!tx.to) throw new Error("the helper does not deploy contracts");
      return await signer.send({ to: tx.to, data: tx.data, value: tx.value ? BigInt(tx.value) : undefined, gas: tx.gas ? BigInt(tx.gas) : undefined });
    }
  }
  throw new Error(`the helper does not offer ${method}`);
}

/** The HTTP side: JSON-RPC from the testnet web app only (CORS and an Origin check; JSON forces a preflight). */
export function helperFetch(signer: Signer) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("origin") ?? "";
    const cors: Record<string, string> = HELPER_ORIGINS.has(origin) ? { "access-control-allow-origin": origin, vary: "origin" } : {};
    if (req.method === "OPTIONS") {
      return HELPER_ORIGINS.has(origin)
        ? new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type", "access-control-max-age": "600" } })
        : new Response(null, { status: 403 });
    }
    if (req.method !== "POST" || !HELPER_ORIGINS.has(origin)) return new Response("only the testnet web app may use this helper", { status: 403 });
    if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return new Response("JSON only", { status: 415, headers: cors });
    let body: { id?: unknown; method?: string; params?: unknown[] };
    try {
      body = await req.json();
    } catch {
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "not JSON" } }, { status: 400, headers: cors });
    }
    try {
      const result = await answer(signer, String(body.method), Array.isArray(body.params) ? body.params : []);
      return Response.json({ jsonrpc: "2.0", id: body.id ?? null, result }, { headers: cors });
    } catch (e) {
      return Response.json({ jsonrpc: "2.0", id: body.id ?? null, error: { code: 4001, message: (e as Error).message } }, { headers: cors });
    }
  };
}

if (import.meta.main) {
  if (network() !== "testnet") throw new Error("STOPPED: the signing helper runs on testnet only (GIFTAVO_NETWORK=testnet)");
  const s = settings();
  if (s.chainId !== HELPER_CHAIN) throw new Error(`STOPPED: chain ${s.chainId} is not testnet ${HELPER_CHAIN}`);
  const rpc = TESTNET.rpc;
  const pub = createPublicClient({ transport: http(rpc) });
  const live = await pub.getChainId();
  if (live !== HELPER_CHAIN) throw new Error(`STOPPED: the RPC answers chain ${live}, not testnet ${HELPER_CHAIN}`);
  const account = await openKeystore("tester", "testnet");
  const chain = { id: HELPER_CHAIN, name: "Robinhood Chain testnet", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: { default: { http: [rpc] } } } as const;
  const wallet = createWalletClient({ account, chain, transport: http(rpc) });
  const signer: Signer = {
    address: account.address,
    signMessage: (a) => account.signMessage(a as never),
    signTypedData: (a) => account.signTypedData(a as never),
    send: (tx) => wallet.sendTransaction({ ...tx, account, chain }),
  };
  Bun.serve({ hostname: "127.0.0.1", port: HELPER_PORT, fetch: helperFetch(signer) });
  process.stderr.write(`signing helper ready on http://127.0.0.1:${HELPER_PORT} for the testnet web app (http://localhost:${PORTS.web}); tester ${account.address}. Ctrl-C stops it.\n`);
}
