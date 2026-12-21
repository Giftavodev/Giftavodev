import { expect, test } from "bun:test";
import { secretFindings } from "../scripts/secrets.ts";

const j = (...p: string[]) => p.join("");

test("secret patterns are caught (samples built from pieces)", () => {
  expect(secretFindings("a.txt", j("-----BEGIN ", "EC PRIVATE KEY-----"))).toHaveLength(1);
  expect(secretFindings("a.ts", j("PRIVATE_KEY=0x", "ab".repeat(32)))).toHaveLength(1);
  expect(secretFindings("a.ts", j("gh", "p_", "A".repeat(36)))).toHaveLength(1);
  expect(secretFindings("a.ts", j("ac0974bec39a17e36ba4a6b4d238ff94", "4bacb478cbed5efcae784d7bf4f2ff80"))).toHaveLength(1);
  expect(secretFindings("a.json", j('"cipher', 'text": "', "0f".repeat(20), '"'))).toHaveLength(1);
});

test("secrets files by name; .env.example and public keys allowed", () => {
  expect(secretFindings(".env", "")).toHaveLength(1);
  expect(secretFindings("services/.env.local", "")).toHaveLength(1);
  expect(secretFindings("keys/deployer.pem", "")).toHaveLength(1);
  expect(secretFindings(".env.example", "API_KEY=")).toEqual([]);
  expect(secretFindings("id_ed25519.pub", "ssh-ed25519 AAAA")).toEqual([]);
});

test("addresses and hashes are not keys", () => {
  expect(secretFindings("a.ts", "const usdg = '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168'")).toEqual([]);
  expect(secretFindings("a.ts", `const slot = "0x${"ab".repeat(32)}"`)).toEqual([]);
});
