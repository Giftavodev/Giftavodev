/**
 * The API (Backend 7): tRPC v11, every procedure the spec lists, on port 9787. Amounts travel as decimal strings
 * (USDG 6 decimals, stock raw 18). The caller's country comes from the edge's header (geofence); a device id, when
 * the app sends one, from x-device-id (card caps). The claim page also works with no API at all (static bundle).
 */
import { initTRPC, TRPCError } from "@trpc/server";
import { z } from "zod";
import type { SenderProof } from "../services/sender-proof.ts";
import { encodeFunctionData, getAddress, keccak256, toHex, type Address, type Hex } from "viem";
import { escrowAbi, groupAbi, recurringAbi, registryAbi, erc8056Abi } from "../../packages/abi/generated.ts";
import { BLOCKED_COUNTRIES } from "../../packages/config/geofence.ts";
import { legsHash, SPEND_ALL, type ClaimArgs } from "../lib/eip712.ts";
import { usdgGiftTypedData, stockGiftTypedData, randomNonce, permit2Domain, type BuyLeg } from "../lib/permit2.ts";
import { factoryAbi, passkeyOwner, type UserOp } from "../lib/aa.ts";
import { chainNow } from "../lib/chain.ts";
import { b } from "../db/db.ts";
import { history, verifyHistoryRequest, HistoryRefused } from "../services/history.ts";
import { PriceService } from "../services/price-svc.ts";
import { PolicyRefused, type PolicyService } from "../services/policy-svc.ts";
import { LinkError, type LinkService } from "../services/link-svc.ts";
import { GuardError, RelayError, type ClaimRelayer } from "../services/claim-relayer.ts";
import { CardRefused, type CardOrderService } from "../services/card-order-svc.ts";
import { SponsorRefused, type SponsorService } from "../services/sponsor-svc.ts";
import { publicStats } from "../services/stats.ts";
import { giftByChainId, giftRowId } from "../services/gifts.ts";
import type { Ctx } from "../lib/ctx.ts";

export type Services = {
  ctx: Ctx;
  price: PriceService;
  policy: PolicyService;
  link: LinkService;
  relayer: ClaimRelayer;
  card: CardOrderService;
  sponsor: SponsorService | null;
};

export type ReqCtx = { svc: Services; country: string | null; device: string | null };

// errors never carry the server's stack trace to a visitor (giftavo.org is public, N-032): message and code only
const t = initTRPC.context<ReqCtx>().create({
  isDev: false,
  errorFormatter: ({ shape }) => ({ ...shape, data: { code: shape.data.code, httpStatus: shape.data.httpStatus } }),
});

/** The email-code guard the registry names (S-035); read once per process (it changes only by a timelock setSettings,
 *  after which the services restart, RUNBOOKS 4). */
const guardSignerCache = new Map<Address, Address>();
async function guardSignerOf(c: Ctx): Promise<Address> {
  let g = guardSignerCache.get(c.d.registry);
  if (!g) guardSignerCache.set(c.d.registry, (g = getAddress(await c.chain.pub.readContract({ address: c.d.registry, abi: registryAbi, functionName: "guardSigner" }))));
  return g;
}

/** Every bigint in an answer becomes a decimal string. */
export function ser<T>(v: T): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(ser);
  if (v instanceof Date) return v.toISOString();
  if (v instanceof Uint8Array) return toHex(v);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, ser(x)]));
  return v;
}

const errs = [PolicyRefused, LinkError, GuardError, RelayError, CardRefused, SponsorRefused];
const guarded = t.middleware(async ({ next }) => {
  const r = await next();
  if (!r.ok && errs.some((E) => r.error.cause instanceof E)) {
    throw new TRPCError({ code: r.error.cause instanceof RelayError ? "CONFLICT" : "FORBIDDEN", message: r.error.cause!.message, cause: r.error.cause });
  }
  return r;
});
const p = t.procedure.use(guarded);

