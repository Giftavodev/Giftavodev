/**
 * Working numbers from the spec (docs/spec/Giftavo_Overview.md, docs/spec/Giftavo_Backend.md).
 * They are the owner's to confirm (Backend, header). Every value names the section it comes from.
 *
 * Money is in USD cents unless the name says otherwise. Fees in basis points (1 bp = 0.01%).
 * Durations are in seconds.
 *
 * Delays are deploy settings (SPEC_NOTES N-002): DELAYS_MAINNET holds the exact spec values and the mainnet deploy
 * script refuses anything else; DELAYS_TEST (automated) and DELAYS_TEST_MANUAL hold short values for test chains only.
 */

const MIN = 60;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Fee ceilings and the fee split: hard-coded constants in the contracts (Backend 3.7, Overview 8). Never deploy settings. */
export const FEE_CEILINGS = {
  flatFeeCents: 200, // $2.00
  spreadBps: 100, // 1.00%
  cardFeeBps: 800, // 8.00%
} as const;

export const FEE_SPLIT_BPS = {
  operations: 8000,
  treasury: 1000,
  perksPool: 500,
  burner: 500,
} as const;

/** Working fees (Overview 8). */
export const FEES = {
  /** Flat gift fee: $0.50 under $25, $1.00 from $25. */
  flatFeeTiers: [
    { fromCents: 0, feeCents: 50 },
    { fromCents: 2_500, feeCents: 100 },
  ],
  /** Spread when Giftavo buys the stock for the sender. */
  spreadBps: 50,
  /**
   * Card conversion fee: 4% to 7% of the USDG raised, by amount tier. The spec gives the range and one example tier
   * (5%, Overview 8 worked example) but not the tier boundaries: TO CONFIRM (SPEC_NOTES S-001).
   */
  cardFeeBpsRange: { min: 400, max: 700 },
  cardFeeExampleTierBps: 500,
} as const;

/** Gift amounts and caps (Overview 6.1, 6.2, 15; Backend 9). */
export const GIFT = {
  minCents: 1_000, // from $10
  maxPerGiftCents: 100_000, // working ceiling $1,000 per gift (per-link cap)
  sendItForMeCapCents: 25_000, // "send it for me" scheduling cap $250
  guardOptionalUpToCents: 25_000, // email-code guard optional up to $250, always on above
  maxLegs: 5, // Bundle: up to five stocks (Overview 7, Backend 3.2)
  defaultExpiryDays: 30, // Overview 6.3
  minExpiryDays: 7,
  maxExpiryDays: 90,
  maxExtendDaysFromCreation: 180,
} as const;

/** Rollout caps per phase (Overview 15). */
export const PHASE_CAPS_CENTS = {
  privateBeta: 10_000, // $100
  publicOpening: 25_000, // $250
  formats: 100_000, // $1,000
} as const;

/** Launch list (Overview 6.1, Backend 10). More names join only after the depth test below. */
export const LAUNCH_TICKERS = ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"] as const;
export type LaunchTicker = (typeof LAUNCH_TICKERS)[number];

/** Depth test for a new ticker (Backend 10): a $1,000 sale moves the pool by less than 1%, three samples a day, a week. */
export const DEPTH_TEST = { saleCents: 100_000, maxImpactBps: 100, samplesPerDay: 3, days: 7 } as const;

/** Card leg (Overview 6.2, Backend 3.4). */
export const CARD = {
  instantCapCents: 25_000, // conversions above $250 wait (queued path)
  /** Supplier programme limit seen in public listings ($1,000 per 7 days): UNVERIFIED, set from T10. */
  examplePerWindowCents: 100_000,
  examplePerWindowDays: 7,
  piiDeleteDaysAfterClose: 30, // Backend 2: email and cardholder name deleted 30 days after an order closes
  onePendingOrderPerAccount: true, // Backend 9
} as const;

/** Swap guard bands (Backend 3.3 guard 7). liveMaxAge is per token: heartbeat plus slack, set from T2. */
export const SWAP = {
  liveBandBps: 100,
  heldBandBps: 300,
  exampleLiveSlackS: 15 * MIN, // Backend 5 worked thresholds: 1 h heartbeat + 15 min slack
} as const;

/** Pots and plans (Backend 3.5, 3.6). */
export const GROUP_GIFT = { minContributionCents: 500 } as const; // $5
export const RECURRING = { maxCount: 24, minRotation: 1, maxRotation: 12, failedPeriodsToEnd: 2 } as const;

/** Account abstraction (Backend 4). */
export const SPONSOR = {
  opsPerAccountPerDay: 10,
  backupPromptAboveCents: 10_000, // prompt a backup owner once the account holds more than $100
} as const;

/** Velocity (Backend 9). */
export const VELOCITY = {
  perWalletPer7DaysCents: 200_000, // $2,000 of gifts per paying wallet per 7 days
  giftsPerWalletPerDay: 10,
  /** The velocity "day" in seconds (the 7-day window is 7 of them): exactly 24 hours on mainnet; a test-chain deploy
   *  setting, GIFTAVO_VELOCITY_DAY_S, shorter there so the limit never stops a test (N-035). */
  dayS: 86_400,
  testDayS: 600,
} as const;

