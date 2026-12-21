// All amounts shown in dollars, rounded to cents at each conversion boundary.
export const assets = [
  ["NVIDIA", 180, "#8eb880"],
  ["S&P 500 ETF", 672, "#cca782"],
  ["Nasdaq 100 ETF", 614, "#90a9d7"],
  ["Alphabet", 303, "#e8a699"],
  ["Meta", 631, "#81b9c1"],
  ["Tesla", 444, "#eb847c"],
];
export const styles = [
  "wrap",
  "note",
  "link",
  "keep",
  "zero",
  "split",
  "group",
  "monthly",
];
export const styleNames = [
  "Burgundy",
  "Midnight",
  "Amber",
  "Slate",
  "Velvet",
  "Bronze",
  "Plum",
  "Cinnamon",
];
export const day = 86400000;
export const round = (n) => Math.round(n * 100 + 1e-9) / 100;
export const money = (n, full = false) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: full ? 2 : 0,
    maximumFractionDigits: 2,
  });
export const date = (t) =>
  new Date(t).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export function today(t = Date.now()) {
  const d = new Date(t);
  return new Date(t - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export function quote(amount, own = false) {
  const fee = amount < 25 ? 0.5 : 1,
    spread = own ? 0 : round(amount * 0.005);
  return { fee, spread, total: round(amount + fee + spread) };
}
export const value = (g) => round(g.legs.reduce((sum, [, v]) => sum + v, 0));
export const title = (g) =>
  g.legs.length > 1 ? g.legs.length + " Stock Tokens" : assets[g.legs[0][0]][0];
export const units = ([i, v]) =>
  (v / assets[i][1]).toLocaleString("en-US", { maximumFractionDigits: 6 });
export const status = (g, now = Date.now()) =>
  ["Claimed", "Cancelled", "Expired"].includes(g.status)
    ? g.status
    : g.end <= now
      ? "Expired"
      : g.start > now
        ? "Scheduled"
        : g.status;
export const available = (g) => ["Waiting", "Opened"].includes(status(g));
export const pending = (g) => available(g) || status(g) === "Scheduled";
export const id = () =>
  crypto.randomUUID?.() ??
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const people = [
  "Elliot Park",
  "Ava Chen",
  "Noah Ellis",
  "James Lee",
  "Lily Cruz",
  "Sofia Blake",
  "Oliver Ng",
  "Mia Hayes",
  "Jack Bell",
  "Amelia Wong",
  "Mae Park",
  "Rose Lane",
];
export function seed() {
  const now = Date.now();
  const make = (i, days, n, amount, incoming, state, note) => ({
    id: id(),
    from: incoming ? people[i] : "Alex Morgan",
    to: incoming ? "Alex Morgan" : people[i],
    incoming,
    status: state,
    legs: [[n, amount]],
    created: now - days * day,
    start: now - days * day,
    end: now + (30 - days) * day,
    style: styles[i % 8],
    note,
    format: "Single",
    updated: now - days * day,
  });
  let gifts = [
    make(
      1,
      0.04,
      0,
      75,
      true,
      "Waiting",
      "To your next big idea. Merry Christmas!",
    ),
    make(3, 1, 3, 50, false, "Opened", "A little something for graduation."),
    make(5, 2, 1, 100, false, "Waiting", "Wishing you a bright new year."),
    make(6, 3, 5, 25, true, "Waiting", "Thanks for always having my back."),
    make(7, 4, 0, 50, false, "Claimed", "Happy birthday!"),
    make(2, 8, 4, 35, false, "Waiting", "Happy holidays."),
    make(8, 12, 4, 150, true, "Claimed", "Congratulations on the move!"),
    make(11, 17, 2, 25, false, "Cancelled", "For your next adventure."),
  ];
  const totals = [50, 150, 95, 80, 200, 125, 75, 160, 105, 190, 225];
  for (let i = 0; i < 11; i++) {
    const t = +new Date(
      new Date(now).getFullYear(),
      new Date(now).getMonth() - 11 + i,
      8,
      14,
    );
    gifts.push(
      make(
        i,
        (now - t) / day,
        i % 6,
        totals[i],
        false,
        i === 5 ? "Expired" : "Claimed",
        "A little something for you.",
      ),
    );
  }
  return {
    name: "Alex Morgan",
    usd: 2250,
    holdings: [160, 120, 95, 50, 150, 70],
    gifts,
    cards: [],
    plans: [],
    hide: false,
  };
}
export function portions(g) {
  const n = g.length;
  const claimed = g.filter((i) => status(i) === "Claimed").length;
  const waiting = g.filter(pending).length;
  return [claimed, waiting, n - waiting - claimed];
}
export function split(amt, method, card = 0) {
  card = Number.isFinite(card)
    ? Math.min(round(amt * 0.95), Math.max(0, round(card)))
    : 0;
  const sold =
    method === "Keep"
      ? 0
      : method === "Spend"
        ? amt
        : Math.min(amt, round(card / 0.95));
  const net = method === "Split" ? round(card) : round(sold * 0.95);
  return { sold, net, kept: round(amt - sold), fee: round(sold - net) };
}
// Allocate in integer cents. Rounding each leg independently can overdraw
// the smallest token when the final leg absorbs the remainder.
export function allocate(legs, sold) {
  const cents = Math.round(sold * 100);
  const total = Math.round(value({ legs }) * 100);
  if (cents < 0 || cents > total) throw RangeError("Sale exceeds selection");
  if (!total || !cents) return [];
  let sum = 0,
    allocated = 0;
  return legs.map(([i, v]) => {
    sum += Math.round(v * 100);
    const next = Math.round((sum * cents) / total);
    const result = [i, (next - allocated) / 100];
    allocated = next;
    return result;
  });
}
export function credit(h, legs, fraction = 1) {
  const next = h.slice();
  for (const [i, v] of legs) next[i] = round(next[i] + v * fraction);
  return next;
}
export function refresh(d, now = Date.now()) {
  let holdings = d.holdings,
    usd = d.usd,
    dirty = false;
  let gifts = d.gifts.map((g) => {
    if (status(g, now) === "Expired" && g.status !== "Expired") {
      dirty = true;
      if (!g.incoming) {
        if (g.pot) usd = round(usd + value(g));
        else holdings = credit(holdings, g.legs);
      }
      return { ...g, status: "Expired", updated: g.end };
    }
    return g;
  });
  return runPlans(dirty ? { ...d, holdings, usd, gifts } : d, now);
}
export function update(d, g, patch) {
  return {
    ...d,
    gifts: d.gifts.map((it) =>
      it.id === g.id ? { ...it, ...patch, updated: Date.now() } : it,
    ),
  };
}
export const storage = "giftavo.local.v1";
/** The dashboard starts empty (G10): gifts and balances come from the chain, not from a sample profile. */
export function blank() {
  return {
    name: "",
    usd: 0,
    holdings: [0, 0, 0, 0, 0, 0],
    gifts: [],
    cards: [],
    plans: [],
    hide: false,
  };
}
export function read() {
  return blank();
}
const enc = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
const dec = (s) =>
  Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
export async function seal(g) {
  const raw = crypto.getRandomValues(new Uint8Array(32)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "encrypt",
  ]);
  const body = new TextEncoder().encode(
    JSON.stringify([
      g.id,
      g.from,
      g.to,
      g.style,
      g.start,
      g.end,
      g.legs,
      g.note,
      g.format,
      g.guard || "",
    ]),
  );
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    body,
  );
  return (
    location.origin +
    "/dashboard/#gift=" +
    [enc(raw), enc(iv), enc(new Uint8Array(cipher))].join(".")
  );
}
export async function unseal(url) {
  const code = url.split("#gift=")[1];
  if (!code || code.length > 4000) throw Error();
  const [raw, iv, cipher] = code.split(".").map(dec);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
    "decrypt",
  ]);
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv },
    key,
    cipher,
  );
  const [id, from, to, style, start, end, legs, note, format, guard] =
    JSON.parse(new TextDecoder().decode(bytes));
  if (
    ![id, from, to, note, format].every(
      (s) => typeof s === "string" && s.length <= 300,
    ) ||
    !styles.includes(style) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Array.isArray(legs) ||
    !legs.length ||
    legs.length > 5 ||
    !legs.every(
      ([i, v]) =>
        Number.isInteger(i) &&
        assets[i] &&
        v >= 0.01 &&
        Number.isFinite(v) &&
        v <= 1000 &&
        round(v) === v,
    )
  )
    throw Error();
  if (
    new Set(legs.map(([i]) => i)).size !== legs.length ||
    end <= start ||
    !Number.isFinite(+new Date(end)) ||
    !Number.isFinite(+new Date(start))
  )
    throw Error();
  const g = {
    id,
    from,
    to,
    style,
    start,
    end,
    legs,
    note,
    format,
    guard: typeof guard === "string" ? guard : "",
    created: start,
    incoming: true,
    status: "Opened",
    updated: Date.now(),
  };
  if (value(g) > 1000 || value(g) < 10) throw Error();
  return g;
}
export async function hashCode(s) {
  return enc(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  );
}
export const nextMonth = (t, k = 1) => {
  const dt = new Date(t);
  const n = dt.getDate();
  dt.setDate(1);
  dt.setMonth(dt.getMonth() + k);
  dt.setDate(
    Math.min(n, new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate()),
  );
  return +dt;
};
function runPlans(d, now) {
  let dirty = false,
    { holdings, usd, cards, gifts } = d;
  cards = cards.map((card) => {
    if (card.ready && card.ready <= now) {
      dirty = true;
      return { ...card, ready: 0 };
    }
    return card;
  });
  const plans = d.plans.map((p) => {
    let plan = { ...p };
    while (
      plan.index < plan.months &&
      !plan.stopped &&
      nextMonth(plan.first, plan.index) <= now
    ) {
      const base = gifts.find((g) => g.id === plan.id);
      dirty = true;
      const stamp = nextMonth(plan.first, plan.index++);
      if (base.status !== "Claimed") {
        plan.stopped = true;
        break;
      }
      const cost = quote(value(base)).total;
      if (cost > usd) {
        plan.skips = (plan.skips || 0) + 1;
        if (plan.skips >= 2) plan.stopped = true;
        continue;
      }
      plan.skips = 0;
      usd = round(usd - cost);
      const g = {
        ...base,
        id: id(),
        created: stamp,
        updated: stamp,
        start: stamp,
        end: stamp + 30 * day,
        link: "",
        status: "Claimed",
      };
      gifts = [g, ...gifts];
      holdings = credit(holdings, g.legs);
    }
    return plan;
  });
  return dirty ? { ...d, gifts, holdings, usd, cards, plans } : d;
}
