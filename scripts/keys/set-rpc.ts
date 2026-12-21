/**
 * Saves a private RPC for a test chain into ~/giftavo/.env as GIFTAVO_RPC_<chainId>, typed at a hidden prompt and
 * never printed. The services and scripts then use it first, with the public RPC as the fallback (src/lib/rpc.ts).
 * Accepts the Alchemy API key alone (the Robinhood Chain testnet URL is built from it) or a full https URL.
 * It checks the endpoint answers chain id 46630 before saving. .env is never committed (.gitignore) and is 0600.
 *   Mac terminal: cd ~/giftavo && bun scripts/keys/set-rpc.ts
 */
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hiddenPrompt } from "../../src/lib/keys.ts";

const CHAIN = 46630;
const NAME = `GIFTAVO_RPC_${CHAIN}`;
const ROOT = join(import.meta.dir, "../..");
const ENV = join(ROOT, ".env");

const typed = (await hiddenPrompt("Alchemy API key (or a full https RPC URL) for Robinhood Chain testnet: ")).trim();
if (!typed) throw new Error("nothing typed: nothing saved");
if (/\s/.test(typed)) throw new Error("the value has spaces in it: nothing saved");
const url = /^https:\/\//.test(typed) ? typed : `https://robinhood-testnet.g.alchemy.com/v2/${typed}`;

// one check call; only the chain id is shown, never the URL or the key
const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }) }).catch(() => null);
if (!r) throw new Error("the endpoint did not answer: nothing saved");
const j = (await r.json().catch(() => ({}))) as { result?: string; error?: { message?: string } };
if (!j.result) throw new Error(`the endpoint refused the call (HTTP ${r.status}): check the key; nothing saved`);
if (Number(j.result) !== CHAIN) throw new Error(`the endpoint is for chain ${Number(j.result)}, not ${CHAIN}: nothing saved`);

const lines = existsSync(ENV) ? readFileSync(ENV, "utf8").split("\n").filter((l) => !l.startsWith(`${NAME}=`)) : [];
while (lines.length && lines[lines.length - 1] === "") lines.pop();
lines.push(`${NAME}=${url}`);
writeFileSync(ENV, lines.join("\n") + "\n", { mode: 0o600 });
chmodSync(ENV, 0o600);
console.log(`saved ${NAME} in .env (chain ${CHAIN} confirmed; the value is not shown). Restart the stack to use it.`);
