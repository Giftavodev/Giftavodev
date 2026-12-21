// The dashboard's live layer: chain, API and wallet behind the design's own data shape (FRONTEND-GAPS G1 to G13).
// The screens keep reading `d = { name, usd, holdings[6], gifts[], cards[], plans[], hide }`; this file fills it from
// the connected address, the indexer (history.list), the price service (catalog.tokens) and the links kept on this
// device, and carries out every action with the connected wallet or the passkey account.
import {
  createPublicClient,
  encodeFunctionData,
  getAddress,
  getTypesForEIP712Domain,
  http,
  parseEventLogs,
  toHex,
} from "viem";
import { abi } from "./abi";
import * as L from "./giftlink";
import * as P from "./passkey";
import { assets } from "./ledger";

const MAX = (1n << 256n) - 1n;
const SPEND_ALL = MAX;
const TICKERS = ["NVDA", "SPY", "QQQ", "GOOGL", "META", "TSLA"]; // the design's order (G13)
const QUERIES = new Set([
  "catalog.tokens",
  "quote.gift",
  "gift.status",
  "claim.preview",
  "card.catalog",
  "card.quote",
  "card.status",
  "card.cancelQueued",
  "pot.status",
  "plan.status",
  "plan.cancel",
  "plan.latestGift",
  "stats.public",
]);

// Overview 9: both sender and recipient tick a plain statement that they are not in a restricted place; the sender
// also confirms the gift is not meant for someone who is (the places of the disclosure, packages/config/brand.ts)
export const PLACE_SENDER =
  "I am not in the US, UK, Canada, Switzerland or another restricted place, and this gift is not meant for someone who is.";
export const PLACE_RECIPIENT = "I am not in the US, UK, Canada, Switzerland or another restricted place.";
export const PLACE_WARN = "Tick the statement about restricted places first.";

export const state = {
  cfg: null,
  pub: null,
  tokens: [], // by design index: { token, ticker, regime, buy, refPrice, uiMultiplier, poolId } or null
  limits: null, // chain limits read once
  address: null, // the connected wallet
  provider: null,
  error: "",
};

/* ---------- small helpers ---------- */
export const usdOf = (raw, refPrice) =>
  refPrice ? Number((BigInt(raw) * BigInt(refPrice)) / 10n ** 30n) / 1e6 : 0;
export const toUsdg = (usd) => BigInt(Math.round(Number(usd) * 100)) * 10000n;
const dollars = (usdg) => Number(BigInt(usdg) / 10000n) / 100;
export const indexOf = (token) =>
  state.tokens.findIndex(
    (t) => t && getAddress(t.token) === getAddress(token),
  );
const now = () => Math.floor(Date.now() / 1000);
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);

/** Plain words for any failure, on the design's alert line. */
export function words(e) {
  const m = String(e?.shortMessage || e?.message || e || "");
  if (/rejected|denied|4001/i.test(m)) return "The request was declined in your wallet.";
  if (/not open yet|gift limit|not available|could not be confirmed|region/i.test(m))
    return m.replace(/^[a-z.]+: /, "");
  if (/insufficient funds/i.test(m)) return "Your wallet needs a little ETH for gas.";
  if (/fetch|network|Failed to/i.test(m)) return "Giftavo cannot be reached right now. Try again in a moment.";
  return m.length < 160 && m ? m : "Something went wrong. Nothing was sent.";
}

/* ---------- storage on this device ---------- */
const key = () => "giftavo.live." + (state.cfg?.chainId ?? 0);
export function store() {
  try {
    return { links: {}, opened: {}, plans: {}, pots: {}, ...JSON.parse(localStorage.getItem(key()) || "{}") };
  } catch {
    return { links: {}, opened: {}, plans: {}, pots: {} };
  }
}
export function keep(patch) {
  const s = { ...store(), ...patch };
  try {
    localStorage.setItem(key(), JSON.stringify(s));
  } catch {}
  return s;
}
const remember = (kind, id, v) => {
  const s = store();
  keep({ [kind]: { ...s[kind], [id]: { ...(s[kind][id] || {}), ...v } } });
};

/* ---------- API ---------- */
// the API reads every number as a decimal string (bigint fields): integers are sent as strings, deep
const apiWire = (x) =>
  typeof x === "number" && Number.isInteger(x)
    ? String(x)
    : Array.isArray(x)
      ? x.map(apiWire)
      : x && typeof x === "object"
        ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, apiWire(v)]))
        : x;
export async function api(path, input) {
  const body = input === undefined ? undefined : JSON.stringify(apiWire(L.wire(input)));
  const r = QUERIES.has(path)
    ? await fetch("/trpc/" + path + (body ? "?input=" + encodeURIComponent(body) : ""))
    : await fetch("/trpc/" + path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: body ?? "{}",
      });
  const j = await r.json().catch(() => ({}));
  if (j.error || !r.ok) throw Error(j.error?.message || "Giftavo cannot be reached right now.");
  return j.result.data;
}

