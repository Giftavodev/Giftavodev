import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { erc20Abi } from "viem";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";

describe.skipIf(!FORK)("F1, F2, F3 on the local fork", () => {
  let h: H;
  beforeAll(async () => {
    h = await setup("f1f3");
    await h.ensureOpen();
  }, 120_000);
  afterAll(async () => await h?.teardown(), TEARDOWN_MS);

  test("F1: USDG gift through gift.prepare, indexed as OPEN", async () => {
    const s = h.user(0);
    await h.giveUsdg(s.address, 1_000_000_000n);
    await h.approvePermit2(s, h.d.usdg);
    const g = await h.usdgGift(s, "TSLA", 50_000_000n);
    await h.indexer.once();
    const st = (await h.api().gift.status({ giftId: g.giftId.toString() })) as { state: string };
    expect(st.state).toBe("OPEN");
  }, 120_000);

  test("F3: claim keep through the relayer to a passkey account address", async () => {
    const s = h.user(0);
    const g = await h.usdgGift(s, "TSLA", 30_000_000n);
    const acct = (await h.api().account.prepare({ x: `0x${"11".repeat(32)}`, y: `0x${"22".repeat(32)}`, credentialId: "cred-1" })) as { address: `0x${string}` };
    const { args, sig } = await h.voucher(g.link, { giftId: g.giftId, recipient: acct.address });
    const r = (await h.api().claim.submit({ claim: h.wire(args), linkSignature: sig })) as { tx: string };
    expect(r.tx).toMatch(/^0x/);
    const bal = await h.ctx.chain.pub.readContract({ address: h.token("TSLA"), abi: erc20Abi, functionName: "balanceOf", args: [acct.address] });
    expect(bal > 0n).toBe(true);
    await h.indexer.once();
    const st = (await h.api().gift.status({ giftId: g.giftId.toString() })) as { state: string };
    expect(st.state).toBe("CLAIMED");
  }, 120_000);
});
