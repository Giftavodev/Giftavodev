/** The web app's link code against the backend's: the same notes, messages and voucher, byte for byte. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { hashTypedData, recoverTypedDataAddress, type Hex } from "viem";
// @ts-expect-error plain JS module of the web app
import * as web from "../../apps/web/src/dashboard/lib/giftlink.js";
import { decryptNote, encryptNote } from "../../src/lib/notes.ts";
import { metaMessage, contactMessage, potContactMessage } from "../../src/services/link-svc.ts";
import { CLAIM_TYPEHASH, CLAIM_TYPEHASH_PRE_FIX, claimMessage, claimShapeOf, claimTypes, claimTypesPreFix, domain, ZERO32 } from "../../src/lib/eip712.ts";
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
  test("final audit fix: the sell pools are signed; escrows from before the fix keep their own voucher", async () => {
    const pools = ["0x" + "11".repeat(32), "0x" + "22".repeat(32)] as Hex[];
    const base = { giftId: 5n, recipient: A, deadline: 1000n, sellOrder: [0n, 1n], sellPools: pools };
    const dom = domain("GiftEscrow", 4663, A);
    expect(web.CLAIM_TYPEHASH).toBe(CLAIM_TYPEHASH);
    expect(web.CLAIM_TYPEHASH_PRE_FIX).toBe(CLAIM_TYPEHASH_PRE_FIX);
    // the contract's own type string (GiftEscrow.CLAIM_TYPEHASH)
    const sol = readFileSync("contracts/src/GiftEscrow.sol", "utf8").match(/"(Claim\([^"]+\))"/)![1]!;
    const { keccak256: k, toHex } = await import("viem");
    expect(k(toHex(sol))).toBe(CLAIM_TYPEHASH);
    expect([claimShapeOf(CLAIM_TYPEHASH), claimShapeOf(CLAIM_TYPEHASH_PRE_FIX)]).toEqual(["current", "pre-fix"]);
    expect(() => claimShapeOf(("0x" + "ab".repeat(32)) as Hex)).toThrow();
    expect(() => web.claimTypesFor("0x" + "ab".repeat(32))).toThrow();
    // current: the pools are in the signature, so other pools do not recover the link key
    const cur = await web.voucher(secret, 4663, A, base);
    const msg = claimMessage({ ...cur.args });
    expect(await recoverTypedDataAddress({ domain: dom, types: claimTypes, primaryType: "Claim", message: msg, signature: cur.sig })).toBe(privateKeyToAccount(secret).address);
    const swapped = claimMessage({ ...cur.args, sellPools: [pools[1]!, pools[0]!] });
    expect(await recoverTypedDataAddress({ domain: dom, types: claimTypes, primaryType: "Claim", message: swapped, signature: cur.sig })).not.toBe(privateKeyToAccount(secret).address);
    // pre-fix (testnet deployment 3): the old voucher, which the services also check
    const old = await web.voucher(secret, 4663, A, base, CLAIM_TYPEHASH_PRE_FIX);
    expect(await recoverTypedDataAddress({ domain: dom, types: claimTypesPreFix, primaryType: "Claim", message: msg, signature: old.sig })).toBe(privateKeyToAccount(secret).address);
    const { signedByLinkForClaim } = await import("../../src/services/claim-relayer.ts");
    const key = privateKeyToAccount(secret).address;
    expect(await signedByLinkForClaim(4663, A, cur.args, key, cur.sig, "current")).toBe(true);
    expect(await signedByLinkForClaim(4663, A, cur.args, key, old.sig, "pre-fix")).toBe(true);
    expect(await signedByLinkForClaim(4663, A, cur.args, key, old.sig, "current")).toBe(false);
    expect(readFileSync("apps/web/src/dashboard/lib/live.js", "utf8")).toContain("L.voucher(secret, state.cfg.chainId, c.escrow, a, state.claimTypehash)");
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

describe("claim code requests are signed by the gift link (audit 2026-12-21, F1)", () => {
  const ESCROW = "0x00000000000000000000000000000000000000e5" as const;
  const claimKey = privateKeyToAccount(secret).address;
  const args = { giftId: 7n, recipient: A, cardUsdg: 0n, orderHash: ZERO32, sellOrder: [], sellPools: [], sellLimit: 0n, fallbackKeep: false, deadline: 2n ** 40n };
  test("the site and the API sign the same code request", async () => {
    const { guardStartMessage } = await import("../../src/services/claim-relayer.ts");
    expect(web.guardStartMessage("7")).toBe(guardStartMessage(7n));
  });
  test("guard.start: the link's signature passes; a stranger's or another gift's is refused", async () => {
    const { signedByLinkForCode } = await import("../../src/services/claim-relayer.ts");
    expect(await signedByLinkForCode(7n, claimKey, await web.signGuardStart(secret, "7"))).toBe(true);
    expect(await signedByLinkForCode(7n, claimKey, await web.signGuardStart(generatePrivateKey(), "7"))).toBe(false);
    expect(await signedByLinkForCode(8n, claimKey, await web.signGuardStart(secret, "7"))).toBe(false);
    expect(await signedByLinkForCode(7n, claimKey, "0x1234")).toBe(false);
  });
  test("guard.verify: only the link's own voucher over this claim passes", async () => {
    const { signedByLinkForClaim } = await import("../../src/services/claim-relayer.ts");
    const sign = (key: Hex, a: typeof args) => privateKeyToAccount(key).signTypedData({ domain: domain("GiftEscrow", 46630, ESCROW), types: claimTypes, primaryType: "Claim", message: claimMessage(a) });
    expect(await signedByLinkForClaim(46630, ESCROW, args, claimKey, await sign(secret, args))).toBe(true);
    expect(await signedByLinkForClaim(46630, ESCROW, args, claimKey, await sign(generatePrivateKey(), args))).toBe(false);
    expect(await signedByLinkForClaim(46630, ESCROW, { ...args, recipient: "0x00000000000000000000000000000000000000b2" }, claimKey, await sign(secret, args))).toBe(false);
  });
  test("the dashboard sends both signatures", () => {
    const live = readFileSync("apps/web/src/dashboard/lib/live.js", "utf8");
    expect(live).toContain('api("claim.guard.start", { giftId, signature: await L.signGuardStart(secret, giftId) })');
    expect(live).toContain("claim: args, linkSignature: sig,");
  });
});

describe("sender proof (audit 2026-12-21, F2)", () => {
  test("the site and the API sign the same bytes; a stranger's signature does not verify", async () => {
    const { senderProofMessage } = await import("../../src/services/sender-proof.ts");
    const { verifyMessage } = await import("viem");
    const me = privateKeyToAccount(secret);
    expect(web.senderProofMessage(me.address, 46630, 1_800_000_000)).toBe(senderProofMessage(me.address, 46630, 1_800_000_000n));
    const raw = senderProofMessage(me.address, 46630, 1_800_000_000n);
    expect(await verifyMessage({ address: me.address, message: { raw }, signature: await me.signMessage({ message: { raw } }) })).toBe(true);
    expect(await verifyMessage({ address: me.address, message: { raw }, signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: { raw } }) })).toBe(false);
    expect(senderProofMessage(me.address, 4663, 1_800_000_000n)).not.toBe(raw); // bound to the chain
  });
  test("a proof is good for at most a day, and never once expired", async () => {
    const { proofWindowOk, SENDER_PROOF_S } = await import("../../src/services/sender-proof.ts");
    const now = 1_000_000n;
    expect(proofWindowOk(now + 3600n, now)).toBe(true);
    expect(proofWindowOk(now + BigInt(SENDER_PROOF_S), now)).toBe(true);
    expect(proofWindowOk(now, now)).toBe(false);
    expect(proofWindowOk(now + BigInt(SENDER_PROOF_S) * 2n, now)).toBe(false);
  });
  test("the dashboard sends the proof with every gift and chip-in prepare", () => {
    const live = readFileSync("apps/web/src/dashboard/lib/live.js", "utf8");
    expect((live.match(/senderProof: await senderProof\(from\)/g) ?? []).length).toBe(3);
  });
});