/* ---------- start ---------- */
let booting;
export function boot() {
  booting ??= (async () => {
    const cfg = await (await fetch("/config")).json();
    state.cfg = cfg;
    state.pub = createPublicClient({ transport: http(cfg.rpc, { batch: true }) });
    const c = cfg.contracts;
    const read = (address, a, functionName, args = []) =>
      state.pub.readContract({ address, abi: a, functionName, args });
    const [expiryMin, expiryMax, extendLimit, planPeriod, minContribution, guardSigner, instantCap] =
      await Promise.all([
        read(c.escrow, abi.escrow, "expiryMin"),
        read(c.escrow, abi.escrow, "expiryMax"),
        read(c.escrow, abi.escrow, "extendLimit"),
        read(c.recurring, abi.recurring, "planPeriodMin"),
        read(c.group, abi.group, "minContribution"),
        read(c.registry, abi.registry, "guardSigner"),
        read(c.redeemer, abi.redeemer, "instantCapUsdg"),
      ]);
    // the design's "days" are the chain's own unit: 1 day on mainnet, 1 minute on the manual testnet preset
    const unit = Number(expiryMin) / 7;
    state.limits = {
      unit,
      expiryMin: Number(expiryMin),
      expiryMax: Number(expiryMax),
      extendLimit: Number(extendLimit),
      planPeriod: Number(planPeriod),
      minContribution: dollars(minContribution),
      guardSigner: getAddress(guardSigner),
      instantCap: dollars(instantCap),
    };
    await prices();
    const s = store();
    // the wallet connected on an earlier visit comes back quietly (connectNow, not connect: connect waits for boot)
    if (s.wallet) await connectNow(true).catch(() => {});
    return state;
  })();
  return booting;
}

/** Live prices and market states (G9). The design's per-unit price follows the feed. */
export async function prices() {
  const list = await api("catalog.tokens");
  state.tokens = TICKERS.map((t) => list.find((x) => x.ticker === t) || null);
  state.tokens.forEach((t, i) => {
    if (t?.refPrice) assets[i][1] = usdOf(BigInt(t.uiMultiplier), BigInt(t.refPrice)) || assets[i][1];
  });
  state.giftMax = list[0] ? dollars(list[0].limits.maxUsdg) : 1000;
  state.giftMin = list[0] ? dollars(list[0].limits.minUsdg) : 10;
  return state.tokens;
}

/** The gift limit: the phase's and the registry's, whichever is lower. */
export function giftLimits() {
  const ph = state.cfg?.phase;
  return {
    min: Math.max(state.giftMin ?? 10, (ph?.giftMinCents ?? 1000) / 100),
    max: Math.min(state.giftMax ?? 1000, (ph?.giftMaxCents ?? 100000) / 100),
  };
}

/* ---------- wallet (G4) ---------- */
// testnet builds only: the local signing helper (N-029); a mainnet build compiles this path out (GIFTAVO_SITE, N-032)
const TESTNET_SITE = process.env.NEXT_PUBLIC_GIFTAVO_SITE === "testnet";
function helperProvider() {
  const HELPER = "http://127.0.0.1:9790";
  let id = 0;
  return {
    helper: true,
    async request({ method, params }) {
      const r = await fetch(HELPER, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params ?? [] }),
      });
      const j = await r.json();
      if (j.error) throw Object.assign(Error(j.error.message), { code: j.error.code });
      return j.result;
    },
  };
}
async function findProvider() {
  if (TESTNET_SITE && state.cfg.network !== "mainnet") {
    const h = helperProvider();
    try {
      await h.request({ method: "eth_chainId" });
      return h;
    } catch {}
  }
  if (typeof window !== "undefined" && window.ethereum) return window.ethereum;
  throw Error(
    TESTNET_SITE && state.cfg.network !== "mainnet"
      ? "Start the testnet signing helper, then connect."
      : "Install a browser wallet such as Rabby, then connect.",
  );
}

export async function connect(quiet = false) {
  await boot();
  return connectNow(quiet);
}
async function connectNow(quiet) {
  const p = await findProvider();
  const accounts = await p.request({ method: quiet ? "eth_accounts" : "eth_requestAccounts" });
  if (!accounts?.length) throw Error("No wallet account was shared.");
  const chain = Number(BigInt(await p.request({ method: "eth_chainId" })));
  if (chain !== state.cfg.chainId) {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(state.cfg.chainId) }] });
  }
  state.provider = p;
  state.address = getAddress(accounts[0]);
  keep({ wallet: true });
  return state.address;
}
export function disconnect() {
  state.address = null;
  state.provider = null;
  keep({ wallet: false });
}