/** GIFTAVO_VELOCITY_DAY_S: the spec's 86,400 on mainnet (anything else refused); 600 by default on the test chains. */
export function velocityDaySetting(network: "local" | "testnet" | "mainnet", v = process.env.GIFTAVO_VELOCITY_DAY_S): number {
  const n = v === undefined || v === "" ? (network === "mainnet" ? VELOCITY.dayS : VELOCITY.testDayS) : Number(v);
  if (!Number.isInteger(n) || n < 60 || n > VELOCITY.dayS) throw new Error(`GIFTAVO_VELOCITY_DAY_S must be a whole number of seconds from 60 to 86400 (got ${v})`);
  if (network === "mainnet" && n !== VELOCITY.dayS) throw new Error(`GIFTAVO_VELOCITY_DAY_S must be the spec's 86400 on mainnet (got ${v}): the 10 gifts per day and $2,000 per 7 days count 24-hour days`);
  return n;
}

/** Monitoring (Backend 5, 10). */
export const MONITORING = {
  keeperHeartbeatMissS: 10 * MIN, // no heartbeat for 10 minutes pages on call
  balanceAlertPct: [30, 10], // gas, paymaster deposit, relayers, supplier float: alert at 30% and 10% of target
  sentinelGapBps: 200, // double-apply sentinel: a gap above 2% outside HELD pages and tightens
  reminderDaysBeforeExpiry: [7, 2], // notifier
} as const;

/** T10 pass line (Backend 12) and kill criteria (Overview 11). */
export const CARD_RAIL_PASS = { medianLatencyS: 60, maxFailurePct: 2, testOrders: 50 } as const;
export const KILL_CRITERIA = {
  day14: { minFundedGifts: 200, minPayingSenders: 100, minClaimedShareOver7DaysPct: 50, spendPauseFailurePct: 5, spendPauseMedianMin: 10 },
  day30: { minClaimedGifts: 1_000, minResendPctWithin14Days: 15, minCardAvailablePct: 50 },
  day60: { minClaimedGifts: 3_000, minClaimedLast14Days: 500 },
  pivotCardFailurePct: 2,
} as const;

/** Every delay the contracts and services use (SPEC_NOTES N-002). */
export type Delays = {
  timelock: number;
  queuedConversion: number;
  orderRefundTimeout: number;
  noIssueWindow: number;
  sequencerGrace: number;
  multiplierWindow: number;
  maxHeldAge: number;
  executeBuyLimit: number;
  potVoid: number;
  giftExpiryMin: number;
  giftExpiryMax: number;
  extendLimit: number;
  planPeriodMin: number;
};

/** The exact spec values. The mainnet deploy script refuses any other value. */
export const DELAYS_MAINNET: Delays = {
  timelock: 48 * HOUR, // Backend 3.1, 3.8
  queuedConversion: 24 * HOUR, // Backend 3.4
  orderRefundTimeout: 2 * HOUR, // Backend 3.4
  noIssueWindow: 30 * MIN, // Backend 3.4: no supplier issue in the last 30 minutes of the refund window
  sequencerGrace: 1 * HOUR, // Backend 3.3 guard 2
  multiplierWindow: 30 * MIN, // Backend 3.3 guard 4, either side of effectiveAt()
  maxHeldAge: 100 * HOUR, // Backend 3.3 guard 5
  executeBuyLimit: 5 * DAY, // Backend 3.2
  potVoid: 7 * DAY, // Backend 3.5
  giftExpiryMin: 7 * DAY, // Overview 6.3
  giftExpiryMax: 90 * DAY,
  extendLimit: 180 * DAY, // from creation
  planPeriodMin: 28 * DAY, // Backend 3.6
};

/** Test chains (46630, anvil), automated preset: seconds, for scripted checks only (SPEC_NOTES N-009). Linked delays keep
 * the mainnet proportions; timelock 0 s so no run waits on a clock. Mirrors DeploySettings.testChain(). */
export const DELAYS_TEST: Delays = {
  timelock: 0,
  queuedConversion: 60,
  orderRefundTimeout: 120,
  noIssueWindow: 30,
  sequencerGrace: 30,
  multiplierWindow: 30,
  maxHeldAge: 15_000,
  executeBuyLimit: 50,
  potVoid: 300,
  giftExpiryMin: 70,
  giftExpiryMax: 900,
  extendLimit: 1_800,
  planPeriodMin: 120,
};

/** Test chains, manual preset: a few minutes per delay, for testing by hand. Mirrors DeploySettings.manualTest(). */
export const DELAYS_TEST_MANUAL: Delays = {
  timelock: 0,
  queuedConversion: 5 * MIN,
  orderRefundTimeout: 8 * MIN,
  noIssueWindow: 2 * MIN,
  sequencerGrace: 4 * MIN,
  multiplierWindow: 2 * MIN,
  maxHeldAge: 15_000,
  executeBuyLimit: 5 * MIN,
  potVoid: 7 * MIN,
  giftExpiryMin: 7 * MIN,
  giftExpiryMax: 90 * MIN,
  extendLimit: 180 * MIN,
  planPeriodMin: 10 * MIN,
};

export const CHAIN_IDS = { mainnet: 4663, testnet: 46630, anvil: 31337 } as const;

/** Picks the delays for a chain. Mainnet always gets the spec values. */
export function delaysFor(chainId: number): Delays {
  return chainId === CHAIN_IDS.mainnet ? DELAYS_MAINNET : DELAYS_TEST;
}

/** Flat gift fee for a gift amount (Overview 8). */
export function flatFeeCents(amountCents: number): number {
  let fee = 0;
  for (const t of FEES.flatFeeTiers) if (amountCents >= t.fromCents) fee = t.feeCents;
  return fee;
}
