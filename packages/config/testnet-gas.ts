/** The testnet 46630 gas budget (testnet-gas.json): what the gas split script sends each role, and the keepers' alert targets. */
import { parseEther } from "viem";
import budget from "./testnet-gas.json" with { type: "json" };

export const TESTNET_GAS_ROLES = Object.keys(budget.roles) as string[];
export const testnetGasTargetWei = (role: string): bigint | undefined => {
  const v = (budget.roles as Record<string, string>)[role];
  return v === undefined ? undefined : parseEther(v);
};
export const TESTNET_PAYMASTER_DEPOSIT_WEI = parseEther(budget.paymasterDeposit);
export const TESTNET_SPONSOR = { dailyBudgetWei: parseEther(budget.sponsorDailyBudget), exitFloorWei: parseEther(budget.sponsorExitFloor) };
/** Everything the deployer needs in total: every role's amount, what it keeps for its own transactions, the deposit. */
export const testnetTotalWei = (): bigint =>
  TESTNET_GAS_ROLES.reduce((s, r) => s + testnetGasTargetWei(r)!, 0n) + parseEther(budget.deployerKeeps) + TESTNET_PAYMASTER_DEPOSIT_WEI;