async function needWallet() {
  if (!state.address) await connect();
  return state.address;
}
async function sendTx(to, data) {
  const from = await needWallet();
  const hash = await state.provider.request({
    method: "eth_sendTransaction",
    params: [{ from, to, data, value: "0x0", chainId: toHex(state.cfg.chainId) }],
  });
  const rc = await state.pub.waitForTransactionReceipt({ hash, timeout: 180000 });
  if (rc.status !== "success") throw Error("The transaction did not go through. Nothing was sent.");
  return rc;
}
const call = (to, a, functionName, args) =>
  sendTx(to, encodeFunctionData({ abi: a, functionName, args }));

async function signTyped(typed) {
  const from = await needWallet();
  const t = L.bigs(typed);
  const data = {
    domain: t.domain,
    types: { EIP712Domain: getTypesForEIP712Domain({ domain: t.domain }), ...t.types },
    primaryType: t.primaryType,
    message: t.message,
  };
  return state.provider.request({
    method: "eth_signTypedData_v4",
    params: [from, JSON.stringify(L.wire(data))],
  });
}
async function personalSign(hexOrText) {
  const from = await needWallet();
  const hex = hexOrText.startsWith("0x") ? hexOrText : toHex(new TextEncoder().encode(hexOrText));
  return state.provider.request({ method: "personal_sign", params: [hex, from] });
}

/** The wallet's sender proof, signed once a day and kept on this device (the API refuses a prepare without it). */
async function senderProof(from) {
  const kept = store().senderProof?.[from.toLowerCase()];
  if (kept && Number(kept.validUntil) > now() + 3600) return kept;
  const validUntil = now() + 23 * 3600;
  const signature = await personalSign(L.senderProofMessage(from, state.cfg.chainId, validUntil));
  const proof = { validUntil, signature };
  keep({ senderProof: { ...(store().senderProof || {}), [from.toLowerCase()]: proof } });
  return proof;
}

/** One-time approval: the token may be moved by Permit2 (or another spender) from now on. */
async function approveOnce(token, spender, need) {
  const have = await state.pub.readContract({
    address: token,
    abi: abi.erc20,
    functionName: "allowance",
    args: [state.address, spender],
  });
  if (have >= need) return;
  await call(token, abi.erc20, "approve", [spender, MAX]);
}

/* ---------- passkey account (G5, G6, G7) ---------- */
export const passkey = () => store().passkey || null;
export async function makePasskey() {
  await boot();
  const pk = await P.createPasskey(state.cfg.passkeyRpId);
  const acct = await api("account.prepare", pk);
  const rec = { ...pk, address: getAddress(acct.address) };
  keep({ passkey: rec });
  return rec;
}
async function accountOp(calls, sponsor = true) {
  const pk = passkey();
  if (!pk) throw Error("No account on this device.");
  const aa = state.cfg.aa;
  const { op } = await P.buildOp(state.pub, aa, pk, calls);
  if (sponsor) op.paymasterAndData = (await api("sponsor.sign", { userOp: op })).paymasterAndData;
  return P.sendOp(state.pub, aa, pk, state.cfg.passkeyRpId, op, aa.bundler || "/bundler");
}

/** Adds a wallet address as the account's second owner (Backend 4, "Backup"). */
export async function addBackup(address) {
  const owner = getAddress(address);
  const pk = passkey();
  await accountOp([
    { to: pk.address, data: encodeFunctionData({ abi: abi.account, functionName: "addOwnerAddress", args: [owner] }) },
  ]);
  remember("backups", pk.address, { owner });
  keep({ passkey: { ...pk, backup: owner } });
}

/** Which address the Wallet shows: the connected wallet, else this device's passkey account. */
export const active = () => state.address || passkey()?.address || null;
export const mode = () => (state.address ? "wallet" : passkey() ? "passkey" : null);

/* ---------- reading everything into the design's shape ---------- */
async function historySig(address) {
  const k = "giftavo.history." + address;
  try {
    const c = JSON.parse(sessionStorage.getItem(k) || "null");
    if (c && now() - c.ts < 3300) return c;
  } catch {}
  const ts = now();
  const signature = await personalSign(L.historyMessage(address, ts));
  const c = { ts, signature };
  try {
    sessionStorage.setItem(k, JSON.stringify(c));
  } catch {}
  return c;
}

const STATE = { OPEN: "Waiting", PENDING_BUY: "Waiting", CLAIMED: "Claimed", CANCELLED: "Cancelled", REFUNDED: "Expired" };
const legsOf = (legs) =>
  legs
    .map((l) => [indexOf(l.token), usdOf(l.raw, state.tokens[indexOf(l.token)]?.refPrice), l])
    .filter(([i]) => i >= 0)
    .map(([i, v, l]) => [i, Math.round(v * 100) / 100, l]);

