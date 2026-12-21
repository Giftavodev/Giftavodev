/**
 * sponsor-svc (Backend 4, 5; B3): signs verifying-paymaster sponsorships under the policy, and nothing else.
 *   calldata  must decode, call by call, to one of: a transfer of a registry token or USDG out of the account; an
 *             approve of a registry token or USDG whose spender is Permit2 or the CardRedeemer (owner decision S-027:
 *             a passkey sender's Permit2 approval, a card conversion's transferFrom); a CardRedeemer call; a GiftEscrow
 *             create call; a PerksLock call; adding a backup owner. No ETH value.
 *   who       only accounts that received a gift (Backend 9, "sponsorship is tied to" gifts paid for by a sender)
 *   limits    10 sponsored operations per account per day; a global daily budget; a reserved floor of the paymaster
 *             deposit that only outgoing transfers may draw on, so exits are the last to run dry.
 * The daily budget counts what the paymaster really paid: an operation is reserved at its worst case when signed, then
 * settled to the EntryPoint's actualGasCost once it lands, or to zero once its signature has expired unused, so a
 * signature asked for with inflated gas limits and never sent cannot hold the day's budget.
 * The budget and the floor are deploy settings with no spec value (SPONSOR_DAILY_BUDGET_WEI, SPONSOR_EXIT_FLOOR_WEI;
 * SPEC_NOTES S-025). If sponsor-svc is down, users pay their own gas.
 */