const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((a) => getAddress(a));
const hex = z.string().regex(/^0x([0-9a-fA-F]{2})*$/).transform((h) => h as Hex);
const b32 = z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform((h) => h as Hex);
const big = z.string().regex(/^\d{1,78}$/).transform((s) => BigInt(s));
/** The wallet's 24-hour sender proof (sender-proof.ts); optional in the schema so a missing one gets the plain refusal. */
const senderProof = z.object({ validUntil: big, signature: hex }).optional();
const claimArgs = z.object({
  giftId: big,
  recipient: addr,
  cardUsdg: big,
  orderHash: b32,
  sellOrder: z.array(big).max(5),
  sellPools: z.array(b32).max(5),
  sellLimit: big,
  fallbackKeep: z.boolean(),
  deadline: big,
});
const orderPermit = z.object({ orderHash: b32, recipient: addr, cardUsdg: big, validUntil: big, signature: hex });
const userOp = z.object({
  sender: addr,
  nonce: big,
  initCode: hex,
  callData: hex,
  callGasLimit: big,
  verificationGasLimit: big,
  preVerificationGas: big,
  maxFeePerGas: big,
  maxPriorityFeePerGas: big,
  paymasterAndData: hex,
  signature: hex,
});

/** The phase switch (N-026): what a phase has not opened is refused here; exits are never switched (Backend 0). */
function closed(what: string): TRPCError {
  return new TRPCError({ code: "FORBIDDEN", message: `${what} is not open yet` });
}
function checkGiftPhase(svc: Services, o: { legs: number; usdg: bigint; guard: Address }) {
  const ph = svc.ctx.s.phase;
  if (o.legs > 1 && !ph.formats.bundle) throw closed("A bundle gift");
  if (o.legs === 1 && !ph.formats.single) throw closed("A single gift");
  checkAmountPhase(svc, o.usdg);
  if (getAddress(o.guard) !== "0x0000000000000000000000000000000000000000" && !ph.guard) throw closed("The email-code guard");
}
function checkAmountPhase(svc: Services, usdg: bigint) {
  const ph = svc.ctx.s.phase;
  const cents = usdg / 10_000n;
  if (cents > BigInt(ph.giftMaxCents)) throw new TRPCError({ code: "BAD_REQUEST", message: `The gift limit is $${ph.giftMaxCents / 100} for now` });
}

async function claimView(svc: Services, giftId: bigint, country: string | null) {
  const ctx = svc.ctx;
  await giftRowId(ctx, giftId);
  const g = await ctx.chain.pub.readContract({ address: ctx.d.escrow, abi: escrowAbi, functionName: "gift", args: [giftId] });
  if (Number(g.state) === 0) throw new TRPCError({ code: "NOT_FOUND", message: "unknown gift" });
  const legs = await ctx.chain.pub.readContract({ address: ctx.d.escrow, abi: escrowAbi, functionName: "giftLegs", args: [giftId] });
  let total = 0n;
  let priced = true;
  const out = [];
  for (const l of legs) {
    const v = await svc.price.view(l.token).catch(() => null);
    const mult = await ctx.chain.pub.readContract({ address: l.token, abi: erc8056Abi, functionName: "uiMultiplier" });
    const usd = v?.refPrice ? PriceService.usdOf(l.raw, v.refPrice) : null;
    if (usd === null) priced = false;
    else total += usd;
    out.push({ token: l.token, ticker: v?.ticker ?? "?", raw: l.raw, uiAmount: (l.raw * mult) / 10n ** 18n, regime: v?.label ?? "STALE", sell: v?.sell ?? false, usdg: usd });
  }
  const region = (country ?? "").toUpperCase();
  const regionOk = /^[A-Z]{2}$/.test(region) && !BLOCKED_COUNTRIES.has(region);
  const spend = ctx.s.cardSpend && regionOk && out.every((l) => l.sell) && (await svc.card.catalog(region).catch(() => [])).length > 0;
  return {
    giftId,
    state: ["NONE", "PENDING_BUY", "OPEN", "CLAIMED", "CANCELLED", "REFUNDED"][Number(g.state)],
    notBefore: Number(g.notBefore),
    expiry: Number(g.expiry),
    guarded: g.guard !== "0x0000000000000000000000000000000000000000",
    claimKey: g.claimKey,
    legs: out,
    valueUsdg: priced ? total : null,
    regionAllowed: regionOk,
    spendAvailable: spend,
    meta: await svc.link.meta(giftId),
  };
}

