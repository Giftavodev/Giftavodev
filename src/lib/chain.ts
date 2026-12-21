/** viem clients for the configured chain, and a transaction sender with nonce recovery (Backend 11). */
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  type Account,
  type PublicClient,
  type WalletClient,
  type Hex,
  type Address,
  type Abi,
  BaseError,
  encodeFunctionData,
  type TransactionReceipt,
} from "viem";
import type { Settings } from "./config.ts";
import { logger } from "./log.ts";
import { rpcTransport } from "./rpc.ts";

export function chainOf(s: Pick<Settings, "chainId" | "rpc" | "network">) {
  return defineChain({
    id: s.chainId,
    name: s.chainId === 31337 ? "local fork of 46630" : s.chainId === 46630 ? "Robinhood Chain Testnet" : "Robinhood Chain",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [s.rpc] } },
    // Multicall3 at its standard address, on both Robinhood chains (code checked 2026-12-20); not on local test chains
    ...(MULTICALL_CHAINS.has(s.chainId) ? { contracts: { multicall3: { address: MULTICALL3 } } } : {}),
  });
}

export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const MULTICALL_CHAINS = new Set([46630, 4663]);

export type Chain = { pub: PublicClient; chain: ReturnType<typeof chainOf>; s: Pick<Settings, "chainId" | "rpc" | "network"> };

export function connectChain(s: Pick<Settings, "chainId" | "rpc" | "network">): Chain {
  const chain = chainOf(s);
  // reads issued together (Promise.all) go as one JSON-RPC batch: one round trip on a slow public RPC
  // budgeted and patient on 429 (src/lib/rpc.ts); the private RPC from .env first when one is set.
  // On the Robinhood chains, contract reads issued together also go as one eth_call to Multicall3 (same values, same
  // block; each read still fails on its own): a provider bills every eth_call, and the price pass alone fired about
  // 46 every 5 s (server measurement 2026-12-20, 37,000 indexer requests an hour).
  const multicall = MULTICALL_CHAINS.has(s.chainId);
  return { chain, s, pub: createPublicClient({ chain, ...(multicall ? { batch: { multicall: true } } : {}), transport: rpcTransport(s.rpc, s.chainId, { timeout: rpcTimeoutMs(s.network), batch: true }) }) as PublicClient };
}

/** The chain's own clock: every time decision (regime, expiry, keeper jobs) uses the latest block, not the wall clock. */
export async function chainNow(c: Chain): Promise<bigint> {
  return (await c.pub.getBlock({ blockTag: "latest" })).timestamp;
}

const short = (h: string) => `${h.slice(0, 10)}…`;

/**
 * Sends transactions from one key, keeping its own nonce. Recovery (Backend 11 "relayer nonce recovery"):
 *  - "nonce too low" (the nonce was used elsewhere, or a send raced): resync from the chain's pending count, retry once;
 *  - a transaction not mined within `stuckMs`: resend the same nonce with higher fees, which replaces it;
 *  - a transaction the node no longer knows (dropped): resync, so the next send fills the gap.
 */
export class Sender {
  readonly wallet: WalletClient;
  readonly address: Address;
  #next: number | null = null;
  #lock: Promise<unknown> = Promise.resolve();
  readonly log;

  constructor(
    readonly c: Chain,
    readonly account: Account,
    readonly name: string,
    readonly stuckMs = 30_000,
  ) {
    this.wallet = createWalletClient({ account, chain: c.chain, transport: rpcTransport(c.s.rpc, c.s.chainId, { timeout: rpcTimeoutMs(c.s.network) }) });
    this.address = account.address;
    this.log = logger(name);
  }

  async resync() {
    this.#next = await this.c.pub.getTransactionCount({ address: this.address, blockTag: "pending" });
    return this.#next;
  }

  /** The nonce this sender will use next (for tests). */
  get nextNonce() {
    return this.#next;
  }
  forceNonce(n: number) {
    this.#next = n;
  }