import { TESTNET_SPONSOR } from "../../packages/config/testnet-gas.ts";
import { decodeFunctionData, encodeAbiParameters, concat, erc20Abi, getAddress, parseAbiItem, type Address, type Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { registryAbi, escrowAbi, redeemerAbi } from "../../packages/abi/generated.ts";
import { SPONSOR } from "../../packages/config/limits.ts";
import { accountAbi, entryPointAbi, factoryAbi, paymasterAbi, type UserOp } from "../lib/aa.ts";
import { chainNow } from "../lib/chain.ts";
import { logger } from "../lib/log.ts";
import { b } from "../db/db.ts";
import type { Ctx } from "../lib/ctx.ts";

export class SponsorRefused extends Error {}

/**
 * The runtime code of every account the passkey factory deploys (an ERC-1967 proxy whose implementation sits in the
 * standard slot). Checked against the factory's own initCodeHash on testnet (audit 2026-12-21): only these accounts,
 * pointing at the factory's implementation, are sponsored, so a contract with its own execute() is not.
 */
export const PASSKEY_PROXY_RUNTIME =
  "0x363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3";
export const IMPLEMENTATION_SLOT = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
const factoryImplementationAbi = [{ type: "function", name: "implementation", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" }] as const;

export type CallKind = "transfer-out" | "approve" | "card" | "gift-create" | "perks" | "backup-owner";
type Call = { target: Address; value: bigint; data: Hex };

const userOpEvent = parseAbiItem(
  "event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)",
);
const LOG_SPAN = 5_000n;

const onTestnet = process.env.GIFTAVO_NETWORK === "testnet";
export const SPONSOR_LIMITS = {
  // testnet: the budget file's values (packages/config/testnet-gas.json); elsewhere the defaults below (S-025)
  dailyBudgetWei: BigInt(process.env.SPONSOR_DAILY_BUDGET_WEI ?? (onTestnet ? TESTNET_SPONSOR.dailyBudgetWei.toString() : "500000000000000000")),
  exitFloorWei: BigInt(process.env.SPONSOR_EXIT_FLOOR_WEI ?? (onTestnet ? TESTNET_SPONSOR.exitFloorWei.toString() : "1000000000000000000")),
  validS: 10 * 60,
};

/**
 * Bounds on a sponsored operation's gas fields. The dashboard's own operation (apps/web passkey.js) uses call 400k,
 * verification 2M, pre-verification 400k, a priority fee of 0.001 gwei and a max fee of 3x the gas price + 0.001 gwei.
 * Within them one operation can reserve at most (1M + 3 x 3M + 1M) gas at 4x the gas price + 0.01 gwei.
 */
export const SPONSOR_GAS = {
  callGasMax: 1_000_000n,
  verificationGasMax: 3_000_000n,
  preVerificationGasMax: 1_000_000n,
  priorityFeeMaxWei: 10_000_000n, // 0.01 gwei
  maxFeeTimesGasPrice: 4n,
} as const;

export class SponsorService {
  readonly log = logger("sponsor-svc");
  constructor(
    readonly ctx: Ctx,
    readonly signer: PrivateKeyAccount,
    readonly limits = SPONSOR_LIMITS,
  ) {}

  #implementation?: Promise<Address>;

  /** Refuses a sender that is not a passkey account made by the factory (or, with initCode, not the one it makes). */
  async #passkeyAccount(op: UserOp): Promise<void> {
    const aa = this.aa;
    const pub = this.ctx.chain.pub;
    if (op.initCode !== "0x") {
      const f = decodeFunctionData({ abi: factoryAbi, data: `0x${op.initCode.slice(42)}` as Hex });
      if (f.functionName !== "createAccount") throw new SponsorRefused("unexpected factory call");
      const made = await pub.readContract({ address: aa.accountFactory, abi: factoryAbi, functionName: "getAddress", args: f.args as never });
      if (getAddress(made) !== getAddress(op.sender)) throw new SponsorRefused("the factory call does not make this account");
      return;
    }
    const code = await pub.getCode({ address: op.sender });
    if ((code ?? "0x").toLowerCase() !== PASSKEY_PROXY_RUNTIME) throw new SponsorRefused("only passkey accounts made by the account factory are sponsored");
    this.#implementation ??= pub.readContract({ address: aa.accountFactory, abi: factoryImplementationAbi, functionName: "implementation" });
    const impl = await this.#implementation.catch((e) => {
      this.#implementation = undefined;
      throw e;
    });
    const slot = (await pub.getStorageAt({ address: op.sender, slot: IMPLEMENTATION_SLOT })) ?? "0x";
    if (BigInt(slot) !== BigInt(impl)) throw new SponsorRefused("only passkey accounts on the factory's implementation are sponsored");
  }

  get aa() {
    if (!this.ctx.s.aa?.paymaster) throw new SponsorRefused("sponsorship is not set up on this chain");
    return this.ctx.s.aa as { entryPoint: Address; accountFactory: Address; paymaster: Address };
  }

  /** The account's calls, from execute or executeBatch. Anything else is refused. */
  static calls(callData: Hex): Call[] {
    let f;
    try {
      f = decodeFunctionData({ abi: accountAbi, data: callData });
    } catch {
      throw new SponsorRefused("calldata is not an account execute call");
    }
    if (f.functionName === "execute") return [{ target: f.args[0], value: f.args[1], data: f.args[2] }];
    if (f.functionName === "executeBatch") return f.args[0].map((c) => ({ target: c.target, value: c.value, data: c.data }));
    throw new SponsorRefused(`account function ${f.functionName} is outside the policy`);
  }

  /** One call against the policy (Backend 4). */
  async classify(account: Address, c: Call): Promise<CallKind> {
    if (c.value !== 0n) throw new SponsorRefused("sponsored calls send no ETH");
    const t = getAddress(c.target);
    const d = this.ctx.d;
    if (t === getAddress(account)) {
      const f = this.#decode(accountAbi, c.data);
      if (f === "addOwnerAddress" || f === "addOwnerPublicKey") return "backup-owner";
      throw new SponsorRefused(`account call ${f} is outside the policy`);
    }
    if (t === getAddress(d.redeemer)) {
      this.#decode(redeemerAbi, c.data);
      return "card";
    }
    if (t === getAddress(d.escrow)) {
      const f = this.#decode(escrowAbi, c.data);
      if (f === "createGift" || f === "createGiftWithUsdg") return "gift-create";
      throw new SponsorRefused(`GiftEscrow.${f} is outside the policy`);
    }
    if (d.perksLock && d.perksLock !== "0x0000000000000000000000000000000000000000" && t === getAddress(d.perksLock)) return "perks";
    const isUsdg = t === getAddress(d.usdg);
    const isStock = !isUsdg && (await this.ctx.chain.pub.readContract({ address: d.registry, abi: registryAbi, functionName: "isCanonical", args: [t] }).catch(() => false));
    if (isUsdg || isStock) {
      let f;
      try {
        f = decodeFunctionData({ abi: erc20Abi, data: c.data });
      } catch {
        throw new SponsorRefused("calldata does not decode");
      }
      if (f.functionName === "transfer") return "transfer-out";
      if (f.functionName === "approve") {
        // S-027: only Permit2 (gifts) and the CardRedeemer (card conversions) may be approved, by the account itself
        const spender = getAddress(f.args[0] as Address);
        if (spender === getAddress(d.permit2) || spender === getAddress(d.redeemer)) return "approve";
        throw new SponsorRefused("an approve is sponsored only for Permit2 or the CardRedeemer");
      }
      throw new SponsorRefused("only a transfer out of the account, or an approve for Permit2 or the CardRedeemer, is sponsored for tokens");
    }
    throw new SponsorRefused(`calls to ${t} are outside the policy`);
  }

  #decode(abi: readonly unknown[], data: Hex): string {
    try {
      return decodeFunctionData({ abi: abi as typeof accountAbi, data }).functionName;
    } catch {
      throw new SponsorRefused("calldata does not decode");
    }
  }

  async #receivedGift(account: Address): Promise<boolean> {
    const r = await this.ctx.db`select 1 from claims where recipient = ${b(account)} limit 1`;
    return r.length > 0;
  }

  get #openKey() {
    return `${this.ctx.kp}sponsor:open`;
  }

  /** Settles signed operations: landed ones to their actual cost, expired unused ones to zero. */
  async settle(): Promise<void> {
    const aa = this.aa;
    const open = await this.ctx.redis.hgetall(this.#openKey);
    const entries = Object.entries(open).map(([h, v]) => {
      const [blk, vu] = v.split(":");
      return { h: h as Hex, block: BigInt(blk!), validUntil: Number(vu) };
    });
    if (entries.length === 0) return;
    const head = await this.ctx.chain.pub.getBlock({ blockTag: "latest" });
    const landed = new Map<string, bigint>();
    let from = entries.reduce((m, e) => (e.block < m ? e.block : m), entries[0]!.block);
    while (from <= head.number) {
      const to = from + LOG_SPAN - 1n < head.number ? from + LOG_SPAN - 1n : head.number;
      const logs = await this.ctx.chain.pub.getLogs({ address: aa.entryPoint, event: userOpEvent, args: { paymaster: aa.paymaster }, fromBlock: from, toBlock: to });
      for (const l of logs) landed.set(l.args.userOpHash!.toLowerCase(), l.args.actualGasCost!);
      from = to + 1n;
    }
    for (const e of entries) {
      const cost = landed.get(e.h.toLowerCase());
      // the paymaster's validUntil is checked on-chain: once the chain is past it, the operation can never land
      const settled = cost ?? (Number(head.timestamp) > e.validUntil ? 0n : null);
      if (settled === null) continue;
      await this.ctx.db`update sponsor_ledger set gas_wei = ${settled.toString()} where op_hash = ${b(e.h)}`;
      await this.ctx.redis.hdel(this.#openKey, e.h);
    }
  }

  /** What is wrong with an operation's gas fields, or null (bounds: SPONSOR_GAS, a few times the dashboard's own op). */
  static gasProblem(op: Pick<UserOp, "callGasLimit" | "verificationGasLimit" | "preVerificationGas" | "maxFeePerGas" | "maxPriorityFeePerGas">, gasPrice: bigint): string | null {
    const g = SPONSOR_GAS;
    if (op.callGasLimit > g.callGasMax || op.verificationGasLimit > g.verificationGasMax || op.preVerificationGas > g.preVerificationGasMax) return "the operation's gas limits are above what a sponsored operation may use";
    if (op.maxPriorityFeePerGas > g.priorityFeeMaxWei || op.maxPriorityFeePerGas > op.maxFeePerGas) return "the operation's priority fee is above what a sponsored operation may pay";
    if (op.maxFeePerGas > gasPrice * g.maxFeeTimesGasPrice + g.priorityFeeMaxWei) return "the operation's fee is far above the chain's current gas price";
    return null;
  }

  /** sponsor.sign: checks the operation against the policy and answers with paymasterAndData. */
  async sign(op: UserOp): Promise<{ paymasterAndData: Hex; validUntil: number; kinds: CallKind[] }> {
    const aa = this.aa;
    if (op.initCode !== "0x" && getAddress(op.initCode.slice(0, 42)) !== getAddress(aa.accountFactory)) throw new SponsorRefused("only the passkey account factory may deploy a sponsored account");
    await this.#passkeyAccount(op);
    const calls = SponsorService.calls(op.callData);
    if (calls.length === 0) throw new SponsorRefused("no calls");
    const kinds: CallKind[] = [];
    for (const c of calls) kinds.push(await this.classify(op.sender, c));

    if (!(await this.#receivedGift(op.sender))) throw new SponsorRefused("only accounts that received a gift are sponsored");
    const now = Number(await chainNow(this.ctx.chain));
    const dayStart = now - (now % 86_400);
    const [mine] = await this.ctx.db`select count(*)::int as n from sponsor_ledger where account = ${b(op.sender)} and ts >= to_timestamp(${dayStart})`;
    if (mine.n >= SPONSOR.opsPerAccountPerDay) throw new SponsorRefused(`at most ${SPONSOR.opsPerAccountPerDay} sponsored operations per account per day`);

    await this.settle();
    // gas fields bounded (audit 2026-12-21: inflated preVerificationGas and priority fee, submitted by the account's
    // owner with their own address as beneficiary, paid most of the day's budget to them in one operation)
    const gasPrice = await this.ctx.chain.pub.getGasPrice();
    const gasProblem = SponsorService.gasProblem(op, gasPrice);
    if (gasProblem) throw new SponsorRefused(gasProblem);
    const maxCost = (op.callGasLimit + op.verificationGasLimit * 3n + op.preVerificationGas) * op.maxFeePerGas;
    const [spent] = await this.ctx.db`select coalesce(sum(gas_wei), 0)::text as w from sponsor_ledger where ts >= to_timestamp(${dayStart})`;
    if (BigInt(spent.w) + maxCost > this.limits.dailyBudgetWei) throw new SponsorRefused("the daily sponsorship budget is used up");
    const deposit = await this.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "balanceOf", args: [aa.paymaster] });
    const exitOnly = kinds.every((k) => k === "transfer-out");
    if (!exitOnly && deposit - maxCost < this.limits.exitFloorWei) throw new SponsorRefused("the paymaster deposit is down to its reserve, which only transfers out may use");
    if (deposit < maxCost) throw new SponsorRefused("the paymaster deposit is too low");

    const validUntil = now + this.limits.validS;
    // the v0.6 VerifyingPaymaster hashes the raw calldata up to paymasterAndData, which holds the ABI offset of the
    // signature field: hash with a placeholder of the final length (address, two uint48, a 65-byte signature)
    const validity = encodeAbiParameters([{ type: "uint48" }, { type: "uint48" }], [validUntil, 0]);
    const opForHash = { ...op, paymasterAndData: concat([aa.paymaster, validity, `0x${"00".repeat(65)}`]), signature: "0x" as Hex };
    const hash = await this.ctx.chain.pub.readContract({ address: aa.paymaster, abi: paymasterAbi, functionName: "getHash", args: [opForHash, validUntil, 0] });
    const sig = await this.signer.signMessage({ message: { raw: hash } });
    const paymasterAndData = concat([aa.paymaster, validity, sig]);
    const opHash = await this.ctx.chain.pub.readContract({ address: aa.entryPoint, abi: entryPointAbi, functionName: "getUserOpHash", args: [{ ...op, paymasterAndData }] });
    // the count, the budget and the record under one lock, so parallel requests cannot pass the limits together
    await this.ctx.db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext('giftavo-sponsor-ledger'))`;
      const [n] = await tx`select count(*)::int as n from sponsor_ledger where account = ${b(op.sender)} and ts >= to_timestamp(${dayStart})`;
      if (n.n >= SPONSOR.opsPerAccountPerDay) throw new SponsorRefused(`at most ${SPONSOR.opsPerAccountPerDay} sponsored operations per account per day`);
      const [w] = await tx`select coalesce(sum(gas_wei), 0)::text as w from sponsor_ledger where ts >= to_timestamp(${dayStart})`;
      if (BigInt(w.w) + maxCost > this.limits.dailyBudgetWei) throw new SponsorRefused("the daily sponsorship budget is used up");
      await tx`insert into sponsor_ledger(account, op_hash, gas_wei, policy, ts) values (${b(op.sender)}, ${b(opHash)}, ${maxCost.toString()}, ${kinds.join(",")}, to_timestamp(${now}))`;
    });
    const block = await this.ctx.chain.pub.getBlockNumber();
    await this.ctx.redis.hset(this.#openKey, opHash, `${block}:${validUntil}`);
    this.log.info("operation sponsored", { account: op.sender, kinds: kinds.join(",") });
    return { paymasterAndData, validUntil, kinds };
  }
}
