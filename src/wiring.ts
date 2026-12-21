/** Builds the services from a context and the role keys. Used by src/main.ts and by the tests. */
import type { PrivateKeyAccount } from "viem/accounts";
import { Sender } from "./lib/chain.ts";
import type { Ctx } from "./lib/ctx.ts";
import type { Address } from "viem";
import { ROLES, addressBook, keystorePrefix, localAccount, type Role } from "./lib/keys.ts";
import { testnetGasTargetWei } from "../packages/config/testnet-gas.ts";
import { PriceService } from "./services/price-svc.ts";
import { PolicyService } from "./services/policy-svc.ts";
import { LinkService } from "./services/link-svc.ts";
import { ClaimRelayer } from "./services/claim-relayer.ts";
import { CardOrderService, SupportTool } from "./services/card-order-svc.ts";
import { SponsorService } from "./services/sponsor-svc.ts";
import { Indexer } from "./services/indexer.ts";
import { Notifier } from "./services/notifier.ts";
import { Keeper, standardBalances, type PermitSource } from "./services/keepers.ts";
import type { Services } from "./api/router.ts";
import { ser } from "./api/router.ts";
import type { EntryPermit, OrderPermit } from "./lib/eip712.ts";

export type Keys = Partial<Record<Role, PrivateKeyAccount>>;

export function need(keys: Keys, r: Role): PrivateKeyAccount {
  const k = keys[r];
  if (!k) throw new Error(`this service needs the ${r} key`);
  return k;
}

export function buildServices(ctx: Ctx, keys: Keys): Services & { support: SupportTool } {
  const policy = new PolicyService(ctx, need(keys, "policy-signer"));
  return {
    ctx,
    price: new PriceService(ctx),
    policy,
    link: new LinkService(ctx),
    relayer: new ClaimRelayer(ctx, new Sender(ctx.chain, need(keys, "relayer"), "claim-relayer"), need(keys, "guard-signer")),
    card: new CardOrderService(ctx, need(keys, "order-signer"), keys["fulfilment-operator"] ? new Sender(ctx.chain, keys["fulfilment-operator"], "card-order-svc") : null, policy),
    sponsor: ctx.s.aa?.paymaster && keys["paymaster-signer"] ? new SponsorService(ctx, keys["paymaster-signer"]) : null,
    support: new SupportTool(ctx),
  };
}

export function buildIndexer(ctx: Ctx, keys: Keys) {
  return new Indexer(ctx, keys["guardian-1"] ? new Sender(ctx.chain, keys["guardian-1"], "indexer-guardian") : null);
}

export function buildNotifier(ctx: Ctx) {
  return new Notifier(ctx);
}

/** In-process permits (keeper-a beside the API) or over HTTP (keeper-b on another host). */
export function localPermits(svc: Services): PermitSource {
  return { planRun: (p) => svc.policy.planRunPermit(p), queued: (q) => svc.card.freshPermitForQueue(q) };
}

export function httpPermits(apiUrl: string, token: string): PermitSource {
  const post = async (path: string, body: unknown) => {
    const r = await fetch(`${apiUrl}${path}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(ser(body)) });
    if (!r.ok) throw new Error(`permit request failed: HTTP ${r.status}${r.status === 422 ? ` (${((await r.json().catch(() => ({}))) as { error?: string }).error ?? "refused"})` : ""}`);
    return r.json();
  };
  const big = (p: Record<string, unknown>) => ({ ...p, validUntil: BigInt(p.validUntil as string), ...(p.nonce !== undefined ? { nonce: BigInt(p.nonce as string), usdCap: BigInt(p.usdCap as string) } : { cardUsdg: BigInt(p.cardUsdg as string) }) });
  return {
    planRun: async (p) => {
      const r = (await post("/internal/keeper/plan-run-permit", p)) as { permit: Record<string, unknown> };
      return { permit: big(r.permit) as unknown as EntryPermit };
    },
    queued: async (q) => big((await post("/internal/keeper/order-permit", { queueId: q })) as Record<string, unknown>) as unknown as OrderPermit,
  };
}

/** The wallets whose gas the keepers watch (Backend 5): on the local chain anvil's role accounts; on testnet and mainnet
 *  the public addresses in keystore-addresses.txt (no key needed to read a balance). On testnet each target is that
 *  role's amount in packages/config/testnet-gas.json, elsewhere GAS_TARGET_WEI. */
export function watchedWallets(ctx: Ctx, keys: Keys, gasWei: bigint): { name: string; address: Address; targetWei: bigint }[] {
  const book = ctx.s.network === "local" ? null : addressBook(ctx.s.network);
  const out: { name: string; address: Address; targetWei: bigint }[] = [];
  for (const r of ["relayer", "keeper-a", "keeper-b", "fulfilment-operator", "bundler"]) {
    const address = book ? book.get(`${keystorePrefix(ctx.s.network)}${r}`) : (keys[r as Role]?.address ?? (ROLES.includes(r as Role) ? localAccount(r as Role).address : undefined));
    if (!address) continue;
    const targetWei = ctx.s.network === "testnet" ? (testnetGasTargetWei(r) ?? gasWei) : gasWei;
    out.push({ name: r, address, targetWei });
  }
  return out;
}

export function buildKeeper(ctx: Ctx, name: "keeper-a" | "keeper-b", key: PrivateKeyAccount, permits: PermitSource | null, keys: Keys, targets: { gasWei: bigint; paymasterWei: bigint }) {
  const wallets = watchedWallets(ctx, keys, targets.gasWei);
  return new Keeper(ctx, name, new Sender(ctx.chain, key, name), permits, {
    minDistributeUsdg: 1_000_000n,
    balances: standardBalances(ctx, wallets, targets.paymasterWei),
  });
}
