import { describe, expect, test } from "bun:test";
import { privateKeyToAccount } from "viem/accounts";
import { Sender, withGasMargin, type Chain } from "../../src/lib/chain.ts";

// a chain stand-in: every call answers at once; the receipt status is what the test sets
const fakeChain = (status: "success" | "reverted") =>
  ({
    s: { rpc: "http://127.0.0.1:1", network: "local" },
    chain: { id: 31337 },
    pub: {
      simulateContract: async () => ({}),
      estimateGas: async () => 21_000n,
      estimateFeesPerGas: async () => ({ maxFeePerGas: 1n, maxPriorityFeePerGas: 1n }),
      getTransactionCount: async () => 0,
      waitForTransactionReceipt: async () => ({ status, transactionHash: "0xab", gasUsed: 1n, effectiveGasPrice: 1n }),
    },
  }) as unknown as Chain;

const abi = [{ type: "function", name: "distribute", inputs: [], outputs: [], stateMutability: "nonpayable" }] as const;
const key = privateKeyToAccount("0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d");

describe("Sender: a mined transaction counts only if it succeeded", () => {
  for (const status of ["success", "reverted"] as const) {
    test(status, async () => {
      const s = new Sender(fakeChain(status), key, "test");
      (s as unknown as { wallet: unknown }).wallet = { sendTransaction: async () => "0xab" };
      const p = s.send({ to: "0x0000000000000000000000000000000000000001", abi, functionName: "distribute" });
      if (status === "success") expect((await p).status).toBe("success");
      else await expect(p).rejects.toThrow("reverted on chain (distribute)");
      // the next send still goes through after a revert
      if (status === "reverted") await expect(s.send({ to: "0x0000000000000000000000000000000000000001", abi, functionName: "distribute" })).rejects.toThrow("reverted");
    });
  }
});

describe("Sender: the gas limit has a margin over the estimate", () => {
  test("an estimate of 21,000 is sent with 27,300 (30% more), never the exact estimate", async () => {
    expect(withGasMargin(21_000n)).toBe(27_300n);
    const s = new Sender(fakeChain("success"), key, "test");
    let sentGas = 0n;
    (s as unknown as { wallet: unknown }).wallet = { sendTransaction: async (tx: { gas: bigint }) => ((sentGas = tx.gas), "0xab") };
    await s.send({ to: "0x0000000000000000000000000000000000000001", abi, functionName: "distribute" });
    expect(sentGas).toBe(27_300n);
  });
});
