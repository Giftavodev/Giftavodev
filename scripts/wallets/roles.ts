/** The Giftavo key roles (docs/TESTNET.md). Keystores are named `giftavo-<role>` in ~/.foundry/keystores. */
export const ROLES = [
  "deployer",
  "admin-1",
  "admin-2",
  "admin-3",
  "guardian-1",
  "guardian-2",
  "policy-signer",
  "guard-signer",
  "order-signer",
  "fulfilment-operator",
  "paymaster-signer",
  "relayer",
  "keeper-a",
  "keeper-b",
  "tester",
  "gftv-deployer",
] as const;
export type Role = (typeof ROLES)[number];

/** Roles that send transactions and need gas on testnet (the rest only sign); amounts in packages/config/testnet-gas.json,
 *  which also lists the add-one bundler key. */
export const GAS_ROLES: readonly Role[] = ["admin-1", "admin-2", "admin-3", "guardian-1", "guardian-2", "fulfilment-operator", "relayer", "keeper-a", "keeper-b", "tester", "gftv-deployer"];

export const keystoreName = (r: Role) => `giftavo-${r}`;
