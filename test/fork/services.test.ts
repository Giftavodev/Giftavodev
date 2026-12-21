/**
 * B1, B2, B3, B5 and E2 acceptance tests and flows F2, F7, F10, F11 on the local chain, through the services.
 * Order matters inside this file: the tests that pause tokens or move the clock by days run last.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { encodeFunctionData, erc20Abi, getAddress, keccak256, encodePacked, toHex, type Address, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { escrowAbi, mockFeedAbi, mockStockTokenAbi, registryAbi, routerAbi, aggregatorAbi } from "../../packages/abi/generated.ts";
import sanctions from "../../packages/config/sanctions-eth.json";
import { isOpen, OPEN_HOURS, closures } from "../../packages/config/calendar.ts";
import { createWalletClient, http } from "viem";
import { encryptNote, decryptNote } from "../../src/lib/notes.ts";
import { metaMessage, contactMessage, scheduleMessage } from "../../src/services/link-svc.ts";
import { SponsorService, SponsorRefused } from "../../src/services/sponsor-svc.ts";
import { accountAbi, factoryAbi, erc20TransferAbi, type UserOp } from "../../src/lib/aa.ts";
import { Sender } from "../../src/lib/chain.ts";
import { ClaimRelayer, guardStartMessage } from "../../src/services/claim-relayer.ts";
import { senderProofMessage } from "../../src/services/sender-proof.ts";
import { buildNotifier } from "../../src/wiring.ts";
import { PriceService } from "../../src/services/price-svc.ts";
import { IssuerPrices } from "../../src/lib/issuer-price.ts";
import { FORK, setup, TEARDOWN_MS, type H } from "./harness.ts";

const STATUS = ["NONE", "ACTIVE", "BUY_PAUSED", "RETIRED"];
const REGIME = ["LIVE", "HELD", "STALE"];

describe.skipIf(!FORK)("services on the local chain (B1, B2, B3, B5, E2; F2, F7, F10, F11)", () => {
  let h: H;
  const status = async (tk: Address) => STATUS[Number(await h.ctx.chain.pub.readContract({ address: h.d.registry, abi: registryAbi, functionName: "status", args: [tk] }))];
  const bal = (tk: Address, who: Address) => h.ctx.chain.pub.readContract({ address: tk, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const prepare = async (country: string | null, sender: Address, ticker = "TSLA", usdg = 20_000_000n) =>
    h.api(country).gift.prepare({ sender, senderProof: await h.senderProof(sender), claimKey: h.role("tester").address, notBefore: "0", expiry: String(2n ** 40n), usdgLegs: [{ token: h.token(ticker), usdg: usdg.toString(), minRawOut: "0", poolId: `0x${"00".repeat(32)}` }] });
  const keep = async (link: Hex, giftId: bigint, to: Address) => {
    const { args, sig } = await h.voucher(link, { giftId, recipient: to });
    return await h.api().claim.submit({ claim: h.wire(args), linkSignature: sig });
  };

  beforeAll(async () => {
    h = await setup("svc");
    await h.ensureOpen();
    for (const i of [6, 7, 8, 9]) {
      await h.giveUsdg(h.user(i).address, 3_000_000_000n);
      await h.approvePermit2(h.user(i), h.d.usdg);
    }
  }, 180_000);
  afterAll(async () => await h?.teardown(), TEARDOWN_MS);

  // ------------------------------------------------------------------ B2

  test("B2: blocked region refused; unknown location refused; a listed address refused and recorded", async () => {
    const s = h.user(6).address;
    for (const c of ["US", "RU", "IR", "GB", "PR", "AE"]) await expect(prepare(c, s)).rejects.toThrow();
    await expect(prepare(null, s)).rejects.toThrow(/location|country/i);
    await expect(prepare("XX", s)).rejects.toThrow(/location|country/i);
    const listed = (sanctions as { addresses: string[] }).addresses[0] as Address;
    await expect(prepare("DE", listed)).rejects.toThrow();
    const hits = await h.ctx.db`select list from screening_hits where addr = ${Buffer.from(listed.slice(2), "hex")}`;
    expect(hits.length).toBeGreaterThan(0);
    await expect(h.api("RU").claim.preview({ giftId: "1" })).rejects.toThrow();
    expect(await prepare("DE", s)).toBeTruthy(); // an allowed region still works
  }, 60_000);

  test("B2 + F1 step 6: notes and labels are stored as ciphertext only; contacts sealed", async () => {
    const s = h.user(6);
    const g = await h.usdgGift(s, "TSLA", 25_000_000n);
    await h.indexer.once();
    const note = "Happy birthday Ana, from the whole team";
    const noteCt = encryptNote(g.link, note);
    const link = privateKeyToAccount(g.link);
    const plain = toHex(note);
    const badSig = await link.signMessage({ message: { raw: metaMessage(g.giftId, plain, "note", null) } });
    await expect(h.api().gift.putMeta({ giftId: g.giftId.toString(), noteCt: plain, design: "note", senderLabelCt: null, signature: badSig })).rejects.toThrow(/encrypted/);
    const sig = await link.signMessage({ message: { raw: metaMessage(g.giftId, noteCt, "note", null) } });
    const contactSig = await s.signMessage({ message: { raw: contactMessage(g.giftId, "sender.one@example.org", null) } });
    await h.api().gift.putMeta({ giftId: g.giftId.toString(), noteCt, design: "note", senderLabelCt: null, signature: sig, contacts: { senderEmail: "sender.one@example.org", guardEmail: null, signature: contactSig } });
    // a signature by anyone else than the link is refused
    const other = await s.signMessage({ message: { raw: metaMessage(g.giftId, noteCt, "wrap", null) } });
    await expect(h.api().gift.putMeta({ giftId: g.giftId.toString(), noteCt, design: "wrap", senderLabelCt: null, signature: other })).rejects.toThrow(/link/);
    const row = (await h.ctx.db`select note_ct from gift_meta m join gifts g on g.id = m.gift_id where g.chain_gift_id = ${g.giftId.toString()}`)[0]!;
    expect(Buffer.from(row.note_ct).toString("utf8")).not.toContain("birthday");
    const prev = (await h.api("DE").claim.preview({ giftId: g.giftId.toString() })) as { meta: { noteCt: Hex } };
    expect(decryptNote(g.link, prev.meta.noteCt)).toBe(note);
    const sealed = await h.ctx.redis.hget(`${h.ctx.kp}contact:${g.giftId}`, "sender");
    expect(sealed).toBeTruthy();
    expect(Buffer.from(sealed!, "base64").toString("latin1")).not.toContain("sender.one");
    expect(h.logs.join("\n")).not.toContain("sender.one@example.org");
  }, 120_000);

  // ------------------------------------------------------------------ B3

  test("audit F2: without the sender's own proof gift.prepare is refused, so nobody can spend a stranger's limits", async () => {
    const victim = h.user(12).address;
    const base = { sender: victim, claimKey: h.role("tester").address, notBefore: "0", expiry: String(2n ** 40n), usdgLegs: [{ token: h.token("TSLA"), usdg: "20000000", minRawOut: "0", poolId: `0x${"00".repeat(32)}` }] };
    await expect(h.api().gift.prepare(base)).rejects.toThrow(/Confirm with your wallet/);
    const stranger = h.user(13);
    const validUntil = BigInt((await h.now()) + 3600);
    const forged = { validUntil: validUntil.toString(), signature: await stranger.signMessage({ message: { raw: senderProofMessage(victim, h.ctx.s.chainId, validUntil) } }) };
    await expect(h.api().gift.prepare({ ...base, senderProof: forged })).rejects.toThrow(/Confirm with your wallet/);
    expect(await h.api().gift.prepare({ ...base, senderProof: await h.senderProof(victim) })).toBeTruthy();
  });

  test("S-035: gift.prepare above the guard line names the email-code guard and refuses any other", async () => {
    const s = h.user(8);
    const guardSigner = h.role("guard-signer").address;
    const above = async (guard?: Address) =>
      h.api().gift.prepare({ sender: s.address, senderProof: await h.senderProof(s.address), claimKey: h.role("tester").address, notBefore: "0", expiry: String(2n ** 40n), guard, usdgLegs: [{ token: h.token("TSLA"), usdg: "300000000", minRawOut: "0", poolId: `0x${"00".repeat(32)}` }] });
    await expect(above()).rejects.toThrow(/email-code guard/); // no guard
    await expect(above(s.address)).rejects.toThrow(/email-code guard/); // the sender's own key
    await expect(above(h.user(11).address)).rejects.toThrow(/email-code guard/); // a stranger
    const ok = (await above(guardSigner)) as { guardRequired: boolean; guardSigner: Address };
    expect(ok.guardRequired).toBe(true);
    expect(getAddress(ok.guardSigner)).toBe(getAddress(guardSigner));
    // below the line the guard stays optional, and the response still names the guard to offer
    const below = (await prepare("DE", s.address)) as { guardRequired: boolean; guardSigner: Address };
    expect(below.guardRequired).toBe(false);
    expect(getAddress(below.guardSigner)).toBe(getAddress(guardSigner));
  }, 120_000);

  test("B3: the guard refuses without the code; with the emailed code the claim goes through", async () => {
    const s = h.user(7);
    const guard = h.role("guard-signer").address;
    const g = await h.usdgGift(s, "TSLA", 30_000_000n, { guard });
    await h.indexer.once();
    const sig = await s.signMessage({ message: { raw: contactMessage(g.giftId, null, "guarded.recipient@example.org") } });
    await h.svc.link.putContacts({ giftId: g.giftId, senderEmail: null, guardEmail: "guarded.recipient@example.org", signature: sig });
    const to = h.user(8).address;
    const { args, sig: linkSig } = await h.voucher(g.link, { giftId: g.giftId, recipient: to });
    // no guard signature: refused on chain (the relayer's simulation fails, nothing is sent)
    await expect(h.api().claim.submit({ claim: h.wire(args), linkSignature: linkSig })).rejects.toThrow();
    // a wrong code: no signature
    // a stranger cannot ask for codes (the request is signed by the link key)
    await expect(h.api().claim.guard.start({ giftId: g.giftId.toString(), signature: await privateKeyToAccount(generatePrivateKey()).signMessage({ message: { raw: guardStartMessage(g.giftId) } }) })).rejects.toThrow(/not signed by the gift link/);
    await h.api().claim.guard.start({ giftId: g.giftId.toString(), signature: await privateKeyToAccount(g.link).signMessage({ message: { raw: guardStartMessage(g.giftId) } }) });
    const mail = h.email.outbox.at(-1)!;
    expect(mail.to).toBe("guarded.recipient@example.org");
    const code = /\b(\d{6})\b/.exec(mail.text)![1]!;
    const wrong = code === "000000" ? "111111" : "000000";
    // a stranger cannot burn the recipient's tries: without the link's voucher the code is not even checked
    const { sig: strangerSig } = await h.voucher(generatePrivateKey(), { giftId: g.giftId, recipient: to });
    await expect(h.api().claim.guard.verify({ giftId: g.giftId.toString(), code, claim: h.wire(args), linkSignature: strangerSig })).rejects.toThrow(/not signed by the gift link/);
    await expect(h.api().claim.guard.verify({ giftId: g.giftId.toString(), code: wrong, claim: h.wire(args), linkSignature: linkSig })).rejects.toThrow(/code/i);
    const ok = (await h.api().claim.guard.verify({ giftId: g.giftId.toString(), code, claim: h.wire(args), linkSignature: linkSig })) as { guardSignature: Hex };
    // the approval is for this recipient only
    const { args: other } = await h.voucher(g.link, { giftId: g.giftId, recipient: h.user(9).address });
    const otherSig = (await h.voucher(g.link, { giftId: g.giftId, recipient: h.user(9).address })).sig;
    await expect(h.api().claim.submit({ claim: h.wire(other), linkSignature: otherSig, guardSignature: ok.guardSignature })).rejects.toThrow();
    await h.api().claim.submit({ claim: h.wire(args), linkSignature: linkSig, guardSignature: ok.guardSignature });
    expect((await bal(h.token("TSLA"), to)) > 0n).toBe(true);
    expect(h.logs.join("\n")).not.toContain(code);
  }, 120_000);

  test("B3: relayer nonce recovery after another process used the same key", async () => {
    const relayerKey = h.role("relayer");
    const sender = new Sender(h.ctx.chain, relayerKey, "claim-relayer-test");
    const relayer = new ClaimRelayer(h.ctx, sender, h.role("guard-signer"));
    const s = h.user(6);
    const a = await h.usdgGift(s, "TSLA", 20_000_000n);
    const b = await h.usdgGift(s, "TSLA", 20_000_000n);
    const va = await h.voucher(a.link, { giftId: a.giftId, recipient: h.user(9).address });
    await relayer.submit(va.args, va.sig);
    // another process sends two transactions with the same key: the cached nonce is now too low
    await h.send(relayerKey, h.d.usdg, erc20Abi, "approve", [h.d.permit2, 0n]);
    await h.send(relayerKey, h.d.usdg, erc20Abi, "approve", [h.d.permit2, 0n]);
    const vb = await h.voucher(b.link, { giftId: b.giftId, recipient: h.user(9).address });
    const r = await relayer.submit(vb.args, vb.sig);
    expect(r.tx).toMatch(/^0x/);
    expect(Number(await h.ctx.chain.pub.readContract({ address: h.d.escrow, abi: escrowAbi, functionName: "giftState", args: [b.giftId] }))).toBe(3);
  }, 120_000);

  test("B3: sponsor-svc signs only calldata inside the policy (Backend 4)", async () => {
    const sponsor = h.svc.sponsor!;
    expect(sponsor).toBeTruthy();
    const s = h.user(6);
    const owners = [`0x${"00".repeat(12)}${h.user(10).address.slice(2).toLowerCase()}` as Hex];
    const acct = await h.ctx.chain.pub.readContract({ address: h.ctx.s.aa!.accountFactory, abi: factoryAbi, functionName: "getAddress", args: [owners, 0n] });
    const g = await h.usdgGift(s, "TSLA", 20_000_000n);
    const exec = (target: Address, data: Hex, value = 0n) => encodeFunctionData({ abi: accountAbi, functionName: "execute", args: [target, value, data] });
    const transfer = encodeFunctionData({ abi: erc20TransferAbi, functionName: "transfer", args: [h.user(11).address, 1n] });
    const initCode = `${h.ctx.s.aa!.accountFactory}${encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [owners, 0n] }).slice(2)}` as Hex;
    const op = (callData: Hex, init: Hex = initCode): UserOp => ({ sender: acct, nonce: 0n, initCode: init, callData, callGasLimit: 200_000n, verificationGasLimit: 600_000n, preVerificationGas: 60_000n, maxFeePerGas: 1_000_000_000n, maxPriorityFeePerGas: 1_000_000n, paymasterAndData: "0x", signature: "0x" });
    // before the account has received a gift: refused
    await expect(sponsor.sign(op(exec(h.d.usdg, transfer)))).rejects.toThrow(/received a gift/);
    await keep(g.link, g.giftId, acct);
    await h.indexer.once();
    // outside the policy
    const refused: [string, Hex, Hex?][] = [
      ["approve to a stranger", exec(h.d.usdg, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [h.user(11).address, 1n] }))],
      ["approve to the escrow", exec(h.token("TSLA"), encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [h.d.escrow, 1n] }))],
      ["transferFrom", exec(h.d.usdg, encodeFunctionData({ abi: erc20Abi, functionName: "transferFrom", args: [h.user(11).address, acct, 1n] }))],
      ["unknown target", exec(h.user(11).address, "0x")],
      ["ETH value", exec(h.d.usdg, transfer, 1n)],
      ["escrow cancel", exec(h.d.escrow, encodeFunctionData({ abi: escrowAbi, functionName: "cancel", args: [1n] }))],
      ["unlisted token", exec(h.d.permit2, transfer)],
      ["not an execute", encodeFunctionData({ abi: erc20TransferAbi, functionName: "transfer", args: [h.user(11).address, 1n] })],
      ["other factory", exec(h.d.usdg, transfer), `${h.user(11).address}${"00".repeat(4)}` as Hex],
    ];
    for (const [why, data, init] of refused) await expect(sponsor.sign(op(data, init)), why).rejects.toBeInstanceOf(SponsorRefused);
    // audit 2026-12-21: only passkey accounts the factory makes are sponsored, never another contract or a plain key
    await expect(sponsor.sign({ ...op(exec(h.d.usdg, transfer), "0x"), sender: h.d.escrow })).rejects.toThrow(/passkey accounts made by the account factory/);
    await expect(sponsor.sign({ ...op(exec(h.d.usdg, transfer), "0x"), sender: h.user(11).address })).rejects.toThrow(/passkey accounts made by the account factory/);
    const otherOwners = [`0x${"00".repeat(12)}${h.user(11).address.slice(2).toLowerCase()}` as Hex];
    const otherInit = `${h.ctx.s.aa!.accountFactory}${encodeFunctionData({ abi: factoryAbi, functionName: "createAccount", args: [otherOwners, 0n] }).slice(2)}` as Hex;
    await expect(sponsor.sign(op(exec(h.d.usdg, transfer), otherInit))).rejects.toThrow(/does not make this account/);
    // inside: a transfer out, a card call, a backup owner
    const ok = await sponsor.sign(op(exec(h.d.usdg, transfer)));
    expect(ok.paymasterAndData.toLowerCase().startsWith(h.ctx.s.aa!.paymaster!.toLowerCase())).toBe(true);
    expect(ok.kinds).toEqual(["transfer-out"]);
    // S-027: an approve for Permit2 (a gift) or the CardRedeemer (a card conversion), under the same limits
    const toPermit2 = await sponsor.sign(op(exec(h.d.usdg, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [h.d.permit2, 2n ** 256n - 1n] }))));
    expect(toPermit2.kinds).toEqual(["approve"]);
    const toRedeemer = await sponsor.sign(op(exec(h.token("TSLA"), encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [h.d.redeemer, 10n ** 18n] }))));
    expect(toRedeemer.kinds).toEqual(["approve"]);
    // 10 operations per account per day, approves included
    for (let i = 3; i < 10; i++) await sponsor.sign(op(exec(h.d.usdg, transfer)));
    await expect(sponsor.sign(op(exec(h.d.usdg, transfer)))).rejects.toThrow(/10 sponsored operations/);
    // budget and the exit floor (fresh limits on a fresh ledger day are not needed: a separate instance with tight limits)
    await h.ctx.db`delete from sponsor_ledger`;
    const tight = new SponsorService(h.ctx, h.role("paymaster-signer"), { dailyBudgetWei: 1n, exitFloorWei: 0n, validS: 600 });
    await expect(tight.sign(op(exec(h.d.usdg, transfer)))).rejects.toThrow(/budget/);
    const floor = new SponsorService(h.ctx, h.role("paymaster-signer"), { dailyBudgetWei: 10n ** 20n, exitFloorWei: 10n ** 22n, validS: 600 });
    await expect(floor.sign(op(exec(h.d.redeemer, encodeFunctionData({ abi: (await import("../../packages/abi/generated.ts")).redeemerAbi, functionName: "cancelQueued", args: [1n] }))))).rejects.toThrow(/reserve/);
    await expect(floor.sign(op(exec(h.d.usdg, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [h.d.permit2, 1n] }))))).rejects.toThrow(/reserve/); // an approve is not an exit
    expect((await floor.sign(op(exec(h.d.usdg, transfer)))).kinds).toEqual(["transfer-out"]); // the reserve is for exits
    // audit: a signature asked for with inflated gas and never sent holds the budget only until it expires
    await h.ctx.db`delete from sponsor_ledger`;
    await h.ctx.redis.del(`${h.ctx.kp}sponsor:open`);
    // audit 2026-12-21: inflated gas fields are refused outright (they paid the budget to the submitter's beneficiary)
    const greedy = { ...op(exec(h.d.usdg, transfer)), callGasLimit: 9_000_000n, maxFeePerGas: 1_000_000_000n };
    await expect(sponsor.sign(greedy)).rejects.toThrow(/gas limits/);
    await expect(sponsor.sign({ ...op(exec(h.d.usdg, transfer)), preVerificationGas: 4_000_000n })).rejects.toThrow(/gas limits/);
    await expect(sponsor.sign({ ...op(exec(h.d.usdg, transfer)), maxFeePerGas: 100_000_000_000n, maxPriorityFeePerGas: 100_000_000_000n })).rejects.toThrow(/priority fee/);
    // the largest operation the bounds allow, against a budget it fills: held until its signature expires
    const gp = await h.ctx.chain.pub.getGasPrice();
    const biggest = { ...op(exec(h.d.usdg, transfer)), callGasLimit: 1_000_000n, verificationGasLimit: 3_000_000n, preVerificationGas: 1_000_000n, maxFeePerGas: gp * 4n, maxPriorityFeePerGas: 1n };
    const short = new SponsorService(h.ctx, h.role("paymaster-signer"), { dailyBudgetWei: 11_000_000n * gp * 4n + 1n, exitFloorWei: 0n, validS: 60 });
    await short.sign(biggest);
    await expect(short.sign(op(exec(h.d.usdg, transfer)))).rejects.toThrow(/budget/);
    await h.warp(61);
    expect((await short.sign(op(exec(h.d.usdg, transfer)))).kinds).toEqual(["transfer-out"]); // settled to zero
    const [row] = await h.ctx.db`select gas_wei::text as w from sponsor_ledger order by id limit 1`;
    expect(row.w).toBe("0");
  }, 120_000);

  // ------------------------------------------------------------------ F2, F7

  test("F2: a stock already held, no swap; claimed as stock", async () => {
    const s = h.user(7);
    const nvda = h.token("NVDA");
    await h.giveStock("NVDA", s.address, 10n ** 18n);
    await h.approvePermit2(s, nvda);
    const g = await h.stockGift(s, "NVDA", 4n * 10n ** 17n);
    const to = h.user(12).address;
    const before = await bal(nvda, to);
    await keep(g.link, g.giftId, to);
    expect((await bal(nvda, to)) - before).toBe(4n * 10n ** 17n);
  }, 120_000);

  test("F7: cancel sends the gift back to the sender; a claim after cancel fails; a cancel after claim reverts", async () => {
    const s = h.user(8);
    await h.giveUsdg(s.address, 1_000_000_000n);
    await h.approvePermit2(s, h.d.usdg);
    const tsla = h.token("TSLA");
    const g = await h.usdgGift(s, "TSLA", 20_000_000n);
    const before = await bal(tsla, s.address);
    await h.send(s, h.d.escrow, escrowAbi, "cancel", [g.giftId]);
    expect((await bal(tsla, s.address)) > before).toBe(true);
    await expect(keep(g.link, g.giftId, h.user(12).address)).rejects.toThrow();
    const g2 = await h.usdgGift(s, "TSLA", 20_000_000n);
    await keep(g2.link, g2.giftId, h.user(12).address);
    await expect(h.send(s, h.d.escrow, escrowAbi, "cancel", [g2.giftId])).rejects.toThrow();
    await h.indexer.once();
    expect(((await h.api().gift.status({ giftId: g.giftId.toString() })) as { state: string }).state).toBe("CANCELLED");
    expect(((await h.api().gift.status({ giftId: g2.giftId.toString() })) as { state: string }).state).toBe("CLAIMED");
  }, 120_000);

  // ------------------------------------------------------------------ B5, F10

  test("F10 + B5: send it for me: on the day the link is emailed and the stored secret is deleted; remind me", async () => {
    const s = h.user(9);
    const notifier = buildNotifier(h.ctx);
    const g = await h.usdgGift(s, "TSLA", 30_000_000n, { notBeforeS: 600 });
    await h.indexer.once();
    // the link has to open this gift
    await expect(h.api().gift.schedule({ giftId: g.giftId.toString(), mode: "send", sendAt: String(g.notBefore), email: "friend@example.org", linkSecret: `0x${"ab".repeat(32)}` })).rejects.toThrow(/link/);
    await h.api().gift.schedule({ giftId: g.giftId.toString(), mode: "send", sendAt: String(g.notBefore), email: "friend@example.org", linkSecret: g.link });
    const rowSql = () => h.ctx.db`select link_secret_ct, recipient_email_ct, sent_at from scheduled_sends s join gifts g on g.id = s.gift_id where g.chain_gift_id = ${g.giftId.toString()}`;
    let row = (await rowSql())[0]!;
    expect(row.link_secret_ct).not.toBeNull();
    expect(Buffer.from(row.link_secret_ct).toString("hex")).not.toContain(g.link.slice(2));
    expect(Buffer.from(row.recipient_email_ct).toString("latin1")).not.toContain("friend@");
    expect(await notifier.sendDue()).toBe(0); // not yet the day
    await h.warp(601);
    expect(await notifier.sendDue()).toBe(1);
    const mail = h.email.outbox.at(-1)!;
    expect(mail.kind).toBe("scheduled-send");
    expect(mail.text).toContain(`/g/${g.giftId}#${g.link.slice(2)}`);
    expect(mail.text).toContain("Not affiliated");
    row = (await rowSql())[0]!;
    expect(row.link_secret_ct).toBeNull();
    expect(row.sent_at).not.toBeNull();
    expect(await notifier.sendDue()).toBe(0); // never twice
    // a claim straight from the emailed link works
    await keep(g.link, g.giftId, h.user(12).address);
    // remind me: signed by the link, the secret never leaves the sender
    const g2 = await h.usdgGift(s, "TSLA", 20_000_000n, { notBeforeS: 300 });
    await h.indexer.once();
    const sendAt = BigInt(g2.notBefore);
    const sig = await privateKeyToAccount(g2.link).signMessage({ message: { raw: scheduleMessage(g2.giftId, "remind", sendAt, keccak256(encodePacked(["string"], ["sender.nine@example.org"]))) } });
    await h.api().gift.schedule({ giftId: g2.giftId.toString(), mode: "remind", sendAt: sendAt.toString(), email: "sender.nine@example.org", signature: sig });
    await h.warp(301);
    expect(await notifier.sendDue()).toBe(1);
    expect(h.email.outbox.at(-1)!.kind).toBe("remind-me");
    expect(h.email.outbox.at(-1)!.text).not.toContain(g2.link.slice(2));
    const all = h.logs.join("\n");
    expect(all).not.toContain(g.link.slice(2));
    expect(all).not.toContain(g2.link.slice(2));
    expect(all).not.toContain("friend@example.org");
    await h.ensureOpen();
  }, 180_000);

  // ------------------------------------------------------------------ E2

  test("E2: stats.public counts gifts, distinct people, cards, and flags sender-equals-recipient; status page", async () => {
    const s = h.user(6);
    const g = await h.usdgGift(s, "TSLA", 20_000_000n);
    await keep(g.link, g.giftId, s.address); // to the sender's own address
    await h.indexer.once();
    const st = (await h.api().stats.public()) as { gifts: { paid: number; claimed: number; refunded: number }; distinctSenders: number; distinctRecipients: number; flags: { senderEqualsRecipient: number } };
    expect(st.gifts.paid).toBeGreaterThan(5);
    expect(st.gifts.claimed).toBeGreaterThan(3);
    expect(st.distinctSenders).toBeGreaterThanOrEqual(4);
    expect(st.flags.senderEqualsRecipient).toBe(1);
    const page = await fetch(`${h.apiUrl}/status`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Giftavo status");
    expect(html).toContain("TSLA");
    expect(html).toContain("Not affiliated");
    const j = (await (await fetch(`${h.apiUrl}/status.json`)).json()) as { tokens: { ticker: string; regime: string }[] };
    expect(j.tokens.find((t) => t.ticker === "TSLA")?.regime).toBe("LIVE");
  }, 120_000);

  // ------------------------------------------------------------------ F11, B1 (these pause tokens and move the clock)

  test("F11: pause flag up and a scheduled multiplier change: guardian sets BUY_PAUSED; Keep continues; raw shown in new units", async () => {
    const s = h.user(7);
    const nvda = h.token("NVDA");
    const spy = h.token("SPY");
    const open = await h.usdgGift(s, "NVDA", 20_000_000n);
    const expMax = Number(await h.ctx.chain.pub.readContract({ address: h.d.escrow, abi: escrowAbi, functionName: "expiryMax" }));
    const spyGift = await h.usdgGift(s, "SPY", 20_000_000n, { expiryS: expMax - 60 });
    await h.send(h.deployer, nvda, mockStockTokenAbi, "setOraclePaused", [true]);
    expect((await h.svc.price.view(nvda)).label).toBe("PAUSED");
    // F2 works in any regime: a stock already held needs no swap or feed (status is still ACTIVE here)
    await h.giveStock("NVDA", s.address, 10n ** 18n);
    await h.approvePermit2(s, nvda);
    await h.stockGift(s, "NVDA", 2n * 10n ** 17n);
    await h.indexer.once();
    expect(await status(nvda)).toBe("BUY_PAUSED");
    expect(h.sink.sent.some((a) => a.key === `pauseflag:${nvda}`)).toBe(true);
    // BUY_PAUSED blocks new gifts of that token, by USDG or as stock (Backend 2)
    await expect(prepare("DE", s.address, "NVDA")).rejects.toThrow(/cannot be gifted/);
    await expect(h.stockGift(s, "NVDA", 2n * 10n ** 17n)).rejects.toThrow(/cannot be gifted/);
    await keep(open.link, open.giftId, h.user(12).address); // Keep is never gated
    await h.send(h.deployer, nvda, mockStockTokenAbi, "setOraclePaused", [false]);
    // scheduled multiplier change on SPY: seen as soon as it is announced
    const window = Number(await h.ctx.chain.pub.readContract({ address: h.d.router, abi: routerAbi, functionName: "multiplierWindow" }));
    const eff = (await h.now()) + window + 600;
    expect(eff + window).toBeLessThan(spyGift.expiry);
    await h.send(h.deployer, spy, mockStockTokenAbi, "updateMultiplier", [2n * 10n ** 18n, BigInt(eff)]);
    await h.indexer.once();
    expect(await status(spy)).toBe("BUY_PAUSED");
    const before = (await h.api("DE").claim.preview({ giftId: spyGift.giftId.toString() })) as { legs: { raw: string; uiAmount: string }[] };
    await h.warp(eff - (await h.now()) + 1);
    const after = (await h.api("DE").claim.preview({ giftId: spyGift.giftId.toString() })) as { legs: { raw: string; uiAmount: string }[] };
    expect(after.legs[0]!.raw).toBe(before.legs[0]!.raw);
    expect(BigInt(after.legs[0]!.uiAmount)).toBe(2n * BigInt(before.legs[0]!.uiAmount));
    await keep(spyGift.link, spyGift.giftId, h.user(12).address);
    await h.ensureOpen();
  }, 180_000);

  test("B1: the sentinel fires on an injected double-apply and the guardian tightens", async () => {
    const tsla = h.token("TSLA");
    const feed = h.d.feeds[h.d.tickers.indexOf("TSLA")]!;
    const r = await h.ctx.chain.pub.readContract({ address: feed, abi: aggregatorAbi, functionName: "latestRoundData" });
    const t = await h.now();
    // a feed that applies a 2:1 multiplier the token also applies: the reference doubles against the pool
    await h.send(h.deployer, feed, mockFeedAbi, "set", [r[1] * 2n, BigInt(t), BigInt(t)]);
    const v = await h.svc.price.view(tsla);
    expect(v.label).toBe("LIVE");
    expect(v.sentinel).toBe(true);
    await h.indexer.once();
    expect(h.sink.sent.some((a) => a.key === `sentinel:${tsla}` && a.severity === "page")).toBe(true);
    expect(await status(tsla)).toBe("BUY_PAUSED");
    // tighten only: nothing in the services can set it back
    await h.indexer.once();
    expect(await status(tsla)).toBe("BUY_PAUSED");
  }, 120_000);

  test("B1: the sentinel's second comparison, the issuer's public price (Backend 10)", async () => {
    const nvda = h.token("NVDA");
    const plain = await new PriceService(h.ctx, null).view(nvda);
    expect(plain.issuerPrice).toBeNull(); // test chains: no issuer comparison
    expect(plain.sentinel).toBe(false);
    const ref = plain.refPrice!;
    const t = await h.now();
    const at = new Date(t * 1000).toISOString();
    const dec = (x: bigint) => `${x / 10n ** 18n}.${(x % 10n ** 18n).toString().padStart(18, "0")}`;
    const issuerAt = (p: bigint) => new IssuerPrices(async () => JSON.stringify({ quotes: [{ tokenBid: dec(p), tokenAsk: dec(p), generatedAt: at }] }));
    // within 2% of the feed: quiet
    const near = await new PriceService(h.ctx, issuerAt((ref * 1015n) / 1000n)).view(nvda);
    expect([near.issuerGapBps! > 100, near.sentinel]).toEqual([true, false]);
    // the issuer 3% away while the pool agrees with the feed: the sentinel fires on the issuer alone
    const far = await new PriceService(h.ctx, issuerAt((ref * 1030n) / 1000n)).view(nvda);
    expect(far.label).toBe("LIVE");
    expect(far.gapBps! < 200).toBe(true);
    expect([far.issuerGapBps! > 200, far.sentinel]).toEqual([true, true]);
    // an unreadable issuer never fires it
    const down = await new PriceService(h.ctx, new IssuerPrices(async () => null)).view(nvda);
    expect([down.issuerPrice, down.sentinel]).toEqual([null, false]);
  }, 120_000);

  test("B1: regime parity with the contract (LIVE, HELD in session, HELD closed, STALE)", async () => {
    const tokens = ["GOOGL", "META", "QQQ"].map((x) => h.token(x));
    // test chains deploy always open (N-031): this test is the clock-jump test of the real calendar, so it puts the
    // exact spec calendar (the mainnet one) on its tokens through the timelock first, and puts always open back after
    const timelock = getAddress(await h.ctx.chain.pub.readContract({ address: h.d.registry, abi: registryAbi, functionName: "timelock" }));
    await h.rpc("anvil_impersonateAccount", [timelock]);
    await h.rpc("anvil_setBalance", [timelock, toHex(10n ** 20n)]);
    const tw = createWalletClient({ chain: h.ctx.chain.chain, transport: http(h.ctx.s.rpc, { timeout: 60_000 }) });
    const setCal = async (openHours: bigint, list: { start: bigint; end: bigint }[]) => {
      for (const tk of tokens) {
        const tx = await tw.writeContract({ account: timelock, chain: h.ctx.chain.chain, address: h.d.registry, abi: registryAbi, functionName: "setCalendar", args: [tk, openHours, list] });
        expect((await h.ctx.chain.pub.waitForTransactionReceipt({ hash: tx })).status).toBe("success");
      }
    };
    const before = (await h.ctx.chain.pub.readContract({ address: h.d.registry, abi: registryAbi, functionName: "config", args: [tokens[0]!] })).openHours;
    const beforeList = await h.ctx.chain.pub.readContract({ address: h.d.registry, abi: registryAbi, functionName: "closures", args: [tokens[0]!] });
    await setCal(OPEN_HOURS, closures().map((c) => ({ start: BigInt(c.start), end: BigInt(c.end) })));
    try {
    const check = async (want: string) => {
      const now = await h.now();
      for (const tk of tokens) {
        const v = await h.svc.price.view(tk);
        const onChain = REGIME[Number(await h.ctx.chain.pub.readContract({ address: h.d.router, abi: routerAbi, functionName: "regime", args: [tk] }))];
        const open = await h.ctx.chain.pub.readContract({ address: h.d.registry, abi: registryAbi, functionName: "isOpen", args: [tk, BigInt(now)] });
        expect(v.label as string).toBe(onChain!);
        expect(v.label as string).toBe(want);
        expect(v.open).toBe(open);
        expect(isOpen(now)).toBe(open);
      }
    };
    await h.ensureOpen();
    await check("LIVE");
    const live = (await h.svc.price.view(tokens[0]!)).liveMaxAge;
    await h.warp(live + 1); // still inside the session, price too old for LIVE
    await check("HELD");
    // the next Saturday at noon UTC, prices fresh: the market is closed
    let t = await h.now();
    t += ((6 - new Date(t * 1000).getUTCDay() + 7) % 7 || 7) * 86_400;
    t = t - (t % 86_400) + 12 * 3_600;
    await h.rpc("evm_setNextBlockTimestamp", [t]);
    await h.mine();
    await h.freshPrices();
    await check("HELD");
    const maxHeld = Number(await h.ctx.chain.pub.readContract({ address: h.d.router, abi: routerAbi, functionName: "maxHeldAge" }));
    await h.warp(maxHeld + 1);
    // the sequencer feed stays up (refresh only it): the feeds' age alone decides
    if (h.d.sequencerFeed !== "0x0000000000000000000000000000000000000000") await h.send(h.deployer, h.d.sequencerFeed, mockFeedAbi, "set", [0n, BigInt((await h.now()) - 3_600), BigInt(await h.now())]);
    await check("STALE");
    } finally {
      await setCal(before, beforeList.map((c) => ({ start: BigInt(c.start), end: BigInt(c.end) })));
      await h.rpc("anvil_stopImpersonatingAccount", [timelock]);
    }
  }, 180_000);
});
