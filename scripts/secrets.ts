/**
 * Secret patterns, refused in the repo (scripts/check-secrets.ts, CI) and in every public export (scripts/publish.ts):
 * keys, tokens, mnemonics, keystores, env files.
 */
export const SECRET_PATTERNS: { what: string; re: RegExp }[] = [
  { what: "a PEM private key", re: new RegExp(["-----BEG", "IN [A-Z ]*PRIV", "ATE KEY-----"].join("")) },
  { what: "an OpenSSH private key", re: new RegExp(["-----BEG", "IN OPENSSH PRIV", "ATE KEY-----"].join("")) },
  { what: "a GitHub token", re: /\b(ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/ },
  { what: "a Telegram bot token", re: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/ },
  { what: "a labelled private key", re: /(private[_ ]?key|secret[_ ]?key|PRIVATE_KEY|signer[_ ]?key)\s*[:=]\s*["']?(0x)?[0-9a-fA-F]{64}\b/i },
  { what: "a mnemonic", re: /\b(mnemonic|seed phrase)\s*[:=]\s*["']?([a-z]+\s+){11,23}[a-z]+/i },
  { what: "an encrypted keystore", re: /"ciphertext"\s*:\s*"[0-9a-f]{32,}"/ },
  { what: "an API key in a URL", re: /\.alchemy\.com\/v2\/[A-Za-z0-9_-]{20,}/ },
  // patterns that would match this file are built from pieces; anvil's first default key from halves so this file never contains it whole
  { what: "a well-known anvil key", re: new RegExp(["ac0974bec39a17e36ba4a6b4d238ff94", "4bacb478cbed5efcae784d7bf4f2ff80"].join("")) },
];

/** Files that are secrets by name. `.env.example` (names only) is the one allowed env file. */
export const SECRET_FILES = /(^|\/)(\.env(\..*)?|.*\.(pem|key|p12|keystore)|alerts\.env|id_(rsa|ed25519)[^/]*)$/;

export function secretFindings(path: string, text: string): string[] {
  const out: string[] = [];
  if (SECRET_FILES.test(path) && !path.endsWith(".env.example") && !path.endsWith(".pub")) out.push(`${path}: a secrets file`);
  for (const p of SECRET_PATTERNS) if (p.re.test(text)) out.push(`${path}: ${p.what}`);
  return out;
}
