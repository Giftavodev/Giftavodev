import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/dashboard/lib/ledger.js";

const now = +new Date(2026, 11, 18, 9);
const base = {
  id: L.id(),
  legs: [[0, 50]],
  from: "A",
  to: "B",
  format: "Single",
  note: "A Noël surprise 🎄",
  style: "wrap",
  start: now,
  end: now + 30 * L.day,
  status: "Waiting",
};
const wallet = (gift = base) => ({
  usd: 300,
  gifts: [gift],
  holdings: [0, 0, 0, 0, 0, 0],
  cards: [],
  plans: [],
});

test("Fee tiers and the $50 worked example", () => {
  assert.deepEqual(L.quote(50), { fee: 1, spread: 0.25, total: 51.25 });
  assert.equal(L.quote(24.99).fee, 0.5);
  assert.equal(L.quote(25).fee, 1);
  assert.equal(L.quote(50, true).total, 51);
  assert.deepEqual(L.split(50, "Spend"), {
    net: 47.5,
    sold: 50,
    fee: 2.5,
    kept: 0,
  });
  assert.deepEqual(L.split(50, "Keep"), { net: 0, sold: 0, fee: 0, kept: 50 });
  assert.deepEqual(L.split(51, "Split", 22.95), {
    net: 22.95,
    sold: 24.16,
    fee: 1.21,
    kept: 26.84,
  });
});
test("No negative preview, including invalid and oversized card amounts", () => {
  for (const card of [-1, 0, NaN, Infinity, 0.01, 25, 50, 501.5]) {
    const { sold, fee, net, kept } = L.split(50, "Split", card);
    assert.ok(kept >= 0 && net >= 0 && fee >= 0 && sold <= 50);
    assert.equal(L.round(kept + net + fee), 50);
  }
});
test("Proportional bundle sales balance to a cent without overdrawing a small leg", () => {
  const legs = [
    [0, 0.01],
    [1, 25],
    [2, 0.07],
    [3, 26.91],
    [4, 0.01],
  ];
  for (let n = 0; n <= 5200; n++) {
    const sold = L.allocate(legs, n / 100);
    assert.equal(L.value({ legs: sold }), n / 100);
    sold.forEach(([i, v]) => assert.ok(v >= 0 && v <= legs[i][1]));
  }
  assert.throws(() => L.allocate(legs, 52.01), RangeError);
});
test("Scheduled and expired gifts observe the correct claim window", () => {
  assert.equal(L.status(base, now - 1), "Scheduled");
  assert.equal(L.status(base, now), "Waiting");
  assert.equal(L.status(base, base.end), "Expired");
  assert.equal(L.status({ ...base, status: "Claimed" }, base.end), "Claimed");
});
test("Only unclaimed outgoing gifts are credited at expiry, exactly once", () => {
  const d = wallet();
  const after = L.refresh(d, base.end);
  assert.equal(after.holdings[0], 50);
  assert.equal(after.usd, 300);
  assert.equal(L.refresh(after, base.end + 1), after);
  for (const patch of [
    { incoming: true },
    { status: "Cancelled" },
    { status: "Claimed" },
  ]) {
    assert.equal(
      L.refresh(wallet({ ...base, ...patch }), base.end).holdings[0],
      0,
    );
  }
});
test("Monthly plan respects month ends, budget and its final instalment", () => {
  const first = +new Date(2027, 0, 31, 12);
  assert.equal(new Date(L.nextMonth(first)).getDate(), 28);
  assert.equal(new Date(L.nextMonth(first, 2)).getDate(), 31);
  const d = wallet({ ...base, status: "Claimed" });
  d.plans = [{ id: base.id, first, index: 1, months: 3 }];
  const after = L.refresh(d, L.nextMonth(first, 3));
  assert.equal(after.usd, 197.5);
  assert.equal(after.holdings[0], 100);
  assert.equal(after.gifts.length, 3);
  assert.equal(L.refresh(after, L.nextMonth(first, 4)), after);
  const low = L.refresh({ ...d, usd: 20 }, L.nextMonth(first, 2));
  assert.ok(low.plans[0].stopped);
  assert.equal(low.gifts.length, 1);
});
test("Card hold clears once at its deadline", () => {
  const d = { ...wallet(), cards: [{ ready: now + L.day }] };
  assert.equal(L.refresh(d, now), d);
  const after = L.refresh(d, now + L.day);
  assert.equal(after.cards[0].ready, 0);
  assert.equal(L.refresh(after, now + L.day), after);
});
test("Local gift links import notes, guarded bundles and recipient data", async () => {
  globalThis.location = { origin: "https://giftavo.test" };
  const payload = {
    ...base,
    guard: await L.hashCode(base.id + "123456"),
    legs: [
      [1, 5.25],
      [3, 55],
    ],
    format: "Bundle",
  };
  const link = await L.seal(payload);
  assert.equal(link.split("#")[0], location.origin + "/dashboard/");
  assert.ok(!link.includes(payload.note));
  const received = await L.unseal(link);
  for (const key of [
    "id",
    "legs",
    "from",
    "to",
    "format",
    "style",
    "note",
    "guard",
    "start",
    "end",
  ])
    assert.deepEqual(received[key], payload[key]);
  assert.equal(received.incoming, true);
  await assert.rejects(L.unseal("abbreviated"));
});
