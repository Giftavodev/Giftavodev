/** The web app's link code against the backend's: the same notes, messages and voucher, byte for byte. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hashTypedData, recoverTypedDataAddress, type Hex } from "viem";
// @ts-expect-error plain JS module of the web app
import * as web from "../../apps/web/src/dashboard/lib/giftlink.js";
import { decryptNote, encryptNote } from "../../src/lib/notes.ts";
import { metaMessage, contactMessage, potContactMessage } from "../../src/services/link-svc.ts";
import { claimMessage, claimTypes, domain, ZERO32 } from "../../src/lib/eip712.ts";
import { historyMessage } from "../../src/services/history.ts";
import { webAbi, WEB_ABI_FILE } from "../../scripts/abi/web.ts";

const secret = generatePrivateKey();
const A = "0x00000000000000000000000000000000000000a1" as const;

describe("web link code matches the backend", () => {
  test("notes: each side opens the other's", async () => {
    expect(decryptNote(secret, await web.encryptNote(secret, "Happy birthday ✨"))).toBe("Happy birthday ✨");
    expect(await web.decryptNote(secret, encryptNote(secret, "For your new flat"))).toBe("For your new flat");
    await expect(web.decryptNote(generatePrivateKey(), encryptNote(secret, "x"))).rejects.toThrow();
  });
  test("meta, contact and history messages", () => {
    const ct = encryptNote(secret, "hi");
    expect(web.metaMessage(7n, ct, "wrap", null)).toBe(metaMessage(7n, ct, "wrap", null));
    expect(web.contactMessage("7", "Me@Example.org", "You@Example.org")).toBe(contactMessage(7n, "Me@Example.org", "You@Example.org"));
    expect(web.historyMessage(A, 99n)).toBe(historyMessage(A, 99n));
    expect(web.potContactMessage("4", "Pot@Example.org")).toBe(potContactMessage(4n, "Pot@Example.org"));
  });
  test("the claim voucher is the digest the escrow checks, signed by the claim key", async () => {
    const { args, sig } = await web.voucher(secret, 46630, A, { giftId: 3n, recipient: A, deadline: 1000n });
    const dom = domain("GiftEscrow", 46630, A);
    const msg = claimMessage({ giftId: 3n, recipient: A, cardUsdg: 0n, orderHash: ZERO32, sellOrder: [], sellPools: [], sellLimit: 0n, fallbackKeep: true, deadline: 1000n });
    expect(await recoverTypedDataAddress({ domain: dom, types: claimTypes, primaryType: "Claim", message: msg, signature: sig as Hex })).toBe(privateKeyToAccount(secret).address);
    expect(hashTypedData({ domain: dom, types: claimTypes, primaryType: "Claim", message: msg })).toBeTruthy();
    expect(args.fallbackKeep).toBe(true);
  });
  test("links: the backend's email format parses; plan and pot links; anything else is refused", () => {
    const hex = secret.slice(2);
    expect(web.parseLink(`https://giftavo.org/g/12#${hex}`)).toEqual({ kind: "gift", id: "12", secret });
    expect(web.parseLink(web.linkUrl("http://localhost:5186", "p4", secret))).toEqual({ kind: "plan", id: "4", secret });
    expect(web.parseLink("http://localhost:5186/g/c9")).toEqual({ kind: "pot", id: "9", secret: null });
    for (const bad of ["https://giftavo.org/g/12", `https://giftavo.org/g/x#${hex}`, `https://giftavo.org/g/12#${hex.slice(2)}`]) expect(web.parseLink(bad)).toBeNull();
  });
  test("the web ABI file is current", () => {
    expect(readFileSync(WEB_ABI_FILE, "utf8")).toBe(webAbi());
  });
});
