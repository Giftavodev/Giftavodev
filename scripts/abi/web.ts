/**
 * Writes the web app's ABI subset (apps/web/src/dashboard/lib/abi.js) from packages/abi/generated.ts and src/lib/aa.ts:
 * only the functions and events the browser calls or reads. test/services/web-abi.test.ts fails if the file is stale.
 *
 *   bun scripts/abi/web.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { escrowAbi, groupAbi, recurringAbi, redeemerAbi, registryAbi, feesAbi, erc8056Abi } from "../../packages/abi/generated.ts";
import { entryPointAbi, accountAbi, factoryAbi } from "../../src/lib/aa.ts";

const WANT: Record<string, [readonly { type: string; name?: string }[], string[]]> = {
  escrow: [escrowAbi, ["createGiftWithUsdg", "createGift", "cancel", "extend", "refundExpired", "gift", "giftLegs", "expiryMin", "expiryMax", "extendLimit", "GiftCreated"]],
  group: [groupAbi, ["createPot", "contribute", "withdrawContribution", "getPot", "contribution", "minContribution", "isVoid", "PotCreated"]],
  recurring: [recurringAbi, ["createPlan", "cancelPlan", "withdraw", "getPlan", "planPeriodMin", "PlanCreated"]],
  redeemer: [redeemerAbi, ["cancelQueued", "redeemFromAccount", "instantCapUsdg"]],
  registry: [registryAbi, ["giftUsdgMin", "giftUsdgMax", "guardSigner"]],
  fees: [feesAbi, ["flatFee", "spreadFee"]],
  stock: [erc8056Abi, ["uiMultiplier"]],
  entryPoint: [entryPointAbi, ["getNonce", "getUserOpHash"]],
  account: [accountAbi, ["execute", "executeBatch", "addOwnerAddress", "isOwnerAddress"]],
  factory: [factoryAbi, ["createAccount"]],
};
const ERC20 = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ name: "a", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "allowance", stateMutability: "view", inputs: [{ name: "o", type: "address" }, { name: "s", type: "address" }], outputs: [{ name: "", type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ name: "s", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
  { type: "function", name: "transfer", stateMutability: "nonpayable", inputs: [{ name: "to", type: "address" }, { name: "v", type: "uint256" }], outputs: [{ name: "", type: "bool" }] },
];

export function webAbi(): string {
  const out: Record<string, unknown[]> = { erc20: ERC20 };
  for (const [k, [abi, names]] of Object.entries(WANT)) {
    const pick = abi.filter((x) => (x.type === "function" || x.type === "event") && x.name && names.includes(x.name));
    const missing = names.filter((n) => !pick.some((x) => x.name === n));
    if (missing.length) throw new Error(`${k}: no ${missing.join(", ")} in the ABI`);
    out[k] = pick;
  }
  return `// Written by scripts/abi/web.ts from the contracts' ABIs. Do not edit: run bun scripts/abi/web.ts.\nexport const abi = ${JSON.stringify(out)};\n`;
}

export const WEB_ABI_FILE = join(import.meta.dir, "..", "..", "apps", "web", "src", "dashboard", "lib", "abi.js");
if (import.meta.main) {
  writeFileSync(WEB_ABI_FILE, webAbi());
  console.log(`written ${WEB_ABI_FILE}`);
}