export async function load() {
  await boot();
  const s = store();
  const d = {
    name: s.name || "",
    hide: !!s.hide,
    usd: 0,
    holdings: [0, 0, 0, 0, 0, 0],
    raw: [0n, 0n, 0n, 0n, 0n, 0n],
    gifts: [],
    cards: [],
    plans: [],
    address: state.address,
    mode: mode(),
    account: passkey(),
  };
  const who = active();
  if (who) {
    const c = state.cfg.contracts;
    const reads = [c.usdg, ...state.tokens.map((t) => t?.token)].map((t) =>
      t
        ? state.pub.readContract({ address: t, abi: abi.erc20, functionName: "balanceOf", args: [who] }).catch(() => 0n)
        : 0n,
    );
    const [usdg, ...raws] = await Promise.all(reads);
    d.usd = dollars(usdg);
    d.raw = raws;
    d.holdings = raws.map((r, i) => Math.round(usdOf(r, state.tokens[i]?.refPrice) * 100) / 100);
  }
  const seen = new Set();
  if (state.address) {
    const sig = await historySig(state.address);
    const h = await api("history.list", { address: state.address, ts: sig.ts, signature: sig.signature });
    for (const g of h.sent) {
      const mine = s.links[g.giftId] || {};
      const legs = legsOf(g.legs);
      if (!legs.length) continue;
      d.gifts.push({
        id: g.giftId,
        giftId: g.giftId,
        from: d.name || "You",
        to: mine.to || "Gift #" + g.giftId,
        incoming: false,
        status: STATE[g.state] || "Waiting",
        chainState: g.state,
        legs,
        created: (g.createdAt || now()) * 1000,
        start: (g.notBefore || g.createdAt) * 1000,
        end: g.expiry * 1000,
        style: mine.style || "wrap",
        note: mine.note || "",
        format: mine.format || { single: "Single", bundle: "Bundle", pot: "Chip-in", plan: "Monthly" }[g.format] || "Single",
        guard: g.guarded ? "email" : "",
        link: mine.secret ? L.linkUrl(location.origin, g.giftId, mine.secret) : "",
        updated: (g.closedAt || g.createdAt || now()) * 1000,
        source: g.source,
      });
      seen.add(g.giftId);
    }
    for (const g of h.received) {
      const legs = legsOf(g.legs);
      if (!legs.length) continue;
      const o = s.opened[g.giftId] || {};
      d.gifts.push({
        id: "in:" + g.giftId,
        giftId: g.giftId,
        from: o.from || short(g.from),
        to: d.name || "You",
        incoming: true,
        status: "Claimed",
        legs,
        created: (g.createdAt || now()) * 1000,
        start: (g.notBefore || g.createdAt) * 1000,
        end: g.expiry * 1000,
        style: o.style || "wrap",
        note: o.note || "",
        format: o.format || "Single",
        guard: "",
        updated: (g.claimedAt || now()) * 1000,
      });
      seen.add("in:" + g.giftId);
    }
    for (const p of h.plans) {
      const mine = s.plans[p.planId] || {};
      const i = indexOf(mine.token || state.cfg.contracts.tokens[0]);
      const id = "p" + p.planId;
      d.plans.push({ id, planId: p.planId, index: p.runs, months: p.count, stopped: p.state !== "ACTIVE" });
      d.gifts.push({
        id,
        planId: p.planId,
        plan: true,
        from: d.name || "You",
        to: mine.to || "Monthly gift",
        incoming: false,
        status: p.state === "ACTIVE" ? "Waiting" : p.runs >= p.count ? "Claimed" : "Cancelled",
        legs: [[i < 0 ? 0 : i, dollars(p.usdgPerPeriod)]],
        created: (mine.created || now()) * 1000,
        start: (mine.created || now()) * 1000,
        end: (p.nextRunAt || now() + p.periodS) * 1000 + p.periodS * 1000,
        style: mine.style || "monthly",
        note: mine.note || "",
        format: "Monthly",
        guard: "",
        link: mine.secret ? L.linkUrl(location.origin, "p" + p.planId, mine.secret) : "",
        updated: (mine.created || now()) * 1000,
      });
    }
    for (const p of h.pots) {
      const mine = s.pots[p.potId] || {};
      if (p.giftId && mine.secret && !s.links[p.giftId]) {
        remember("links", p.giftId, { ...mine, format: "Chip-in" });
      }
      if (p.state !== "OPEN" && p.giftId) continue; // its gift is listed above
      const i = indexOf(mine.token || state.cfg.contracts.tokens[0]);
      d.gifts.push({
        id: "c" + p.potId,
        potId: p.potId,
        pot: { ...p, organiser: p.organiser },
        from: d.name || "You",
        to: mine.to || "Chip-in",
        incoming: false,
        status: p.state === "OPEN" ? "Waiting" : "Cancelled",
        legs: [[i < 0 ? 0 : i, dollars(p.totalUsdg) || 0.01]],
        created: (mine.created || now()) * 1000,
        start: p.closeAt * 1000,
        end: p.closeAt * 1000 + 1,
        style: mine.style || "group",
        note: mine.note || "",
        format: "Chip-in",
        guard: "",
        link: L.linkUrl(location.origin, "c" + p.potId),
        mine: dollars(p.mineUsdg),
        updated: (mine.created || now()) * 1000,
      });
    }
    d.cards = h.cards.map((c) => ({
      id: c.orderId,
      queueId: c.queueId,
      amount: c.cardUsdg ? dollars(c.cardUsdg) : 0,
      fee: c.feeUsdg ? dollars(c.feeUsdg) : 0,
      created: (c.createdAt || now()) * 1000,
      ready: c.state === "QUEUED" && c.releaseAt ? c.releaseAt * 1000 : 0,
      state: c.state,
      legs: [],
    }));
  }
  // links opened on this device and not yet in the lists: read from the chain through claim.preview
  for (const [giftId, o] of Object.entries(s.opened)) {
    if (seen.has("in:" + giftId) || o.hidden) continue;
    const g = await openedGift(giftId, o).catch(() => null);
    if (g) d.gifts.push(g);
  }
  return d;
}

