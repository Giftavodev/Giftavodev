/**
 * Client-side note encryption (F1 step 6): the note is encrypted in the browser with a key derived from the link
 * secret, so link-svc only ever stores ciphertext. Format: 0x01 | iv(12) | ciphertext | tag(16), AES-256-GCM, key =
 * HKDF-SHA256(link secret, salt "giftavo note", info "note v1"). The same code runs in the app and in tests.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { hexToBytes, bytesToHex, type Hex } from "viem";

function key(secret: Hex): Buffer {
  return Buffer.from(hkdfSync("sha256", hexToBytes(secret), Buffer.from("giftavo note"), Buffer.from("note v1"), 32));
}

export function encryptNote(secret: Hex, text: string): Hex {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(secret), iv);
  const body = Buffer.concat([c.update(text, "utf8"), c.final(), c.getAuthTag()]);
  return bytesToHex(Buffer.concat([Buffer.from([1]), iv, body]));
}

export function decryptNote(secret: Hex, ct: Hex): string {
  const b = Buffer.from(hexToBytes(ct));
  if (b[0] !== 1) throw new Error("not a note ciphertext");
  const d = createDecipheriv("aes-256-gcm", key(secret), b.subarray(1, 13));
  d.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([d.update(b.subarray(13, b.length - 16)), d.final()]).toString("utf8");
}

/** The shape link-svc accepts: version byte, 12-byte iv, at least one byte, 16-byte tag, and not readable text. */
export function looksLikeCiphertext(ct: Hex, maxBytes = 4096): boolean {
  const b = Buffer.from(hexToBytes(ct));
  if (b.length < 1 + 12 + 1 + 16 || b.length > maxBytes || b[0] !== 1) return false;
  const body = b.subarray(13);
  const printable = [...body].filter((x) => x >= 0x20 && x < 0x7f).length;
  return body.length < 24 || printable / body.length < 0.9;
}
