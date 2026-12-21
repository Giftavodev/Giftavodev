#!/usr/bin/env bun
/**
 * Resend check (owner setup 2026-12-20, N-021, N-022). Run by the owner only; nothing here runs on its own.
 *   bun scripts/email/resend.ts            is giftavo.org verified in Resend? (domain status and each DNS record; with a
 *                                          "sending access" key: one send to Resend's test inbox delivered@resend.dev)
 *   bun scripts/email/resend.ts --send     the same, then ONE test notification email to an address typed at a prompt
 * The key is RESEND_API_KEY from the repo's .env (scripts/email/save-resend-key.sh); it is never printed. The address is
 * not printed or logged either. Testnet flows keep the mock email (N-015): this script does not change any setting.
 */
import { MAINNET } from "../../packages/config/chains.ts";
import { EmailFailed, ResendEmail } from "../../src/lib/email.ts";
import { FOOTER } from "../../src/services/notifier.ts";

const DOMAIN = MAINNET.domain;
const FROM = process.env.EMAIL_FROM || `Giftavo <gifts@${DOMAIN}>`;
const key = process.env.RESEND_API_KEY?.trim();
if (!key || !/^re_[A-Za-z0-9_]{16,}$/.test(key)) {
  console.error("STOP: no Resend key saved (bash scripts/email/save-resend-key.sh). Nothing was sent.");
  process.exit(1);
}
const scrub = (t: string) => t.split(key).join("[key]").replace(/[^\x20-\x7e]/g, "").slice(0, 160);
const get = async (path: string) => {
  const r = await fetch(`https://api.resend.com${path}`, { headers: { authorization: `Bearer ${key}`, accept: "application/json" }, signal: AbortSignal.timeout(15_000) }).catch((e: Error) => {
    throw new Error(`Resend could not be reached: ${e.name}`);
  });
  return { status: r.status, json: (await r.json().catch(() => ({}))) as Record<string, any> };
};

type Rec = { record?: string; type?: string; name?: string; status?: string };
let verified: boolean | null = null;
const list = await get("/domains");
if (list.status === 401 && /restricted/i.test(String(list.json.name ?? ""))) {
  // a "sending access" key cannot read domains; Resend's test inbox (delivered@resend.dev, no real person) takes a send
  // only from a verified domain, so one send there answers the question
  try {
    await new ResendEmail(key, FROM).send({ kind: "setup-check", to: "delivered@resend.dev", subject: "Giftavo domain check", text: "Domain check to Resend's test inbox." });
    verified = true;
    console.log(`domain: ${DOMAIN} VERIFIED (sending key: Resend accepted a send from ${FROM} to its test inbox delivered@resend.dev)`);
  } catch (e) {
    verified = false;
    console.log(`domain: ${DOMAIN} NOT VERIFIED for sending (${e instanceof EmailFailed ? scrub(e.message) : "refused"}). Press "Verify" in Resend → Domains, then run this again.`);
  }
} else if (list.status !== 200) {
  console.error(`STOP: Resend refused the key: HTTP ${list.status} ${scrub(String(list.json.name ?? list.json.message ?? ""))}. Nothing was sent.`);
  process.exit(1);
} else {
  const d = ((list.json.data ?? []) as { id: string; name: string; status: string; region?: string }[]).find((x) => x.name.toLowerCase() === DOMAIN);
  if (!d) {
    console.error(`STOP: ${DOMAIN} is not added in this Resend account (Domains → Add domain). Nothing was sent.`);
    process.exit(1);
  }
  const one = await get(`/domains/${d.id}`);
  verified = d.status === "verified";
  console.log(`domain: ${DOMAIN} ${d.status.toUpperCase()}${d.region ? ` (region ${d.region})` : ""}`);
  for (const r of ((one.json.records ?? []) as Rec[])) console.log(`  ${(r.record ?? "").padEnd(6)} ${(r.type ?? "").padEnd(5)} ${(r.name ?? "").padEnd(28)} ${r.status ?? ""}`);
  if (!verified) console.log(`Not verified yet: DNS changes at name.com can take up to a few hours; press "Verify" in Resend → Domains, then run this again.`);
}

if (process.argv.includes("--send")) {
  if (verified === false) {
    console.error(`STOP: ${DOMAIN} is not verified, so Resend would refuse the email. Nothing was sent.`);
    process.exit(1);
  }
  const to = (prompt("Send ONE test email to (type the address, then Enter):") ?? "").trim();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}$/.test(to)) {
    console.error("STOP: that is not an email address. Nothing was sent.");
    process.exit(1);
  }
  try {
    const r = await new ResendEmail(key, FROM).send({
      kind: "setup-test",
      to,
      subject: "Giftavo test notification",
      text: `This is a test notification from Giftavo, sent from ${DOMAIN} to check that email works. Nothing is wrong and there is nothing to do.${FOOTER}`,
    });
    console.log(`Sent: one test email from ${FROM} (Resend id ${r.id.slice(0, 18)}…). Check the inbox and the spam folder.`);
  } catch (e) {
    console.error(`FAILED: ${e instanceof EmailFailed ? scrub(e.message) : "the email could not be sent"}. Nothing else was sent.`);
    process.exit(1);
  }
}
