/** T9 (Backend 12): gas per create, claim keep, claim spend, refund and account deploy, measured on the local chain.
 *  Writes the numbers to $T9_OUT when set (docs/T9-gas.json is the recorded copy). A measurement, not a flow test: it
 *  runs on request with T9_MEASURE=1 (the sponsored account flow itself is tested in account.test.ts on every run).
 *  Run it on a fresh local chain: after other tests have jumped the chain clock days ahead, the bundler's bundle
 *  simulation can fail and it keeps the operation waiting (seen on CI runners). */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { encodeFunctionData, erc20Abi, type Address, type Hex } from "viem";
import { escrowAbi, redeemerAbi } from "../../packages/abi/generated.ts";
import { accountAbi, entryPointAbi, erc20TransferAbi, factoryAbi, type UserOp } from "../../src/lib/aa.ts";
import { SPEND_ALL } from "../../src/lib/eip712.ts";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";
import { SoftPasskey } from "./passkey.ts";

const BUNDLER = `http://127.0.0.1:${process.env.BUNDLER_PORT || 9791}`;
const bundlerUp = await fetch(BUNDLER, { method: "POST", body: "{}" }).then(() => true).catch(() => false);

describe.skipIf(!FORK || !bundlerUp || process.env.T9_MEASURE !== "1")("T9 gas", () => {
  let h: H;
  const gas: Record<string, number> = {};
  const used = async (tx: Hex) => Number((await h.ctx.chain.pub.getTransactionReceipt({ hash: tx })).gasUsed);
  beforeAll(async () => {
    h = await setup("t9");
    await h.ensureOpen();
  }, 180_000);
  afterAll(async () => {
    if (process.env.T9_OUT) writeFileSync(process.env.T9_OUT, JSON.stringify({ measured: new Date().toISOString().slice(0, 10), chain: "local copy of 46630", gas }, null, 2) + "\n");
    await h?.teardown();
  }, TEARDOWN_MS);

  test("measure", async () => {
    const s = h.user(1);
    await h.giveUsdg(s.address, 2_000_000_000n);
    await h.approvePermit2(s, h.d.usdg);
    const g1 = await h.usdgGift(s, "TSLA", 50_000_000n);
    gas.createGiftWithUsdg = await used(g1.tx);
    const nvda = h.token("NVDA");
    await h.giveStock("NVDA", s.address, 10n ** 18n);
    await h.approvePermit2(s, nvda);
    const sg = await h.stockGift(s, "NVDA", 2n * 10n ** 17n);
    gas.createGift_stock = await used(sg.tx);
    const k = await h.voucher(g1.link, { giftId: g1.giftId, recipient: h.user(2).address });
    gas.claimKeep = await used(((await h.api().claim.submit({ claim: h.wire(k.args), linkSignature: k.sig })) as { tx: Hex }).tx);
    // claim spend (everything to a card)
    const g2 = await h.usdgGift(s, "TSLA", 50_000_000n);
    const prev = (await h.api("DE").claim.preview({ giftId: g2.giftId.toString() })) as { valueUsdg: string };
    const ord = (await h.api("DE", "dev-t9").card.order({ recipient: h.user(3).address, productId: "prepaid-virtual-usd-eu", cardUsdg: "all", estimateUsdg: prev.valueUsdg, email: "t9@example.org", name: "Tee Nine" })) as { orderHash: Hex; permit: never };
    const tk = h.token("TSLA");
    const sp = await h.voucher(g2.link, { giftId: g2.giftId, recipient: h.user(3).address, cardUsdg: SPEND_ALL, orderHash: ord.orderHash, sellOrder: [0n], sellPools: [h.svc.price.poolIdOf((await h.svc.price.poolOf(tk))!)], sellLimit: 0n, fallbackKeep: true });
    gas.claimSpend = await used(((await h.api("DE").claim.submit({ claim: h.wire(sp.args), linkSignature: sp.sig, orderPermit: ord.permit })) as { tx: Hex }).tx);
    // refund after expiry
    const g3 = await h.usdgGift(s, "TSLA", 20_000_000n, { expiryS: 80 });
    await h.warp(81);
    gas.refundExpired = Number((await h.send(h.role("keeper-a"), h.d.escrow, escrowAbi, "refundExpired", [g3.giftId])).gasUsed);
    await h.ensureOpen();
    // account deploy + one transfer out, as a sponsored user operation through the bundler
    const aa = h.ctx.s.aa!;
    const pk = new SoftPasskey();
    const acct = (await h.api().account.prepare({ x: pk.xHex, y: pk.yHex, credentialId: "t9" })) as { address: Address; owners: Hex[] };
    const g4 = await h.usdgGift(s, "TSLA", 20_000_000n);
    const v4 = await h.voucher(g4.link, { giftId: g4.giftId, recipient: acct.address });
    await h.api().claim.submit({ claim: h.wire(v4.args), linkSignature: v4.sig });
    await h.indexer.once();
    const raw = await h.ctx.chain.pub.readContract({ address: tk, abi: erc20Abi, functionName: "balanceOf", args: [acct.address] });
    const op: UserOp = { sender: acct.address, nonce: 0n, initCode: `${aa.accountFactory}${encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [acct.owners, 0n] }).slice(2)}` as Hex, callData: encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [tk, 0n, encodeFunctionData({ abi: erc20TransferAbi, functionName: "transfer", args: [h.user(4).address, raw] })] }), callGasLimit: 300_000n, verificationGasLimit: 2_000_000n, preVerificationGas: 100_000n, maxFeePerGas: (await h.ctx.chain.pub.getGasPrice()) * 4n + 1_000_000_000n, maxPriorityFeePerGas: 1_000_000n, paymasterAndData: "0x", signature: "0x" };
    op.paymasterAndData = (await h.svc.sponsor!.sign(op)).paymasterAndData;
    op.signature = pk.sign(await h.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "getUserOpHash", args: [op] }));
    const hex = Object.fromEntries(Object.entries(op).map(([k2, v]) => [k2, typeof v === "bigint" ? `0x${v.toString(16)}` : v]));
    const call = async (method: string, params: unknown[]) => {
      const r = (await (await fetch(BUNDLER, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()) as { result?: unknown; error?: { message?: string } };
      if (r.error) throw new Error(`bundler ${method}: ${r.error.message ?? JSON.stringify(r.error)}`);
      return r.result;
    };
    const opHash = (await call("eth_sendUserOperation", [hex, aa.entryPoint])) as Hex;
    let rc = null as { receipt: { gasUsed: string }; actualGasUsed: string } | null;
    // up to 2 minutes: the bundler bundles on its own schedule, slower on CI runners
    for (let i = 0; i < 240 && !rc; i++) {
      rc = (await call("eth_getUserOperationReceipt", [opHash])) as typeof rc;
      if (!rc) await Bun.sleep(500);
    }
    if (!rc) {
      const gp = await h.ctx.chain.pub.getGasPrice();
      const bp = await call("eth_gasPrice", []).catch((e: Error) => e.message);
      throw new Error(`the bundler did not include the user operation within 2 minutes (chain gas price ${gp}, bundler ${String(bp)}, op maxFee ${op.maxFeePerGas})`);
    }
    gas.accountDeployAndTransfer_bundleTx = Number(BigInt(rc!.receipt.gasUsed));
    gas.accountDeployAndTransfer_paidByPaymaster = Number(BigInt(rc!.actualGasUsed));
    // card fulfilment by the operator
    expect((await h.svc.card.processPending()).issued).toBe(1);
    const n = Number(await h.ctx.chain.pub.readContract({ address: h.d.redeemer, abi: redeemerAbi, functionName: "nextOrderId" })) - 1;
    const logs = await h.ctx.chain.pub.getContractEvents({ address: h.d.redeemer, abi: redeemerAbi, eventName: "Fulfilled", args: { orderId: BigInt(n) }, fromBlock: "earliest" });
    gas.fulfil = await used(logs[0]!.transactionHash!);
    for (const v of Object.values(gas)) expect(v).toBeGreaterThan(20_000);
    console.log("T9", JSON.stringify(gas));
  }, 300_000);
});
