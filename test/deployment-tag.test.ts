/** N-014: each deployment on a chain gets its own database schema and Redis prefix. */
import { expect, test } from "bun:test";
import { deploymentTag, settings, type Deployment } from "../src/lib/config.ts";

const dep = (registry: string) => ({ chainId: 46630, registry, indexFromBlock: 1 }) as unknown as Deployment;

test("the tag is the registry's first 8 hex digits, lower case", () => {
  expect(deploymentTag({ registry: "0xF27Efb2D3054783dd8F5BE4136435E9A3f1b3a92" })).toBe("f27efb2d");
});

test("a redeploy on testnet gets a new schema; the retired one keeps its own", () => {
  const prev = process.env.GIFTAVO_NETWORK;
  process.env.GIFTAVO_NETWORK = "testnet";
  try {
    const a = settings({ deployment: dep("0xF27Efb2D3054783dd8F5BE4136435E9A3f1b3a92"), aa: null });
    const b = settings({ deployment: dep("0x1234567890abcdef1234567890abcdef12345678"), aa: null });
    expect(a.dbSchema).toBe("chain_46630_f27efb2d");
    expect(b.dbSchema).toBe("chain_46630_12345678");
  } finally {
    if (prev === undefined) delete process.env.GIFTAVO_NETWORK;
    else process.env.GIFTAVO_NETWORK = prev;
  }
});
