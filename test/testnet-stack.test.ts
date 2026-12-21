/** DEPLOY-PROD section 4: the testnet stack beside mainnet takes its own Redis DB, bundler address and ports. */
import { expect, test } from "bun:test";
import { loadAa, settings, type Deployment } from "../src/lib/config.ts";

const dep = { chainId: 46630, registry: "0xF27Efb2D3054783dd8F5BE4136435E9A3f1b3a92", indexFromBlock: 1 } as unknown as Deployment;

function withEnv<T>(env: Record<string, string | undefined>, f: () => T): T {
  const prev = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(env)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  try {
    return f();
  } finally {
    for (const [k, v] of Object.entries(prev)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

test("Redis DB 7 by default; DB 8 only for the testnet stack; mainnet refuses DB 8", () => {
  expect(withEnv({ GIFTAVO_NETWORK: "testnet", REDIS_DB: undefined }, () => settings({ deployment: dep, aa: null }).redisDb)).toBe(7);
  expect(withEnv({ GIFTAVO_NETWORK: "testnet", REDIS_DB: "8", BULLMQ_PREFIX: "giftavo-testnet" }, () => {
    const s = settings({ deployment: dep, aa: null });
    return [s.redisDb, s.queuePrefix];
  })).toEqual([8, "giftavo-testnet"]);
  expect(() => withEnv({ GIFTAVO_NETWORK: "mainnet", CONFIRM_MAINNET: "4663", REDIS_DB: "8" }, () => settings({ deployment: { ...dep, chainId: 4663 } as Deployment, aa: null }))).toThrow("DB 7");
  expect(() => withEnv({ GIFTAVO_NETWORK: "testnet", REDIS_DB: "9" }, () => settings({ deployment: dep, aa: null }))).toThrow("DB 7");
});

test("BUNDLER_URL replaces the record's bundler address; without it the record stays", () => {
  const rec = loadAa(46630);
  if (!rec) return; // no testnet record on this machine
  expect(withEnv({ BUNDLER_URL: undefined }, () => loadAa(46630)!.bundlerUrl)).toBe(rec.bundlerUrl);
  const moved = withEnv({ BUNDLER_URL: "http://127.0.0.1:9792" }, () => loadAa(46630)!);
  expect(moved.bundlerUrl).toBe("http://127.0.0.1:9792");
  expect(moved.entryPoint).toBe(rec.entryPoint);
});
