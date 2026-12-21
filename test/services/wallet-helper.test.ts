/** The testnet signing helper (G4): testnet only, the testnet web app only, a short list of wallet calls. */
import { describe, expect, test } from "bun:test";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { answer, helperFetch, type Signer } from "../../scripts/wallets/helper.ts";

const acct = privateKeyToAccount(generatePrivateKey());
const sent: unknown[] = [];
const signer: Signer = {
  address: acct.address,
  signMessage: (a) => acct.signMessage(a as never),
  signTypedData: (a) => acct.signTypedData(a as never),
  send: async (tx) => { sent.push(tx); return `0x${"ab".repeat(32)}`; },
};
const ORIGIN = "http://localhost:5186";
const rpc = (method: string, params: unknown[] = [], origin = ORIGIN) =>
  helperFetch(signer)(new Request("http://127.0.0.1:9790/", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));

describe("signing helper", () => {
  test("answers the testnet web app: accounts and chain 46630", async () => {
    expect((await (await rpc("eth_requestAccounts")).json()).result).toEqual([acct.address]);
    expect((await (await rpc("eth_chainId")).json()).result).toBe("0xb626");
    expect((await rpc("eth_chainId")).headers.get("access-control-allow-origin")).toBe(ORIGIN);
  });
  test("refuses any other page, a form post, and the preflight from another origin", async () => {
    expect((await rpc("eth_accounts", [], "https://evil.example")).status).toBe(403);
    const form = await helperFetch(signer)(new Request("http://127.0.0.1:9790/", { method: "POST", headers: { origin: ORIGIN, "content-type": "text/plain" }, body: "{}" }));
    expect(form.status).toBe(415);
    const pre = await helperFetch(signer)(new Request("http://127.0.0.1:9790/", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
    expect(pre.status).toBe(403);
  });
  test("refuses mainnet in every form: a switch, typed data or a transaction for chain 4663", async () => {
    await expect(answer(signer, "wallet_switchEthereumChain", [{ chainId: "0x1237" }])).rejects.toThrow("testnet 46630 only");
    const typed = JSON.stringify({ domain: { name: "Permit2", chainId: 4663, verifyingContract: acct.address }, types: { EIP712Domain: [], X: [{ name: "a", type: "uint256" }] }, primaryType: "X", message: { a: 1 } });
    await expect(answer(signer, "eth_signTypedData_v4", [acct.address, typed])).rejects.toThrow("testnet 46630 only");
    await expect(answer(signer, "eth_sendTransaction", [{ to: acct.address, chainId: "0x1237" }])).rejects.toThrow("testnet 46630 only");
    expect(sent).toEqual([]);
  });
  test("signs typed data for 46630 the same as the key itself; refuses other methods and other addresses", async () => {
    const t = { domain: { name: "Permit2", chainId: 46630, verifyingContract: acct.address }, types: { X: [{ name: "a", type: "uint256" }] }, primaryType: "X", message: { a: 1n } };
    const want = await acct.signTypedData(t as never);
    const got = await answer(signer, "eth_signTypedData_v4", [acct.address, JSON.stringify({ ...t, types: { EIP712Domain: [], ...t.types }, message: { a: "1" } })]);
    expect(got).toBe(want);
    await expect(answer(signer, "eth_sign", [])).rejects.toThrow("does not offer eth_sign");
    await expect(answer(signer, "personal_sign", ["0x01", "0x0000000000000000000000000000000000000001"])).rejects.toThrow("not this helper's address");
  });
  test("sends a transaction it is given (to a contract, no deploys)", async () => {
    expect(await answer(signer, "eth_sendTransaction", [{ from: acct.address, to: acct.address, data: "0x01", value: "0x0" }])).toBe(`0x${"ab".repeat(32)}`);
    await expect(answer(signer, "eth_sendTransaction", [{ data: "0x60" }])).rejects.toThrow("does not deploy");
  });
});