  /** Simulates, then sends and waits. Serialised per key, so nonces never collide inside one process. */
  async send(p: { to: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint; gas?: bigint }): Promise<TransactionReceipt> {
    const run = async () => {
      await this.c.pub.simulateContract({
        account: this.account,
        address: p.to,
        abi: p.abi,
        functionName: p.functionName,
        args: p.args ?? [],
        value: p.value,
      } as Parameters<PublicClient["simulateContract"]>[0]);
      const data = encodeFunctionData({ abi: p.abi, functionName: p.functionName, args: p.args ?? [] } as Parameters<typeof encodeFunctionData>[0]);
      const gas = p.gas ?? withGasMargin(await this.c.pub.estimateGas({ account: this.account, to: p.to, data, value: p.value }));
      return await this.#sendWithRecovery({ to: p.to, data, value: p.value, gas });
    };
    const next = this.#lock.then(run, run).then((r) => {
      // a mined but reverted transaction is a failure, never "done" (its gas is still spent)
      if (r.status !== "success") throw new Error(`transaction ${r.transactionHash} reverted on chain (${p.functionName})`);
      return r;
    });
    this.#lock = next.catch(() => undefined);
    return next;
  }

  async #raw(tx: Tx, nonce: number, maxFeePerGas: bigint, maxPriorityFeePerGas: bigint): Promise<Hex> {
    return await this.wallet.sendTransaction({ ...tx, nonce, maxFeePerGas, maxPriorityFeePerGas, account: this.account, chain: this.c.chain });
  }

  async #sendWithRecovery(tx: Tx): Promise<TransactionReceipt> {
    if (this.#next === null) await this.resync();
    for (let attempt = 0; attempt < 3; attempt++) {
      const nonce = this.#next!;
      try {
        const fees = await this.c.pub.estimateFeesPerGas();
        let maxFeePerGas = fees.maxFeePerGas! * 2n;
        let maxPriorityFeePerGas = fees.maxPriorityFeePerGas ?? 0n;
        let hash = await this.#raw(tx, nonce, maxFeePerGas, maxPriorityFeePerGas);
        this.#next = nonce + 1;
        for (let bump = 0; ; bump++) {
          try {
            return await this.c.pub.waitForTransactionReceipt({ hash, timeout: this.stuckMs, pollingInterval: 250 });
          } catch (e) {
            const mined = await this.c.pub.getTransactionCount({ address: this.address, blockTag: "latest" });
            if (mined > nonce) {
              const r = await this.c.pub.getTransactionReceipt({ hash }).catch(() => null);
              if (r) return r;
              throw new Error(`nonce ${nonce} was used by another transaction`);
            }
            if (bump > 5) throw e;
            const known = await this.c.pub.getTransaction({ hash }).catch(() => null);
            this.log.warn(known ? "transaction not mined in time: replacing it with higher fees" : "transaction dropped: resending with the same nonce", { nonce, tx: short(hash) });
            maxFeePerGas = (maxFeePerGas * 13n) / 10n + 1n;
            maxPriorityFeePerGas = (maxPriorityFeePerGas * 13n) / 10n + 1n;
            hash = await this.#raw(tx, nonce, maxFeePerGas, maxPriorityFeePerGas);
          }
        }
      } catch (e) {
        const msg = e instanceof BaseError ? `${e.shortMessage} ${e.details ?? ""}` : String(e);
        if (/nonce too low|nonce.*(already|used)|replacement transaction underpriced|already known/i.test(msg) && attempt < 2) {
          const n = await this.resync();
          this.log.warn("nonce out of step: resynced from the chain", { nonce: n });
          continue;
        }
        throw e;
      }
    }
    throw new Error("send failed after nonce recovery");
  }
}

/** Gas limit from an estimate: 30% above it. An estimate is the exact minimum for the block it was evaluated on, and the
 *  transaction can land in a later block where the same call costs more (for example a Uniswap v3 pool writes its price
 *  observation only on its first swap at each block time), so a limit equal to the estimate can run out of gas. */
export const withGasMargin = (estimate: bigint): bigint => (estimate * 13n) / 10n;

type Tx = { to: Address; data: Hex; value?: bigint; gas: bigint };

export function txShort(h: Hex) {
  return short(h);
}

/** The local fork fetches untouched state from the public RPC on first use, which can take longer than 10 s. */
export function rpcTimeoutMs(network: string): number {
  return network === "local" ? 60_000 : 15_000;
}