async function openedGift(giftId, o) {
  const v = await api("claim.preview", { giftId });
  const legs = legsOf(v.legs.map((l) => ({ token: l.token, raw: l.raw })));
  return {
    id: "in:" + giftId,
    giftId,
    from: o.from || "Someone",
    to: store().name || "You",
    incoming: true,
    status: v.state === "OPEN" || v.state === "PENDING_BUY" ? "Opened" : STATE[v.state],
    chainState: v.state,
    legs,
    created: (o.at || now()) * 1000,
    start: v.notBefore * 1000,
    end: v.expiry * 1000,
    style: o.style || v.meta?.design || "wrap",
    note: o.note || "",
    format: o.format || (legs.length > 1 ? "Bundle" : "Single"),
    guard: v.guarded ? "email" : "",
    spend: v.spendAvailable,
    valueUsdg: v.valueUsdg,
    chainLegs: v.legs,
    planId: o.planId,
    updated: (o.at || now()) * 1000,
  };
}

/** A link from the recipient (G1/G2): reads the gift, opens the note and the sender's name, keeps it on this device. */
export async function openLink(url) {
  await boot();
  const l = L.parseLink(url);
  if (!l) throw Error("bad link");
  if (l.kind === "pot") return { pot: l.id };
  let giftId = l.id;
  let planId;
  if (l.kind === "plan") {
    planId = l.id;
    // the plan's latest gift for this link: the newest open gift whose claim key is the link's
    const p = await api("plan.status", { planId });
    if (!p.runs || p.runs === "0") return { planWaiting: planId, secret: l.secret };
    giftId = await latestPlanGift(planId, l.secret);
    if (!giftId) return { planWaiting: planId, secret: l.secret };
  }
  const v = await api("claim.preview", { giftId });
  if (getAddress(v.claimKey) !== getAddress(L.newLinkFrom(l.secret))) throw Error("bad link");
  let note = "";
  let from = "";
  if (v.meta?.noteCt) note = await L.decryptNote(l.secret, v.meta.noteCt).catch(() => "");
  if (v.meta?.senderLabelCt) from = await L.decryptNote(l.secret, v.meta.senderLabelCt).catch(() => "");
  remember("opened", giftId, {
    secret: l.secret,
    note,
    from,
    style: v.meta?.design,
    at: now(),
    planId,
  });
  return { gift: await openedGift(giftId, store().opened[giftId]) };
}

async function latestPlanGift(planId, secret) {
  // from our indexer: a log search over the whole history is refused by RPCs (browser test 2026-12-21)
  const r = await api("plan.latestGift", { claimKey: L.newLinkFrom(secret) });
  return r.giftId;
}

/* ---------- create (Wrap) ---------- */
const WEIGHT_FULL = 10000n;
function tokenAt(i) {
  const t = state.tokens[i];
  if (!t) throw Error("This Stock Token is not available right now.");
  if (!t.poolId) throw Error("This Stock Token cannot be bought right now.");
  return t;
}

/**
 * Creates the gift and returns its row id. o: { format (0 Single, 1 Bundle, 2 Monthly, 3 Chip-in), legs [[i, usd]],
 * own, guardEmail, when (ms), days, note, style, to, buyAtOpen, months }.
 */
