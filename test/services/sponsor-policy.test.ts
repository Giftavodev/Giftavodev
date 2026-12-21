/** sponsor-svc policy (Backend 4; owner decision S-027): the approve rule, with a stubbed chain. */
import { describe, expect, test } from "bun:test";
import { encodeFunctionData, erc20Abi, getAddress, type Address } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { SponsorService, SponsorRefused } from "../../src/services/sponsor-svc.ts";
import type { Ctx } from "../../src/lib/ctx.ts";

const addr = () => privateKeyToAccount(generatePrivateKey()).address;
const d = { usdg: addr(), permit2: addr(), redeemer: addr(), escrow: addr(), registry: addr(), perksLock: "0x0000000000000000000000000000000000000000" };
const stock = addr();
const account = addr();
const ctx = {
  d,
  chain: { pub: { readContract: async ({ args }: { args: [Address] }) => getAddress(args[0]) === getAddress(stock) } },
} as unknown as Ctx;
const svc = new SponsorService(ctx, privateKeyToAccount(generatePrivateKey()));
const approve = (spender: Address) => encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, 2n ** 256n - 1n] });
const call = (target: Address, data: `0x${string}`) => ({ target, value: 0n, data });

describe("sponsor policy: approve (S-027)", () => {
  test("an approve for Permit2 or the CardRedeemer, of USDG or a registry token, is sponsored", async () => {
    for (const token of [d.usdg, stock]) {
      expect(await svc.classify(account, call(token as Address, approve(d.permit2 as Address)))).toBe("approve");
      expect(await svc.classify(account, call(token as Address, approve(d.redeemer as Address)))).toBe("approve");
    }
  });

  test("an approve for any other spender is refused (escrow, a stranger, the account itself)", async () => {
    for (const spender of [d.escrow, d.registry, account, addr()]) {
      await expect(svc.classify(account, call(d.usdg as Address, approve(spender as Address)))).rejects.toBeInstanceOf(SponsorRefused);
    }
  });

  test("fuzz: 300 random spenders are refused", async () => {
    for (let i = 0; i < 300; i++) {
      await expect(svc.classify(account, call(stock, approve(addr())))).rejects.toThrow(/only for Permit2 or the CardRedeemer/);
    }
  });

  test("an approve on a token outside the registry, transferFrom and increaseAllowance-like calls are refused", async () => {
    await expect(svc.classify(account, call(addr(), approve(d.permit2 as Address)))).rejects.toBeInstanceOf(SponsorRefused);
    const pull = encodeFunctionData({ abi: erc20Abi, functionName: "transferFrom", args: [addr(), account, 1n] });
    await expect(svc.classify(account, call(d.usdg as Address, pull))).rejects.toBeInstanceOf(SponsorRefused);
    await expect(svc.classify(account, call(d.usdg as Address, "0x39509351"))).rejects.toBeInstanceOf(SponsorRefused);
  });

  test("an approve with ETH value is refused; a transfer out stays a transfer out", async () => {
    await expect(svc.classify(account, { target: d.usdg as Address, value: 1n, data: approve(d.permit2 as Address) })).rejects.toBeInstanceOf(SponsorRefused);
    const t = encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [addr(), 1n] });
    expect(await svc.classify(account, call(stock, t))).toBe("transfer-out");
  });
});
