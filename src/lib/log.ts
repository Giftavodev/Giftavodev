/**
 * The one logger every service uses. It never writes a secret: before a line leaves the process it is passed through
 * `redact`, which removes link secrets (URL fragments), 32-byte hex values (keys, link keys, secrets), email
 * addresses, card numbers and security codes, and any field whose name marks it as secret.
 * Backend 11 service test: "no card data or link secret in any log" (test/services/log.test.ts and the flow suite).
 */
import { appendFileSync } from "node:fs";
import { redactRpc } from "./rpc.ts";

const SECRET_FIELD = /(secret|private|password|passphrase|mnemonic|seed|kek|dek|card_?number|pan|cvv|cvc|security_?code|code|email|name_ct|email_ct|signature|authorization|cookie)/i;

const RULES: [RegExp, string][] = [
  [/#[A-Za-z0-9_\-+/=.~%]{16,}/g, "#[fragment]"], // link fragments
  [/\b0x[0-9a-fA-F]{64}\b/g, "0x[32 bytes]"], // keys, secrets, hashes
  [/\b[0-9a-fA-F]{64}\b/g, "[32 bytes]"],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  [/\b(?:\d[ -]?){13,19}\b/g, "[digits]"], // card numbers
];

export function redact(text: string): string {
  let t = redactRpc(text); // a private RPC URL holds a key

  for (const [re, by] of RULES) t = t.replace(re, by);
  return t;
}

function clean(v: unknown, depth = 0): unknown {
  if (depth > 6) return "[deep]";
  if (typeof v === "string") return redact(v);
  if (typeof v === "bigint") return v.toString();
  if (v instanceof Error) return redact(`${v.name}: ${v.message}`);
  if (Array.isArray(v)) return v.map((x) => clean(x, depth + 1));
  if (v && typeof v === "object") {
    const o: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_FIELD.test(k) ? "[hidden]" : clean(x, depth + 1);
    return o;
  }
  return v;
}

type Sink = (line: string) => void;
const sinks: Sink[] = [(l) => process.stdout.write(l + "\n")];
if (process.env.GIFTAVO_LOG_FILE) {
  const f = process.env.GIFTAVO_LOG_FILE;
  sinks.push((l) => appendFileSync(f, l + "\n"));
}

/** Tests capture every line to check that no secret ever reaches a log. */
export function addLogSink(s: Sink) {
  sinks.push(s);
  return () => {
    const i = sinks.indexOf(s);
    if (i >= 0) sinks.splice(i, 1);
  };
}

export function quietStdout(quiet: boolean) {
  if (quiet && sinks[0]) sinks[0] = () => {};
}

export type Logger = {
  info: (msg: string, data?: Record<string, unknown>) => void;
  warn: (msg: string, data?: Record<string, unknown>) => void;
  error: (msg: string, data?: Record<string, unknown>) => void;
};

export function logger(service: string): Logger {
  const write = (level: string, msg: string, data?: Record<string, unknown>) => {
    const line = JSON.stringify({ t: new Date().toISOString(), level, service, msg: redact(msg), ...(data ? { data: clean(data) } : {}) });
    for (const s of sinks) s(line);
  };
  return {
    info: (m, d) => write("info", m, d),
    warn: (m, d) => write("warn", m, d),
    error: (m, d) => write("error", m, d),
  };
}
