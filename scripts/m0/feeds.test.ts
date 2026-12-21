import { describe, expect, test } from "bun:test";
import { pad, type Hex } from "viem";
import { analyzeHistory, replayRoles, t2PassLine, TOPIC, type Round } from "./feeds.ts";

const ts = (iso: string) => Date.parse(iso) / 1000;
const r = (iso: string, answer: bigint, id = 0n): Round => ({ id, answer, updatedAt: ts(iso) });

describe("feed history", () => {
  // Thursday to Monday: updates every 30 min in hours, nothing from Friday 20:23 to Monday 01:00
  const rounds = [
    r("2026-12-03T20:00:00Z", 100_00000000n),
    r("2026-12-03T20:30:00Z", 101_00000000n),
    r("2026-12-04T20:23:00Z", 102_00000000n),
    r("2026-12-07T01:00:00Z", 103_02000000n),
    r("2026-12-07T01:30:00Z", 103_00000000n),
  ];

  test("finds the weekend gap and keeps it out of the in-hours gaps", () => {
    const h = analyzeHistory(rounds);
    expect(h.weekend?.gapS).toBe(ts("2026-12-07T01:00:00Z") - ts("2026-12-04T20:23:00Z"));
    expect(h.weekend?.movePct).toBe(1);
    expect(h.inHoursMaxGapS).toBe(ts("2026-12-04T20:23:00Z") - ts("2026-12-03T20:30:00Z"));
    expect(h.inHoursMedianGapS).toBe(1800);
  });

  test("the pass line needs both halves", () => {
    const h = analyzeHistory(rounds);
    expect(t2PassLine(h, 86_400)).toEqual({ stops: true, heartbeatTellsOpenFromClosed: false, pass: false });
    expect(t2PassLine(h, 3_600).pass).toBe(true);
  });

  test("no weekend in the data means no stop is shown", () => {
    const h = analyzeHistory(rounds.slice(0, 2));
    expect(h.weekend).toBeNull();
    expect(t2PassLine(h, 3_600).pass).toBe(false);
  });
});

describe("role replay", () => {
  const role = pad("0x01") as Hex;
  const a = "0x00000000000000000000000000000000000000aa";
  const b = "0x00000000000000000000000000000000000000bb";
  const log = (n: number, t0: Hex, ...rest: Hex[]) => ({ blockNumber: BigInt(n), logIndex: 0, topics: [t0, ...rest], data: "0x" as Hex });

  test("grants and revokes replay in block order, whatever the input order", () => {
    const out = replayRoles([
      log(3, TOPIC.roleRevoked, role, pad(a), pad(b)),
      log(1, TOPIC.roleGranted, role, pad(a), pad(b)),
      log(2, TOPIC.roleGranted, role, pad(b), pad(a)),
    ]);
    expect([...out.holders.get(role)!]).toEqual([b]);
  });

  test("blocked set and upgrades", () => {
    const out = replayRoles([log(1, TOPIC.blocked, pad(a)), log(2, TOPIC.blocked, pad(b)), log(3, TOPIC.unblocked, pad(a)), log(4, TOPIC.upgraded, pad(b))]);
    expect([...out.blocked]).toEqual([b]);
    expect(out.upgrades).toEqual([b]);
  });
});