export async function createGift(o) {
  await boot();
  const from = await needWallet();
  const c = state.cfg.contracts;
  const lim = state.limits;
  const link = L.newLink();
  const guard = o.guardEmail ? lim.guardSigner : L.ZERO;
  const t0 = Math.floor((o.when || Date.now()) / 1000);
  const start = Math.max(t0, now());
  // the chain checks the window when the transaction lands, seconds later: at the shortest or the longest window keep a
  // two-minute margin inside the limits, so a gift made at exactly 7 (or 90) never fails for those seconds
  const span = Math.round(o.days * lim.unit);
  const MARGIN = 120;
  const expiry = BigInt(start + Math.min(Math.max(span, lim.expiryMin + MARGIN), lim.expiryMax - MARGIN));
  const meta = { secret: link.secret, to: o.to, note: o.note, style: o.style, created: now() };

  if (o.format === 2) {
    const tk = tokenAt(o.legs[0][0]);
    const usdg = toUsdg(o.legs[0][1]);
    const prep = await api("plan.create", { sender: from, rotation: [tk.token], usdgPerPeriod: usdg, arrivalEmail: o.guardEmail || undefined });
    const [flat, spread] = await Promise.all([
      state.pub.readContract({ address: c.fees, abi: abi.fees, functionName: "flatFee", args: [from, usdg] }),
      state.pub.readContract({ address: c.fees, abi: abi.fees, functionName: "spreadFee", args: [from, usdg] }),
    ]);
    const count = BigInt(o.months);
    const period = BigInt(lim.planPeriod);
    const total = count * (usdg + flat + spread);
    await approveOnce(c.usdg, c.permit2, total);
    await call(c.permit2, PERMIT2_APPROVE, "approve", [c.usdg, c.recurring, total, now() + Number(count * period) + 86400]);
    const rc = await call(c.recurring, abi.recurring, "createPlan", [
      { claimKey: link.claimKey, period, count: Number(count), usdgPerPeriod: usdg, totalLimit: total, giftExpiry: BigInt(Math.round(o.days * lim.unit)), guard: prep.guardRequired ? lim.guardSigner : guard },
      [{ token: tk.token, poolId: tk.poolId }],
      L.bigs(prep.permit),
    ]);
    const planId = parseEventLogs({ abi: abi.recurring, logs: rc.logs, eventName: "PlanCreated" })[0].args.planId.toString();
    remember("plans", planId, { ...meta, token: tk.token });
    return "p" + planId;
  }

  if (o.format === 3) {
    const tk = tokenAt(o.legs[0][0]);
    const usdg = toUsdg(o.legs[0][1]);
    const target = { token: tk.token, weightBps: WEIGHT_FULL, poolId: tk.poolId };
    const prep = await api("pot.create", { organiser: from, targets: [target] });
    const closeAt = BigInt(start > now() + 60 ? start : now() + Math.round(7 * lim.unit));
    const rc = await call(c.group, abi.group, "createPot", [
      { claimKey: link.claimKey, closeAt, giftExpiry: BigInt(Math.round(o.days * lim.unit)), guard: prep.permit?.guardRequired ? lim.guardSigner : guard },
      [target],
      L.bigs(prep.permit),
    ]);
    const potId = parseEventLogs({ abi: abi.group, logs: rc.logs, eventName: "PotCreated" })[0].args.potId.toString();
    remember("pots", potId, { ...meta, token: tk.token });
    // every pot is guarded (S-030): the recipient's email waits under the pot until it becomes a gift
    if (o.guardEmail) {
      const signature = await personalSign(L.potContactMessage(potId, o.guardEmail));
      await api("pot.putContact", { potId, guardEmail: o.guardEmail, signature });
    }
    await contribute(potId, dollars(usdg));
    return "c" + potId;
  }

  let prep;
  let rc;
  const legs = o.legs.map(([i, usd]) => ({ tk: tokenAt(i), usdg: toUsdg(usd) }));
  if (o.own) {
    const stockLegs = legs.map(({ tk, usdg }) => ({ token: tk.token, raw: (usdg * 10n ** 30n) / BigInt(tk.refPrice) }));
    prep = await api("gift.prepare", { sender: from, claimKey: link.claimKey, notBefore: BigInt(start), expiry, guard, stockLegs, senderProof: await senderProof(from) });
    for (const l of stockLegs) await approveOnce(l.token, c.permit2, l.raw);
    await approveOnce(c.usdg, c.permit2, BigInt(prep.fees.flat));
    const sig = await signTyped(prep.permit2);
    const m = L.bigs(prep.permit2.message);
    rc = await call(c.escrow, abi.escrow, "createGift", [
      { claimKey: link.claimKey, notBefore: BigInt(start), expiry, guard },
      stockLegs,
      L.bigs(prep.entryPermit),
      { permitted: m.permitted, nonce: m.nonce, deadline: m.deadline },
      sig,
    ]);
  } else {
    const usdgLegs = legs.map(({ tk, usdg }) => ({ token: tk.token, usdg, minRawOut: 0n, poolId: tk.poolId }));
    prep = await api("gift.prepare", { sender: from, claimKey: link.claimKey, notBefore: BigInt(start), expiry, guard, usdgLegs, buyAtOpen: !!o.buyAtOpen, senderProof: await senderProof(from) });
    const m = L.bigs(prep.permit2.message);
    await approveOnce(c.usdg, c.permit2, m.permitted.amount);
    const sig = await signTyped(prep.permit2);
    rc = await call(c.escrow, abi.escrow, "createGiftWithUsdg", [
      { claimKey: link.claimKey, notBefore: BigInt(start), expiry, guard },
      usdgLegs,
      !!o.buyAtOpen,
      L.bigs(prep.entryPermit),
      { permitted: { token: c.usdg, amount: m.permitted.amount }, nonce: m.nonce, deadline: m.deadline },
      sig,
    ]);
  }
  const giftId = parseEventLogs({ abi: abi.escrow, logs: rc.logs, eventName: "GiftCreated" })[0].args.giftId.toString();
  remember("links", giftId, { ...meta, format: ["Single", "Bundle"][o.format] });
  await putMeta(giftId, link.secret, o, from).catch(() => {});
  return giftId;
}

