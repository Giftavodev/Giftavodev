/** The mainnet preflight's rules (scripts/mainnet/preflight-lib.ts): no network, no key. */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ALL_MAINNET_ROLES, checkBook, checkDeployerOwnsNothing, checkSafe, parseSafes, checkSettings, DEPLOY_CONTRACT_INPUTS, DEPLOY_OPTIONAL_CONTRACT_INPUTS, DEPLOY_NUMBER_INPUTS, fundsNeeded, parseBook, summary, v3ImpactBps, type GasPlan } from "../../scripts/mainnet/preflight-lib.ts";

const A = (n: number) => `0x${n.toString(16).padStart(40, "0")}`;
const fullBook = () => parseBook(ALL_MAINNET_ROLES.map((r, i) => `giftavo-mainnet-${r} ${A(i + 1)}`).join("\n"));

describe("keys", () => {
  test("all roles, all different, none from testnet: ok", () => {
    const l = checkBook(fullBook(), parseBook(`giftavo-relayer ${A(999)}`));
    expect(l.map((x) => x.mark)).toEqual(["ok"]);
  });
  test("a testnet address reused, or two roles on one address: FAIL", () => {
    const book = fullBook();
    book.set("giftavo-mainnet-keeper-b", book.get("giftavo-mainnet-keeper-a")!);
    const l = checkBook(book, parseBook(`giftavo-relayer ${A(ALL_MAINNET_ROLES.indexOf("relayer") + 1)}`));
    expect(l.filter((x) => x.mark === "FAIL").map((x) => x.text)).toEqual([
      "relayer: the same address as a testnet key (never reuse testnet keys)",
      "keeper-b and keeper-a have the same address (one key per role)",
    ]);
  });
  test("missing roles are listed by where their ceremony runs", () => {
    const l = checkBook(new Map(), new Map());
    expect(l.map((x) => x.text)).toEqual([
      "not made yet (Mac ceremony): deployer, gftv-deployer, guardian-2",
      "not made yet (server ceremony): guardian-1, policy-signer, guard-signer, order-signer, fulfilment-operator, paymaster-signer, relayer, keeper-a, keeper-b, bundler",
      "not made yet (owners ceremony): admin-owner-1, admin-owner-2, admin-owner-3",
    ]);
  });
});

describe("owners and multisigs", () => {
  test("owners recorded as admin-owner-N by the owners ceremony are found", () => {
    const book = parseBook(ALL_MAINNET_ROLES.map((r, i) => (r.startsWith("admin-owner-") ? `${r} ${A(i + 1)}` : `giftavo-mainnet-${r} ${A(i + 1)}`)).join("\n"));
    expect(book.get("giftavo-mainnet-admin-owner-2")).toBeDefined();
    expect(checkBook(book, new Map()).map((x) => x.mark)).toEqual(["ok"]);
  });
  const O = [A(101), A(102), A(103)] as `0x${string}`[];
  test("a multisig: 2 of 3 of exactly the recorded owners, the deployer not among them", () => {
    expect(checkSafe("admin", { code: true, threshold: 2n, owners: [O[2]!, O[0]!, O[1]!] }, O, A(7) as `0x${string}`).mark).toBe("ok");
    expect(checkSafe("admin", null, O, undefined).mark).toBe("FAIL");
    expect(checkSafe("admin", { code: true, threshold: 1n, owners: O }, O, undefined).mark).toBe("FAIL");
    expect(checkSafe("admin", { code: true, threshold: 2n, owners: [O[0]!, O[1]!, A(9) as `0x${string}`] }, O, undefined).mark).toBe("FAIL");
    expect(checkSafe("admin", { code: true, threshold: 2n, owners: O }, O, O[1]).text).toContain("the deployer is an owner");
  });
  test("after the deploy the deployer owns nothing: roles, paymaster, multisigs", () => {
    const none = { proposer: false, executor: false, canceller: false, admin: false };
    const ok = checkDeployerOwnsNothing({ timelockRoles: none, paymasterOwner: A(50) as `0x${string}`, adminSafe: A(50) as `0x${string}`, ownsSafe: [] });
    expect(ok.map((x) => x.mark)).toEqual(["ok", "ok", "ok"]);
    const bad = checkDeployerOwnsNothing({ timelockRoles: { ...none, admin: true }, paymasterOwner: A(7) as `0x${string}`, adminSafe: A(50) as `0x${string}`, ownsSafe: ["settlement"] });
    expect(bad.map((x) => x.mark)).toEqual(["FAIL", "FAIL", "FAIL"]);
    expect(checkDeployerOwnsNothing({ timelockRoles: none, paymasterOwner: null, adminSafe: A(50) as `0x${string}`, ownsSafe: [] })[1]!.mark).toBe("wait");
  });
  test("the multisig address file", () => {
    const m = parseSafes(`admin-multisig ${A(1)}\nperks-pool-multisig ${A(2)}\nnoise\n`);
    expect([...m.keys()]).toEqual(["admin", "perks-pool"]);
  });
});

