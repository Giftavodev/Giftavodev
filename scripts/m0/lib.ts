/**
 * M0 day-1 verification runner: shared types and helpers (Backend section 13, M0). Read-only: it sends no transaction
 * and holds no key.
 */
import { inflateSync } from "node:zlib";
import { createPublicClient, http, type Address, type Hex, type PublicClient } from "viem";

/**
 * VERIFIED  read from the chain or the issuer's page and matches what the build relies on
 * REPLACED  the spec's value was wrong or incomplete; `value` holds what the chain or page says instead
 * UNVERIFIED could not be confirmed yet (`note` says what is missing)
 * PENDING   needs time (a weekend of data); `readyBy` gives the date
 * MOCK      not on the test chain; the repo's own mock stands in (SPEC_NOTES N-001)
 * DEPLOY    not on the test chain; the canonical public code is deployed there (SPEC_NOTES N-001)
 */
export const STATUSES = ["VERIFIED", "REPLACED", "UNVERIFIED", "PENDING", "MOCK", "DEPLOY"] as const;
export type Status = (typeof STATUSES)[number];

export type Row = {
  id: string;
  test: "T1" | "T2" | "T3" | "T5" | "T6" | "T7" | "T8" | "T12";
  chainId: number;
  item: string;
  value: string;
  block: number;
  status: Status;
  evidence: string;
  specValue?: string;
  readyBy?: string;
  note?: string;
};

export type ChainFacts = {
  generatedAt: string;
  runner: string;
  blocks: Record<string, number>;
  rows: Row[];
};

/** A client on one explicit RPC (never a library default list), with generous timeouts and retries (playbook 12-6, 12-36). */
export function client(rpc: string): PublicClient {
  return createPublicClient({ transport: http(rpc, { timeout: 30_000, retryCount: 4, retryDelay: 1_500 }) }) as PublicClient;
}

/** Every 4-byte value pushed by PUSH4 in a bytecode: the function selectors a Solidity dispatcher compares against. */
export function pushedSelectors(code: Hex | undefined): Set<string> {
  const out = new Set<string>();
  if (!code || code === "0x") return out;
  const b = Buffer.from(code.slice(2), "hex");
  for (let i = 0; i < b.length; i++) {
    const op = b[i]!;
    if (op >= 0x60 && op <= 0x7f) {
      const n = op - 0x5f;
      if (n === 4 && i + 4 < b.length) out.add(b.subarray(i + 1, i + 5).toString("hex"));
      i += n;
    }
  }
  return out;
}

/** The address held in a storage word (the low 20 bytes), or null when the word is empty. */
export function wordToAddress(word: Hex | undefined): Address | null {
  if (!word || /^0x0*$/.test(word)) return null;
  return `0x${word.slice(-40)}` as Address;
}

export const EIP1967_IMPL_SLOT: Hex = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc";
export const EIP1967_BEACON_SLOT: Hex = "0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50";

/** Text of a PDF: inflates every Flate stream and joins the literal strings shown by text operators. */
export function pdfText(pdf: Uint8Array): string {
  const bin = Buffer.from(pdf).toString("latin1");
  const parts: string[] = [];
  const re = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (let m = re.exec(bin); m; m = re.exec(bin)) {
    let data: string;
    try {
      data = inflateSync(Buffer.from(m[1]!, "latin1")).toString("latin1");
    } catch {
      continue;
    }
    for (const line of data.split("\n")) {
      const strings = [...line.matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((x) => x[1]!.replace(/\\([()\\])/g, "$1"));
      if (strings.length) parts.push(strings.join(""));
      if (/\b(T\*|Td|TD|ET)\b/.test(line)) parts.push(" ");
    }
  }
  return parts.join("").replace(/\s+/g, " ");
}

/** "Additional Selling Restrictions <value> Post-issuance information" in a final terms text. */
export function additionalSellingRestrictions(text: string): string | null {
  const m = /Additional Selling Restrictions\s+(.*?)\s+Post-issuance information/.exec(text);
  return m ? m[1]!.trim() : null;
}

/** The prohibited-investor jurisdictions sentence on the issuer's restricted-jurisdictions page. */
export function prohibitedJurisdictions(text: string): string[] | null {
  const m = /following jurisdictions[^:]*:\s*([^.]+)\./i.exec(text);
  if (!m) return null;
  return m[1]!
    .replace(/\band\b/g, ",")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The named restricted places in the offer sentence ("including, without limitation, the U.S., Canada, ..."). */
export function namedRestrictions(text: string): string[] | null {
  const m = /including,? without limitation,?\s*(.*?),? as set out/i.exec(text);
  if (!m) return null;
  return m[1]!
    .replace(/\band\b/g, ",")
    .replace(/^the\s+/i, "")
    .split(",")
    .map((s) => s.trim().replace(/^the\s+/i, ""))
    .filter(Boolean);
}

/** A P-256 test vector for the RIP-7212 precompile: hash(32) | r(32) | s(32) | x(32) | y(32), and a tampered copy. */
export async function p256Vector(): Promise<{ valid: Hex; invalid: Hex }> {
  const key = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const msg = new TextEncoder().encode("giftavo m0 p256 probe");
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, msg));
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", key.publicKey)); // 0x04 | x | y
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", msg));
  const hex = (u: Uint8Array) => Buffer.from(u).toString("hex");
  const valid = `0x${hex(hash)}${hex(sig)}${hex(pub.subarray(1))}` as Hex;
  const bad = Uint8Array.from(hash);
  bad[0] = bad[0]! ^ 0xff;
  const invalid = `0x${hex(bad)}${hex(sig)}${hex(pub.subarray(1))}` as Hex;
  return { valid, invalid };
}

/** The first Monday after the next `weekends` full weekends from `from` (UTC dates, yyyy-mm-dd). */
export function readyAfterWeekends(from: Date, weekends: number): string {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  // a weekend counts only if its Saturday has not started yet
  let seen = 0;
  while (true) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() === 6) seen++;
    if (seen === weekends && d.getUTCDay() === 1) return d.toISOString().slice(0, 10);
  }
}
