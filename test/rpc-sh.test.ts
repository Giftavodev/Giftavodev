// scripts/lib/rpc.sh: the RPC pick for the testnet shell scripts, and the filter that keeps a private RPC URL (a key)
// out of their output and logs.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const PRIV = "https://rpc.provider.test/v2/abcdefghijklmnop0123456789";

function sh(script: string, env: Record<string, string> = {}, input?: string) {
  const base = { ...process.env };
  delete base.GIFTAVO_RPC_46630;
  const r = Bun.spawnSync(["bash", "-c", `. "${ROOT}/scripts/lib/rpc.sh"; ${script}`], {
    env: { ...base, ...env },
    stdin: input === undefined ? "ignore" : new TextEncoder().encode(input),
  });
  return { out: r.stdout.toString(), code: r.exitCode };
}

describe("scripts/lib/rpc.sh", () => {
  test("redact replaces the private URL and its key, and leaves other text as it is", () => {
    const text = `request to ${PRIV} failed\nthe key abcdefghijklmnop0123456789 alone\nEnter keystore password:`;
    const { out } = sh(`PRIV_RPC='${PRIV}'; redact`, {}, text);
    expect(out).not.toContain("abcdefghijklmnop0123456789");
    expect(out).toContain("request to [private RPC] failed");
    expect(out).toContain("the key [key] alone");
    expect(out.endsWith("Enter keystore password:")).toBe(true);
  });

  test("redact catches a URL split across two writes", () => {
    const { out } = sh(`PRIV_RPC='${PRIV}'; { printf 'x https://rpc.prov'; sleep 0.2; printf 'ider.test/v2/abcdefghijklmnop0123456789 y'; } | redact`);
    expect(out).toBe("x [private RPC] y");
  });

  test("with no private RPC, redact passes everything through", () => {
    const { out } = sh(`redact`, {}, "plain text\n");
    expect(out).toBe("plain text\n");
  });

  test("no private RPC set: the public RPC", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpcsh-"));
    const { out } = sh(`use_rpc_46630 '${dir}' >/dev/null; echo "$RPC|$PRIV_RPC"`);
    expect(out.trim()).toBe("https://rpc.testnet.chain.robinhood.com|");
  });

  test("a value in .env that is not an http(s) URL: the public RPC, and the value is not printed", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpcsh-"));
    writeFileSync(join(dir, ".env"), "OTHER=1\nGIFTAVO_RPC_46630=not-a-url-secret\n");
    const { out } = sh(`use_rpc_46630 '${dir}'; echo "RPC=$RPC"`);
    expect(out).toContain("RPC=https://rpc.testnet.chain.robinhood.com");
    expect(out).toContain("not an http(s) URL");
    expect(out).not.toContain("not-a-url-secret");
  });

  test("a private RPC that does not answer: the public RPC, and its URL is not printed", () => {
    const dir = mkdtempSync(join(tmpdir(), "rpcsh-"));
    writeFileSync(join(dir, ".env"), `GIFTAVO_RPC_46630="http://127.0.0.1:9/v2/abcdefghijklmnop0123456789"\n`);
    const { out } = sh(`use_rpc_46630 '${dir}' 2>&1; echo "RPC=$RPC"`);
    expect(out).toContain("RPC=https://rpc.testnet.chain.robinhood.com");
    expect(out).toContain("did not answer");
    expect(out).not.toContain("abcdefghijklmnop0123456789");
  });
});
