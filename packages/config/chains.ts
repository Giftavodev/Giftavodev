/**
 * Chain endpoints and addresses. Public RPCs only (docs.robinhood.com/chain/connecting, read 2026-12-12); never a
 * library's default RPC list. Addresses marked `spec` are the values written in Backend section 1; the M0 runner
 * (scripts/m0) checks them against the chain and writes the result to chain-facts.json.
 */
import type { Address } from "viem";

export const MAINNET = {
  id: 4663,
  name: "Robinhood Chain",
  rpc: "https://rpc.mainnet.chain.robinhood.com",
  explorer: "https://robinhoodchain.blockscout.com",
  /** The product's one domain on mainnet (owner setup 2026-12-20, SPEC_NOTES N-022): passkey relying-party id, claim
   *  links, email sender, CORS. It can never change after launch: every passkey is bound to it. */
  domain: "giftavo.org",
} as const;

export const TESTNET = {
  id: 46630,
  name: "Robinhood Chain Testnet",
  rpc: "https://rpc.testnet.chain.robinhood.com",
  explorer: "https://explorer.testnet.chain.robinhood.com",
} as const;

/** Backend section 1, as written in the spec (rows 6, 8, 9, 11). */
export const SPEC_ADDRESSES = {
  stockTokenBeacon: "0xb35490d6f9163de4f80d88dc75c3516eb64c5ae2", // row 6, UNVERIFIED in the spec
  usdg: "0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168", // row 8
  weth: "0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73", // row 8
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3", // row 9
  l2Multicall: "0x2cAC2D899eCC914d704FeaAE33ac1bF36277DaD1", // row 9
  uniV3Factory: "0x1f7d7550b1b028f7571e69a784071f0205fd2efa", // row 11, UNVERIFIED in the spec
  uniV4PoolManager: "0x8366a39cc670b4001a1121b8f6a443a643e40951",
  uniV4StateView: "0xf3334192d15450cdd385c8b70e03f9a6bd9e673b",
  uniV4Quoter: "0x8dc178efb8111bb0973dd9d722ebeff267c98f94",
} as const satisfies Record<string, Address>;

/** Testnet counterparts published on docs.robinhood.com/chain/protocol-contracts (read 2026-12-12). */
export const TESTNET_DOCS_ADDRESSES = {
  weth: "0x7943e237c7F95DA44E0301572D358911207852Fa",
  l2Multicall: "0xa432504b6F04Cafe775b09D8AA92e8dbe41Ec7a8",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
} as const satisfies Record<string, Address>;

/** Canonical ERC-4337 EntryPoint deployments (same address on every chain where they exist). */
export const ENTRY_POINTS = {
  "0.6": "0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789",
  "0.7": "0x0000000071727De22E5E9d8BAf0edAc6f37da032",
  "0.8": "0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108",
} as const satisfies Record<string, Address>;

/**
 * Passkey-capable account factories looked for in T8. Presence only: the spec leaves the account choice open
 * (Backend 4: an open-source modular account with a WebAuthn validator, deployed through its canonical factory).
 */
export const ACCOUNT_FACTORY_CANDIDATES = {
  "Coinbase Smart Wallet factory v1.1": "0xBA5ED110eFDBa3D005bfC882d75358ACBbB85842",
  "Coinbase Smart Wallet factory v1": "0x0BA5ED0c6AA8c49038F819E587E2633c4A9F428a",
} as const satisfies Record<string, Address>;

/** RIP-7212 P-256 verification precompile. */
export const P256_PRECOMPILE: Address = "0x0000000000000000000000000000000000000100";
export const MULTICALL3: Address = "0xcA11bde05977b3631167028862bE2a173976CA11";
export const ARB_SYS: Address = "0x0000000000000000000000000000000000000064";

/** A public on-chain sanctions oracle looked for (Backend 9, open question 9): the address it uses on other chains. */
export const SANCTIONS_ORACLE_CANDIDATE: Address = "0x40C57923924B5c5c5455c48D93317139ADDaC8fb";

/** The issuer's published contract list (the source of the docs' Token Contracts table). */
export const ISSUER_ASSET_LIST_URL = "https://api.robinhood.com/rhj/assets";
export const ISSUER_RESTRICTED_URL = "https://docs.robinhood.com/rhj/restricted-jurisdictions";
export const ISSUER_STOCK_TOKENS_URL = "https://robinhood.com/rhj/stocktokens/";

/** Final terms per launch ticker (issuer legal library, robinhood.com/eu/en/legal/rhj/). */
const FT = "https://cdn.robinhood.com/assets/robinhood/legal/rhj_final_terms_for_tokenised_debt_securities_linked_to_";
export const FINAL_TERMS_URLS = {
  SPY: `${FT}spdr_s_p_500_etf_trust.pdf`,
  NVDA: `${FT}nvidia.pdf`,
  QQQ: `${FT}invesco_qqq.pdf`,
  GOOGL: `${FT}alphabet_class_a.pdf`,
  META: `${FT}meta_platforms.pdf`,
  TSLA: `${FT}tesla.pdf`,
} as const;

/**
 * Chainlink tokenized-equity feeds on Robinhood Chain mainnet (docs.chain.link price feed addresses, network
 * "robinhood", rendered 2026-12-12). Standard proxies; each also has a shared SVR proxy, not used here. Listed: 8
 * decimals, heartbeat 86400 s, deviation 0.5%, market hours us_equities_24/5. Checked on chain by M0 (T2).
 */
export const FEEDS: Record<"SPY" | "NVDA" | "QQQ" | "GOOGL" | "META" | "TSLA", Address> = {
  SPY: "0x319724394D3A0e3669269846abE664Cd621f9f6A",
  NVDA: "0x379EC4f7C378F34a1B47E4F3cbeBCbAC3E8E9F15",
  QQQ: "0x80901d846d5D7B030F26B480776EE3b29374C2ae",
  GOOGL: "0xF6f373a037c30F0e5010d854385cA89185AE638b",
  META: "0x7C38C00C30BEe9378381E7B6135d7283356D71b1",
  TSLA: "0x4A1166a659A55625345e9515b32adECea5547C38",
};
export const FEED_LISTING = { decimals: 8, heartbeatS: 86_400, deviationPct: 0.5, marketHours: "us_equities_24/5", source: "docs.chain.link/data-feeds/price-feeds/addresses?network=robinhood" } as const;

/** No L2 Sequencer Uptime Feed exists for Robinhood Chain today (SPEC_NOTES N-007). Set when one is published. */
export const SEQUENCER_UPTIME_FEED: Address | null = null;

/** The issuer's live quote endpoint (raw underlying bid/ask; tokenBid/tokenAsk are multiplier-adjusted). */
export const ISSUER_PRICE_URL = (symbol: string) => `https://api.robinhood.com/rhj/prices/${symbol}`;

/** Role ids on the Stock Token access registry, matched by name (keccak256 of the name). */
export const STOCK_TOKEN_ROLE_NAMES = [
  "DEFAULT_ADMIN_ROLE", "PAUSER_ROLE", "TOKEN_PAUSER_ROLE", "BLOCKER_ROLE", "MINTER_ROLE", "BURNER_ROLE", "ADMIN_BURNER_ROLE",
  "ORACLE_PAUSER_ROLE", "MULTIPLIER_UPDATER_ROLE",
] as const;
