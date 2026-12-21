/**
 * F3 to a passkey account, end to end on the local chain: the claim lands at the counterfactual address; then one user
 * operation, sponsored by sponsor-svc and sent through the self-hosted bundler (127.0.0.1:9791), deploys the account and
 * moves the stock out (a transfer out: the exit the reserved floor is kept for). Run scripts/local/bundler.sh first.
 */
import { PASSKEY_PROXY_RUNTIME } from "../../src/services/sponsor-svc.ts";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { accountAbi, entryPointAbi, erc20TransferAbi, factoryAbi, type UserOp } from "../../src/lib/aa.ts";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";
import { SoftPasskey } from "./passkey.ts";

const BUNDLER = `http://127.0.0.1:${process.env.BUNDLER_PORT || 9791}`;
const rpcCall = async <T>(url: string, method: string, params: unknown[]): Promise<T> => {
  const r = (await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as { result?: T; error?: { message: string } };
  if (r.error) throw new Error(`${method}: ${r.error.message}`);
  return r.result as T;
};
const hexify = (op: UserOp) => Object.fromEntries(Object.entries(op).map(([k, v]) => [k, typeof v === "bigint" ? `0x${v.toString(16)}` : v]));
const bundlerUp = await fetch(BUNDLER, { method: "POST", body: "{}" }).then(() => true).catch(() => false);

describe.skipIf(!FORK || !bundlerUp)("F3 to a passkey account, then a sponsored exit through the bundler", () => {
  let h: H;
  beforeAll(async () => {
    h = await setup("account");
    await h.ensureOpen();
  }, 180_000);
  afterAll(async () => await h?.teardown(), TEARDOWN_MS);

  test("claim to the counterfactual address; sponsored user operation deploys the account and transfers out", async () => {
    const aa = h.ctx.s.aa!;
    const pk = new SoftPasskey();
    const acct = (await h.api().account.prepare({ x: pk.xHex, y: pk.yHex, credentialId: "cred-e2e" })) as { address: Address; owners: Hex[] };
    expect(await h.ctx.chain.pub.getCode({ address: acct.address })).toBeUndefined(); // not deployed yet
    const s = h.user(3);
    await h.giveUsdg(s.address, 1_000_000_000n);
    await h.approvePermit2(s, h.d.usdg);
    const g = await h.usdgGift(s, "TSLA", 40_000_000n);
    const { args, sig } = await h.voucher(g.link, { giftId: g.giftId, recipient: acct.address });
    await h.api().claim.submit({ claim: h.wire(args), linkSignature: sig });
    await h.indexer.once();
    const tsla = h.token("TSLA");
    const raw = await h.ctx.chain.pub.readContract({ address: tsla, abi: erc20Abi, functionName: "balanceOf", args: [acct.address] });
    expect(raw > 0n).toBe(true);

    const to = h.user(4).address;
    const callData = encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [tsla, 0n, encodeFunctionData({ abi: erc20TransferAbi, functionName: "transfer", args: [to, raw] })] });
    const initCode = `${aa.accountFactory}${encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [acct.owners, 0n] }).slice(2)}` as Hex;
    const nonce = await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "getNonce", args: [acct.address, 0n] });
    const gasPrice = await h.ctx.chain.pub.getGasPrice();
    const op: UserOp = { sender: acct.address, nonce, initCode, callData, callGasLimit: 300_000n, verificationGasLimit: 2_000_000n, preVerificationGas: 100_000n, maxFeePerGas: gasPrice * 2n + 1_000_000n, maxPriorityFeePerGas: 1_000_000n, paymasterAndData: "0x", signature: "0x" };
    // through the API, as the app does
    const wireOp = Object.fromEntries(Object.entries(op).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])) as never;
    const sp = (await h.api().sponsor.sign({ userOp: wireOp })) as { paymasterAndData: Hex; kinds: string[] };
    expect(sp.kinds).toEqual(["transfer-out"]);
    op.paymasterAndData = sp.paymasterAndData;
    const opHash = await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "getUserOpHash", args: [op] });
    op.signature = pk.sign(opHash);
    const depositBefore = await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster!] });
    const sent = await rpcCall<Hex>(BUNDLER, "eth_sendUserOperation", [hexify(op), aa.entryPoint]);
    expect(sent.toLowerCase()).toBe(opHash.toLowerCase());
    let receipt: { success: boolean } | null = null;
    for (let i = 0; i < 240 && !receipt; i++) { // up to 2 minutes (slower on CI runners)
      receipt = await rpcCall<{ success: boolean } | null>(BUNDLER, "eth_getUserOperationReceipt", [opHash]);
      if (!receipt) await Bun.sleep(500);
    }
    expect(receipt?.success).toBe(true);
    expect((await h.ctx.chain.pub.getCode({ address: acct.address }))?.length ?? 0).toBeGreaterThan(2);
    expect(await h.ctx.chain.pub.readContract({ address: tsla, abi: erc20Abi, functionName: "balanceOf", args: [to] })).toBe(raw);
    const depositAfter = await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster!] });
    expect(depositAfter < depositBefore).toBe(true); // the paymaster paid, not the account
    // audit 2026-12-21: the deployed account is the factory's proxy on its implementation, so a later operation (no
    // initCode) is still sponsored; the policy then decides on the call itself
    expect((await h.ctx.chain.pub.getCode({ address: acct.address }))?.toLowerCase()).toBe(PASSKEY_PROXY_RUNTIME);
    const nonce2 = await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "getNonce", args: [acct.address, 0n] });
    const later = { ...op, nonce: nonce2, initCode: "0x", paymasterAndData: "0x", signature: "0x" };
    const wireLater = Object.fromEntries(Object.entries(later).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])) as never;
    expect(((await h.api().sponsor.sign({ userOp: wireLater })) as { kinds: string[] }).kinds).toEqual(["transfer-out"]);
  }, 240_000);
});