const PERMIT2_APPROVE = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "token", type: "address" },
      { name: "spender", type: "address" },
      { name: "amount", type: "uint160" },
      { name: "expiration", type: "uint48" },
    ],
    outputs: [],
  },
];

/** The note, wrap and sender name, encrypted with the link (link-svc stores ciphertext only); the guard's email. */
async function putMeta(giftId, secret, o, from) {
  const noteCt = o.note ? await L.encryptNote(secret, o.note) : null;
  const name = store().name;
  const labelCt = name ? await L.encryptNote(secret, name) : null;
  const signature = await L.signMeta(secret, giftId, noteCt, o.style, labelCt);
  const input = { giftId, noteCt, design: o.style, senderLabelCt: labelCt, signature };
  if (o.guardEmail) {
    const cs = await personalSign(L.contactMessage(giftId, null, o.guardEmail));
    input.contacts = { senderEmail: null, guardEmail: o.guardEmail, signature: cs };
  }
  void from;
  await api("gift.putMeta", input);
}

/** A chip-in from the connected wallet (at least the pot's minimum; each contributor uses their own wallet). */
export async function contribute(potId, usd) {
  const from = await needWallet();
  const c = state.cfg.contracts;
  const usdg = toUsdg(usd);
  const cp = await api("pot.contributePrepare", { contributor: from, potId, usdg, senderProof: await senderProof(from) });
  await approveOnce(c.usdg, c.permit2, usdg);
  const sig = await signTyped(cp.permit2);
  const m = L.bigs(cp.permit2.message);
  await call(c.group, abi.group, "contribute", [
    BigInt(potId),
    usdg,
    L.bigs(cp.entryPermit),
    { permitted: { token: m.permitted.token, amount: m.permitted.amount }, nonce: m.nonce, deadline: m.deadline },
    sig,
  ]);
}
export async function potStatus(potId) {
  await boot();
  return api("pot.status", { potId });
}
export const withdrawContribution = (potId) =>
  call(state.cfg.contracts.group, abi.group, "withdrawContribution", [BigInt(potId)]);

/* ---------- sender actions ---------- */
export const cancelGift = (g) => call(state.cfg.contracts.escrow, abi.escrow, "cancel", [BigInt(g.giftId)]);
export async function extendGift(g, extra) {
  const newExpiry = BigInt(Math.floor(g.end / 1000) + Math.round(extra * state.limits.unit));
  return call(state.cfg.contracts.escrow, abi.escrow, "extend", [BigInt(g.giftId), newExpiry]);
}
export async function stopPlan(planId) {
  const p = await api("plan.cancel", { planId });
  return sendTx(p.to, p.data);
}
export async function cancelCard(card) {
  const q = await api("card.cancelQueued", { queueId: card.queueId });
  if (mode() === "passkey") return accountOp([{ to: q.to, data: q.data }]);
  return sendTx(q.to, q.data);
}

/* ---------- claim (recipient) ---------- */
export async function guardStart(giftId) {
  const secret = store().opened[giftId]?.secret;
  if (!secret) throw Error("Open the gift link again on this device.");
  return api("claim.guard.start", { giftId, signature: await L.signGuardStart(secret, giftId) });
}

async function cardProduct() {
  const list = await api("card.catalog");
  if (!list.length) throw Error("This option is not available. The gift can be kept as stock.");
  return list[0];
}
export async function cardQuote(usd) {
  await boot();
  const p = await cardProduct();
  return api("card.quote", { productId: p.productId, cardUsdg: toUsdg(usd) });
}

/**
 * Claims an opened gift. o: { method "Keep"|"Spend"|"Split", which [bool per leg], card (usd), email, name, code,
 * own (true: to the connected wallet; false: to a passkey account on this device) }.
 */
