/** The health rules of scripts/prod/health.ts (public logic; the package itself is tested in deploy/prod/test). */
import { describe, expect, test } from "bun:test";
import { evaluate, UNITS } from "../../scripts/prod/health.ts";

describe("health rules", () => {
  const good = { units: Object.fromEntries(UNITS.map((u) => [u, "active"])), apiOk: true, bundlerOk: true, beats: { indexer: "ok", "keeper-a": "ok", "claim-relayer": "no heartbeat yet" }, head: 1_000_000, indexedTo: 999_000, diskFreePct: 40, memUsedPct: 50, wasDiskLow: false, wasMemHigh: false };
  test("everything up: every check passes (the relayer beats only when it relays, so it is not checked)", () => {
    expect(evaluate(good).filter((c) => !c.ok)).toEqual([]);
  });
  test("a unit down, the API or the bundler silent: serious; a late heartbeat or a catching-up indexer: not serious", () => {
    const c = evaluate({ ...good, units: { ...good.units, "keeper-b": "failed" }, apiOk: false, bundlerOk: false, beats: { indexer: "late (12 min)" }, indexedTo: 990_000 });
    const failed = Object.fromEntries(c.filter((x) => !x.ok).map((x) => [x.key, x.severity]));
    expect(failed).toEqual({ "unit-down-keeper-b": "critical", "api-down": "critical", "bundler-down": "critical", "heartbeat-late-indexer": "low", "indexer-behind": "low" });
  });
  test("disk under 10% opens disk-low; it clears only at 12% (no flapping); memory 90% and 85% likewise", () => {
    const disk = (pct: number, was: boolean) => evaluate({ ...good, diskFreePct: pct, wasDiskLow: was }).find((c) => c.key === "disk-low")!.ok;
    expect([disk(9.9, false), disk(11, false), disk(11, true), disk(12.1, true)]).toEqual([false, true, false, true]);
    const mem = (pct: number, was: boolean) => evaluate({ ...good, memUsedPct: pct, wasMemHigh: was }).find((c) => c.key === "memory-high")!.ok;
    expect([mem(91, false), mem(88, false), mem(88, true), mem(84, true)]).toEqual([false, true, false, true]);
  });
});