describe("gas money", () => {
  const plan: GasPlan = { margin: 3, roles: { relayer: { gas: 1_000_000, why: "" }, "keeper-a": { gas: 500_000, why: "" } }, noEth: [] };
  test("gas x price x margin, minus what each role holds", () => {
    const r = fundsNeeded(plan, 20_000_000n, new Map([["relayer", 10n ** 13n], ["keeper-a", null]]));
    expect(r).toEqual([
      { role: "relayer", need: 60_000_000_000_000n, has: 10_000_000_000_000n, missing: 50_000_000_000_000n },
      { role: "keeper-a", need: 30_000_000_000_000n, has: null, missing: 30_000_000_000_000n },
    ]);
  });
  test("the committed plan covers every role that sends a transaction, and no signer-only role", () => {
    const p = JSON.parse(readFileSync(resolve(import.meta.dir, "../../packages/config/mainnet-gas.json"), "utf8")) as GasPlan;
    const paid = Object.keys(p.roles).filter((r) => r !== "paymaster-deposit");
    expect([...paid, ...p.noEth].sort()).toEqual([...ALL_MAINNET_ROLES].sort());
    expect(() => fundsNeeded({ ...p, margin: 0 }, 1n, new Map())).toThrow();
  });
});

describe("pool impact (T4)", () => {
  const Q96 = 2n ** 96n;
  test("no liquidity is 100%; more liquidity means less impact; the fee is taken first", () => {
    expect(v3ImpactBps({ sqrtP: Q96, liquidity: 0n, fee: 500, usdgIn: 1_000_000_000n, usdgIs1: true })).toBe(10_000);
    const thin = v3ImpactBps({ sqrtP: Q96, liquidity: 10n ** 11n, fee: 500, usdgIn: 1_000_000_000n, usdgIs1: true });
    const deep = v3ImpactBps({ sqrtP: Q96, liquidity: 10n ** 13n, fee: 500, usdgIn: 1_000_000_000n, usdgIs1: true });
    expect(thin).toBeGreaterThan(deep);
    // price 1, liquidity 1e12: $1,000 (1e9 raw) after the 0.05% fee moves sqrtP by 0.09995%, the price by about 0.2%
    expect(v3ImpactBps({ sqrtP: Q96, liquidity: 10n ** 12n, fee: 500, usdgIn: 1_000_000_000n, usdgIs1: true })).toBe(19);
    expect(v3ImpactBps({ sqrtP: Q96, liquidity: 10n ** 12n, fee: 500, usdgIn: 1_000_000_000n, usdgIs1: false })).toBe(19);
  });
});

describe("settings", () => {
  test("nothing set: domain, email and Telegram wait on the owner; Spend off and 24-hour velocity days are ok", () => {
    const l = checkSettings({}, null, false);
    expect(l.map((x) => x.mark)).toEqual(["owner", "owner", "ok", "ok", "owner"]);
  });
  test("all set: ok; Spend on, a bad domain or one chat for both groups: FAIL", () => {
    const tb = { alertsEnabled: true, testChatId: "-1001", staffChatId: "-1002", tokenFile: "/x" };
    expect(checkSettings({ GIFTAVO_DOMAIN: "giftavo.org", EMAIL_PROVIDER: "resend", CARD_SPEND: "off" }, tb, true).every((x) => x.mark === "ok")).toBe(true);
    // any other domain is refused on mainnet: the passkey domain never changes (N-022)
    expect(checkSettings({ GIFTAVO_DOMAIN: "giftavo.example", EMAIL_PROVIDER: "resend", CARD_SPEND: "off" }, tb, true)[0]!.mark).toBe("FAIL");
    // N-035: a short velocity day is a test-chain setting only
    const vel = (v: string) => checkSettings({ GIFTAVO_DOMAIN: "giftavo.org", EMAIL_PROVIDER: "resend", CARD_SPEND: "off", GIFTAVO_VELOCITY_DAY_S: v }, tb, true).find((x) => x.text.startsWith("velocity"))!.mark;
    expect(vel("86400")).toBe("ok");
    expect(vel("600")).toBe("FAIL");
    const bad = checkSettings({ GIFTAVO_DOMAIN: "https://x.example/", EMAIL_PROVIDER: "postmark", CARD_SPEND: "on" }, { ...tb, staffChatId: "-1001" }, true);
    expect(bad.filter((x) => x.mark === "FAIL").length).toBe(3);
  });
  test("summary: any FAIL exits 1, waiting items exit 2, all ok exits 0", () => {
    expect(summary([{ section: "a", mark: "ok", text: "" }]).exitCode).toBe(0);
    expect(summary([{ section: "a", mark: "owner", text: "" }]).exitCode).toBe(2);
    expect(summary([{ section: "a", mark: "wait", text: "" }, { section: "a", mark: "FAIL", text: "" }]).exitCode).toBe(1);
  });
});

test("the deploy inputs listed are exactly the ones DeployMainnet.s.sol reads", () => {
  const sol = readFileSync(resolve(import.meta.dir, "../../contracts/script/DeployMainnet.s.sol"), "utf8");
  const named = new Set([...sol.matchAll(/(?:_contract|_optionalContract|vm\.envAddress|vm\.envUint|vm\.envBytes32)\("([A-Z0-9_]+)"/g)].map((m) => m[1]!));
  for (const p of sol.matchAll(/string\.concat\("([A-Z_]+)", t\)/g)) for (const t of ["SPY", "NVDA", "QQQ", "GOOGL", "META", "TSLA"]) named.add(`${p[1]}${t}`);
  expect(sol).toContain('_optionalContract("SEQUENCER_FEED")'); // optional (N-018)
  const listed = new Set([...DEPLOY_CONTRACT_INPUTS, ...DEPLOY_OPTIONAL_CONTRACT_INPUTS, ...DEPLOY_NUMBER_INPUTS, "OPERATIONS", "PERKS_POOL", "SETTLEMENT", "GUARDIAN_1", "GUARDIAN_2", "POLICY_SIGNER", "GUARD_SIGNER", "ORDER_SIGNER", "FULFILMENT_OPERATOR"]);
  expect([...named].filter((n) => !listed.has(n)).sort()).toEqual([]);
});