export async function claimGift(g, o) {
  await boot();
  const s = store();
  const secret = s.opened[g.giftId]?.secret;
  if (!secret) throw Error("Open the gift link again on this device.");
  let recipient;
  if (o.own) recipient = await needWallet();
  else recipient = (passkey() || (await makePasskey())).address;
  const c = state.cfg.contracts;
  const deadline = now() + 1800;
  const a = { giftId: BigInt(g.giftId), recipient, deadline: BigInt(deadline) };
  let orderPermit;
  if (o.method !== "Keep") {
    const sellIdx = g.chainLegs.map((_, j) => j).filter((j) => o.which[j]);
    const p = await cardProduct();
    const spendAll = o.method === "Spend";
    const ord = await api("card.order", {
      recipient,
      productId: p.productId,
      cardUsdg: spendAll ? "all" : toUsdg(o.card),
      estimateUsdg: g.valueUsdg || undefined,
      email: o.email,
      name: o.name,
    });
    orderPermit = ord.permit;
    Object.assign(a, {
      cardUsdg: spendAll ? SPEND_ALL : toUsdg(o.card),
      orderHash: ord.orderHash,
      sellOrder: sellIdx.map(BigInt),
      sellPools: sellIdx.map((j) => state.tokens[indexOf(g.chainLegs[j].token)]?.poolId),
      sellLimit: spendAll ? 0n : BigInt(g.chainLegs[sellIdx[0]].raw),
      fallbackKeep: true,
    });
  }
  state.claimTypehash ??= await state.pub.readContract({ address: c.escrow, abi: L.claimTypehashAbi, functionName: "CLAIM_TYPEHASH" });
  const { args, sig } = await L.voucher(secret, state.cfg.chainId, c.escrow, a, state.claimTypehash);
  const planId = s.opened[g.giftId]?.planId;
  let bind;
  if (planId) {
    const plan = await api("plan.status", { planId });
    if (plan.recipient === L.ZERO) bind = { planId, linkSignature: await L.bindSignature(secret, state.cfg.chainId, c.recurring, planId, recipient) };
  }
  let guardSignature;
  if (g.guard) {
    const v = await api("claim.guard.verify", { giftId: g.giftId, code: o.code, claim: args, linkSignature: sig, bindPlan: !!bind });
    guardSignature = v.guardSignature;
    if (bind && v.bindGuardSignature) bind.guardSignature = v.bindGuardSignature;
  }
  const r = await api("claim.submit", { claim: args, linkSignature: sig, guardSignature, orderPermit, bind });
  remember("opened", g.giftId, { claimedTo: recipient });
  return { tx: r.tx, recipient };
}

/* ---------- Wallet: spend held stock as a card ---------- */
export async function spendHolding(i, o) {
  await boot();
  const tk = tokenAt(i);
  const who = active();
  const p = await cardProduct();
  const all = o.method === "Spend";
  const raw = BigInt(o.raw);
  const ord = await api("card.order", {
    recipient: who,
    productId: p.productId,
    cardUsdg: all ? "all" : toUsdg(o.card),
    email: o.email,
    name: o.name,
  });
  const c = state.cfg.contracts;
  const data = encodeFunctionData({
    abi: abi.redeemer,
    functionName: "redeemFromAccount",
    args: [all ? SPEND_ALL : toUsdg(o.card), [{ token: tk.token, raw, poolId: tk.poolId }], raw, 0n, L.bigs(ord.permit)],
  });
  const approve = encodeFunctionData({ abi: abi.erc20, functionName: "approve", args: [c.redeemer, raw] });
  if (mode() === "passkey") return accountOp([{ to: tk.token, data: approve }, { to: c.redeemer, data }]);
  await approveOnce(tk.token, c.redeemer, raw);
  return sendTx(c.redeemer, data);
}

/** Exit: every Stock Token and USDG out of the passkey account to an address of the holder's choice. */
export async function withdrawAll(to, sponsor = true) {
  await boot();
  const pk = passkey();
  const dest = getAddress(to);
  const c = state.cfg.contracts;
  const list = [c.usdg, ...state.tokens.filter(Boolean).map((t) => t.token)];
  const bals = await Promise.all(
    list.map((t) => state.pub.readContract({ address: t, abi: abi.erc20, functionName: "balanceOf", args: [pk.address] })),
  );
  const calls = list
    .map((t, k) => [t, bals[k]])
    .filter(([, b]) => b > 0n)
    .map(([t, b]) => ({ to: t, data: encodeFunctionData({ abi: abi.erc20, functionName: "transfer", args: [dest, b] }) }));
  if (!calls.length) throw Error("This account holds nothing to move.");
  return accountOp(calls, sponsor);
}

export function setProfile(patch) {
  keep(patch);
}