export const appRouter = t.router({
  catalog: t.router({
    tokens: p.query(async ({ ctx }) => {
      const views = await Promise.all(ctx.svc.price.tokens.map((tk) => ctx.svc.price.view(tk)));
      const [min, max] = await Promise.all([
        ctx.svc.ctx.chain.pub.readContract({ address: ctx.svc.ctx.d.registry, abi: registryAbi, functionName: "giftUsdgMin" }),
        ctx.svc.ctx.chain.pub.readContract({ address: ctx.svc.ctx.d.registry, abi: registryAbi, functionName: "giftUsdgMax" }),
      ]);
      return ser(views.filter((v) => v.status === "ACTIVE").map((v) => ({ token: v.token, ticker: v.ticker, regime: v.label, reason: v.reason, open: v.open, buy: v.buy, refPrice: v.refPrice, poolPrice: v.poolPrice, feedUpdatedAt: v.feedUpdatedAt, uiMultiplier: v.uiMultiplier, poolId: v.pool ? ctx.svc.price.poolIdOf(v.pool) : null, limits: { minUsdg: min, maxUsdg: max, maxUsdgPerSwap: v.maxUsdgPerSwap } })));
    }),
  }),
  quote: t.router({
    gift: p.input(z.object({ sender: addr, legs: z.array(z.object({ token: addr, usdg: big })).min(1).max(5) })).query(async ({ ctx, input }) => ser(await ctx.svc.price.quoteGift(input.sender, input.legs))),
  }),
  gift: t.router({
    /** Runs geofence, screening and velocity; answers with an EntryPermit and the Permit2 message to sign. */
    prepare: p
      .input(
        z.object({
          sender: addr,
          claimKey: addr,
          notBefore: big,
          expiry: big,
          guard: addr.optional(),
          scheduled: z.enum(["send", "remind"]).optional(),
          usdgLegs: z.array(z.object({ token: addr, usdg: big, minRawOut: big, poolId: b32 })).max(5).optional(),
          buyAtOpen: z.boolean().optional(),
          stockLegs: z.array(z.object({ token: addr, raw: big })).max(5).optional(),
          senderProof,
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const s = ctx.svc;
        // the phase switch first, before any chain or policy call (N-026)
        const nLegs = input.usdgLegs?.length || input.stockLegs?.length || 0;
        const usdgTotal = (input.usdgLegs ?? []).reduce((a, l) => a + l.usdg, 0n);
        if (nLegs) checkGiftPhase(s, { legs: nLegs, usdg: usdgTotal, guard: input.guard ?? "0x0000000000000000000000000000000000000000" });
        const d = s.ctx.d;
        const now = await chainNow(s.ctx.chain);
        const deadline = now + 30n * 60n;
        const guard = input.guard ?? ("0x0000000000000000000000000000000000000000" as Address);
        const guardSigner = await guardSignerOf(s.ctx);
        // a guard-required gift names the email-code guard and no other key, or the escrow refuses it (S-035): say so now
        const needGuard = (required: boolean) => {
          if (required && getAddress(guard) !== guardSigner) throw new TRPCError({ code: "BAD_REQUEST", message: `a gift above the guard line must name the email-code guard ${guardSigner}` });
        };
        const gp = { claimKey: input.claimKey, notBefore: input.notBefore, expiry: input.expiry, guard };
        if (input.usdgLegs?.length) {
          const legs: BuyLeg[] = input.usdgLegs;
          const tokens = legs.map((l) => l.token);
          const amounts = legs.map((l) => l.usdg);
          const usd = amounts.reduce((a, x) => a + x, 0n);
          const { permit, guardRequired } = await s.policy.prepareGift({ sender: input.sender, country: ctx.country, tokens, amounts, usd, scheduled: input.scheduled === "send" ? "send" : null, senderProof: input.senderProof as SenderProof | undefined });
          needGuard(guardRequired);
          const { flat, spread } = await s.policy.fees(input.sender, usd);
          const total = usd + flat + spread;
          const typed = usdgGiftTypedData({ chainId: s.ctx.s.chainId, permit2: d.permit2, escrow: d.escrow, usdg: d.usdg, total, nonce: randomNonce(), deadline, p: gp, legsHash: legsHash(tokens, amounts), legs, buyAtOpen: input.buyAtOpen ?? false });
          return ser({ kind: "usdg", entryPermit: permit, guardRequired, guardSigner, fees: { flat, spread }, permit2: typed, call: "createGiftWithUsdg" });
        }
        if (input.stockLegs?.length) {
          const tokens = input.stockLegs.map((l) => l.token);
          const amounts = input.stockLegs.map((l) => l.raw);
          let usd = 0n;
          for (const l of input.stockLegs) {
            const v = await s.price.view(l.token);
            if (!v.refPrice) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "price unavailable" });
            usd += PriceService.usdOf(l.raw, v.refPrice);
          }
          checkAmountPhase(s, usd);
          const { permit, guardRequired } = await s.policy.prepareGift({ sender: input.sender, country: ctx.country, tokens, amounts, usd, scheduled: input.scheduled === "send" ? "send" : null, senderProof: input.senderProof as SenderProof | undefined });
          needGuard(guardRequired);
          const { flat } = await s.policy.fees(input.sender, usd);
          const permitted = [...input.stockLegs.map((l) => ({ token: l.token, amount: l.raw })), { token: d.usdg, amount: flat }];
          const typed = stockGiftTypedData({ chainId: s.ctx.s.chainId, permit2: d.permit2, escrow: d.escrow, permitted, nonce: randomNonce(), deadline, p: gp, legsHash: legsHash(tokens, amounts) });
          return ser({ kind: "stock", entryPermit: permit, guardRequired, guardSigner, usdValue: usd, fees: { flat }, permit2: typed, call: "createGift" });
        }
        throw new TRPCError({ code: "BAD_REQUEST", message: "a gift needs at least one leg" });
      }),
    putMeta: p
      .input(
        z.object({
          giftId: big,
          noteCt: hex.nullable(),
          design: z.string().max(32),
          senderLabelCt: hex.nullable(),
          signature: hex,
          contacts: z.object({ senderEmail: z.string().max(320).nullable(), guardEmail: z.string().max(320).nullable(), signature: hex }).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        await ctx.svc.link.putMeta(input);
        if (input.contacts) await ctx.svc.link.putContacts({ giftId: input.giftId, ...input.contacts });
        return { ok: true };
      }),
    status: p.input(z.object({ giftId: big })).query(async ({ ctx, input }) => {
      await giftRowId(ctx.svc.ctx, input.giftId);
      const g = await giftByChainId(ctx.svc.ctx, input.giftId);
      if (!g) throw new TRPCError({ code: "NOT_FOUND", message: "unknown gift" });
      return ser({ giftId: g.chainGiftId, state: g.state, format: g.format, notBefore: g.notBefore, expiry: g.expiry, guarded: g.guarded, source: g.source });
    }),
    schedule: p
      .input(z.object({ giftId: big, mode: z.enum(["remind", "send"]), sendAt: big, email: z.string().max(320), linkSecret: b32.optional(), signature: hex.optional() }))
      .mutation(async ({ ctx, input }) => ser(await ctx.svc.link.schedule(input))),
  }),
  claim: t.router({
    preview: p.input(z.object({ giftId: big })).query(async ({ ctx, input }) => {
      const v = await claimView(ctx.svc, input.giftId, ctx.country);
      if (!v.regionAllowed) ctx.svc.policy.geofence(ctx.country); // the same refusal text as gift.prepare
      return ser(v);
    }),
    guard: t.router({
      start: p.input(z.object({ giftId: big, signature: hex })).mutation(async ({ ctx, input }) => {
        ctx.svc.policy.geofence(ctx.country);
        return await ctx.svc.relayer.guardStart(input.giftId, input.signature as Hex);
      }),
      verify: p.input(z.object({ giftId: big, code: z.string().max(12), claim: claimArgs, linkSignature: hex, bindPlan: z.boolean().optional() })).mutation(async ({ ctx, input }) => {
        const guardSignature = await ctx.svc.relayer.guardVerify(input.giftId, input.code, input.claim as ClaimArgs, input.linkSignature as Hex);
        const bindGuardSignature = input.bindPlan ? await ctx.svc.relayer.guardBind(input.giftId, input.claim.recipient) : undefined;
        return { guardSignature, ...(bindGuardSignature ? { bindGuardSignature } : {}) };
      }),
    }),
    submit: p
      .input(z.object({ claim: claimArgs, linkSignature: hex, guardSignature: hex.optional(), orderPermit: orderPermit.optional(), bind: z.object({ planId: big, linkSignature: hex, guardSignature: hex.optional() }).optional() }))
      .mutation(async ({ ctx, input }) => {
        ctx.svc.policy.geofence(ctx.country);
        return ser(await ctx.svc.relayer.submit(input.claim as ClaimArgs, input.linkSignature, input.guardSignature ?? "0x", input.orderPermit, input.bind));
      }),
  }),
  card: t.router({
    catalog: p.query(async ({ ctx }) => {
      const region = ctx.svc.policy.geofence(ctx.country);
      return ser(await ctx.svc.card.catalog(region));
    }),
    quote: p.input(z.object({ productId: z.string().max(64), cardUsdg: big })).query(async ({ ctx, input }) => {
      const region = ctx.svc.policy.geofence(ctx.country);
      return ser(await ctx.svc.card.quote(region, input.productId, input.cardUsdg));
    }),
    order: p
      .input(z.object({ recipient: addr, productId: z.string().max(64), cardUsdg: z.union([big, z.literal("all")]), estimateUsdg: big.optional(), email: z.string().max(320), name: z.string().max(120) }))
      .mutation(async ({ ctx, input }) => {
        const ph = ctx.svc.ctx.s.phase;
        if (!ph.spend) throw closed("Spend as card");
        if (input.cardUsdg !== "all" && !ph.split) throw closed("Split");
        return ser(await ctx.svc.card.order({ ...input, cardUsdg: input.cardUsdg === "all" ? SPEND_ALL : input.cardUsdg, country: ctx.country, device: ctx.device }));
      }),
    status: p.input(z.object({ orderId: z.string().uuid() })).query(async ({ ctx, input }) => ser(await ctx.svc.card.status(input.orderId))),
    cancelQueued: p.input(z.object({ queueId: big })).query(({ ctx, input }) => ctx.svc.card.cancelQueuedPayload(input.queueId)),
  }),
  pot: t.router({
    create: p
      .input(z.object({ organiser: addr, targets: z.array(z.object({ token: addr, weightBps: big, poolId: b32 })).min(1).max(5) }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.svc.ctx.s.phase.formats.chipin) throw closed("Chip-in");
        return ser({ ...(await ctx.svc.policy.preparePot({ organiser: input.organiser, country: ctx.country, tokens: input.targets.map((x) => x.token), weights: input.targets.map((x) => x.weightBps) })), guardSigner: await guardSignerOf(ctx.svc.ctx) });
      }),
    /** The recipient's email for the pot's code guard (S-030), signed by the organiser. */
    putContact: p.input(z.object({ potId: big, guardEmail: z.string().max(320), signature: hex })).mutation(async ({ ctx, input }) => {
      if (!ctx.svc.ctx.s.phase.formats.chipin) throw closed("Chip-in");
      await ctx.svc.link.putPotContact(input);
      return { ok: true };
    }),
    contributePrepare: p.input(z.object({ contributor: addr, potId: big, usdg: big, senderProof })).mutation(async ({ ctx, input }) => {
      const s = ctx.svc.ctx;
      if (!s.s.phase.formats.chipin) throw closed("Chip-in");
      const [pot] = await s.chain.pub.readContract({ address: s.d.group, abi: groupAbi, functionName: "getPot", args: [input.potId] });
      if (Number(pot.state) !== 1) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "this pot is closed" });
      // a contribution is not a gift: the guard rule applies to the pot's gift (set at pot.create)
      const { permit } = await ctx.svc.policy.prepareContribution({ contributor: input.contributor, country: ctx.country, potId: input.potId, usdg: input.usdg, guardRequired: false, senderProof: input.senderProof as SenderProof | undefined });
      const now = await chainNow(s.chain);
      const permit2 = {
        domain: permit2Domain(s.s.chainId, s.d.permit2),
        primaryType: "PermitTransferFrom",
        types: { PermitTransferFrom: [{ name: "permitted", type: "TokenPermissions" }, { name: "spender", type: "address" }, { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }], TokenPermissions: [{ name: "token", type: "address" }, { name: "amount", type: "uint256" }] },
        message: { permitted: { token: s.d.usdg, amount: input.usdg }, spender: s.d.group, nonce: randomNonce(), deadline: now + 1800n },
      };
      return ser({ entryPermit: permit, permit2 });
    }),
    status: p.input(z.object({ potId: big })).query(async ({ ctx, input }) => {
      const s = ctx.svc.ctx;
      const [pot, targets] = await s.chain.pub.readContract({ address: s.d.group, abi: groupAbi, functionName: "getPot", args: [input.potId] });
      return ser({ state: ["NONE", "OPEN", "FINALIZED"][Number(pot.state)], closeAt: pot.closeAt, total: pot.total, contributors: pot.contributors, giftId: pot.giftId, targets });
    }),
  }),
  plan: t.router({
    create: p
      .input(z.object({ sender: addr, rotation: z.array(addr).min(1).max(12), usdgPerPeriod: big, arrivalEmail: z.string().max(320).optional() }))
      .mutation(async ({ ctx, input }) => {
        if (!ctx.svc.ctx.s.phase.formats.monthly) throw closed("Monthly");
        checkAmountPhase(ctx.svc, input.usdgPerPeriod);
        const out = await ctx.svc.policy.preparePlan({ sender: input.sender, country: ctx.country, tokens: input.rotation, usdgPerPeriod: input.usdgPerPeriod });
        if (input.arrivalEmail && /^[^\s@]{1,64}@[^\s@]{1,255}\.[A-Za-z]{2,}$/.test(input.arrivalEmail)) {
          // kept for the sender's next plan; the indexer moves it to the plan id when PlanCreated arrives
          const s = ctx.svc.ctx;
          const sealed = s.vault.seal(input.arrivalEmail.toLowerCase(), `contact:plan-pending:${input.sender}`).toString("base64");
          await s.redis.set(`${s.kp}contact:plan-pending:${input.sender}`, sealed, "EX", 86_400);
        }
        return ser({ ...out, guardSigner: await guardSignerOf(ctx.svc.ctx) });
      }),
    status: p.input(z.object({ planId: big })).query(async ({ ctx, input }) => {
      const s = ctx.svc.ctx;
      const [plan, rotation] = await s.chain.pub.readContract({ address: s.d.recurring, abi: recurringAbi, functionName: "getPlan", args: [input.planId] });
      const next = plan.state === 1 ? await s.chain.pub.readContract({ address: s.d.recurring, abi: recurringAbi, functionName: "nextRunAt", args: [input.planId] }).catch(() => null) : null;
      return ser({ state: ["NONE", "ACTIVE", "ENDED"][Number(plan.state)], runs: plan.runs, count: plan.count, period: plan.period, usdgPerPeriod: plan.usdgPerPeriod, recipient: plan.recipient, nextRunAt: next, rotation });
    }),
    /** The newest open gift under a plan link's claim key, from the indexer (a whole-history log search is refused by RPCs). */
    latestGift: p.input(z.object({ claimKey: addr })).query(async ({ ctx, input }) => {
      const [r] = await ctx.svc.ctx.db`select chain_gift_id from gifts where claim_key = ${b(input.claimKey)} and source = 'PLAN'
        order by (state = 'OPEN') desc, chain_gift_id desc limit 1`;
      return { giftId: r ? String(r.chain_gift_id) : null };
    }),
    cancel: p.input(z.object({ planId: big })).query(({ ctx, input }) => ({ to: ctx.svc.ctx.d.recurring, data: encodeFunctionData({ abi: recurringAbi, functionName: "cancelPlan", args: [input.planId] }) })),
  }),
  account: t.router({
    /** The counterfactual passkey account address (Backend 4); deployment happens with its first outgoing operation. */
    prepare: p.input(z.object({ x: b32, y: b32, credentialId: z.string().max(512) })).mutation(async ({ ctx, input }) => {
      const s = ctx.svc.ctx;
      if (!s.s.aa) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "accounts are not set up on this chain" });
      const owners = [passkeyOwner(BigInt(input.x), BigInt(input.y))];
      const address = await s.chain.pub.readContract({ address: s.s.aa.accountFactory, abi: factoryAbi, functionName: "getAddress", args: [owners, 0n] });
      await s.db`insert into accounts(addr, kind, passkey_cred_id_hash, backup_owner, created_at)
        values (${b(address)}, 'passkey', ${b(keccak256(toHex(input.credentialId)))}, false, now()) on conflict (addr) do nothing`;
      return { address, factory: s.s.aa.accountFactory, owners };
    }),
  }),
  sponsor: t.router({
    sign: p.input(z.object({ userOp })).mutation(async ({ ctx, input }) => {
      if (!ctx.svc.sponsor) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "sponsorship is off: the account pays its own gas" });
      return ser(await ctx.svc.sponsor.sign(input.userOp as UserOp));
    }),
  }),
  stats: t.router({
    public: p.query(async ({ ctx }) => await publicStats(ctx.svc.ctx)),
  }),
  /** The connected address's own gift lists (N-027), read only; a POST so the signature stays out of access logs. */
  history: t.router({
    list: p.input(z.object({ address: addr, ts: big, signature: hex })).mutation(async ({ ctx, input }) => {
      try {
        await verifyHistoryRequest(ctx.svc.ctx, input.address, input.ts, input.signature);
      } catch (e) {
        if (e instanceof HistoryRefused) throw new TRPCError({ code: "UNAUTHORIZED", message: e.message });
        throw e;
      }
      return await history(ctx.svc.ctx, input.address);
    }),
  }),
});

export type AppRouter = typeof appRouter;
export { escrowAbi };
