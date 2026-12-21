import MetalCard from "./MetalCard";
import { useEffect, useState } from "react";
import { QRCodeSVG } from "@/vendor/qrcode";
import { GiftReveal } from "@/components/Social";
import { Icon } from "@/vendor/Icon";
import {
  date,
  money,
  title,
  value,
  day,
  available,
  status,
  pending,
  units,
  assets,
  round,
} from "./lib/ledger";
import * as live from "./lib/live";
import { Totals } from "./Wrap";
import Backup from "./Backup";
// the card preview at the card fee the chain charges now (400 to 700 bps, Backend 9); 5% until the quote answers
function splitAt(amt, method, card, rate) {
  const keep = 1 - rate;
  card = Number.isFinite(card)
    ? Math.min(round(amt * keep), Math.max(0, round(card)))
    : 0;
  const sold =
    method === "Keep"
      ? 0
      : method === "Spend"
        ? amt
        : Math.min(amt, round(card / keep));
  const net = method === "Split" ? round(card) : round(sold * keep);
  return { sold, net, kept: round(amt - sold), fee: round(sold - net) };
}
export default function Details({
  d,
  go,
  panel,
  g,
  holding,
  reload,
  importGift,
}) {
  const [step, set] = useState(holding ? "Spend" : "");
  const [error, warn] = useState(""),
    [pin, code] = useState(""),
    [agreed, agree] = useState(false), // Overview 9: the recipient's plain statement
    [link] = useState(g.link || ""),
    [email, mail] = useState(""),
    [holder, name] = useState(""),
    [quoteNow, quoted] = useState(null),
    [backup, needBackup] = useState(false),
    [asked, skip] = useState(false);
  const [copied, copy] = useState(false),
    [qr, show] = useState(false);
  const total = value(g),
    receiver = panel.recipient || g.incoming;
  const [card, setCard] = useState(round(total * 0.45)),
    [which, choose] = useState(g.legs.map(() => true));
  const chosen = g.legs.filter((_, i) => which[i]),
    balance = value({ legs: chosen });
  const rate = quoteNow ? quoteNow.feeBps / 10000 : 0.05;
  const result = splitAt(balance, step, +card, rate);
  const invalidSplit =
    step === "Split" &&
    (!Number.isFinite(+card) ||
      +card < 0.01 ||
      round(+card) !== +card ||
      result.sold >= balance ||
      +card !== result.net);
  const [busy, wait] = useState(false);
  const plan = d.plans.find((p) => p.id === g.id);
  const [report, finish] = useState(null);
  const guard = g.guard && !holding;
  const unit = (live.state.limits?.unit ?? 86400) * 1000;
  const cap = g.created + (live.state.limits?.extendLimit ?? 180 * 86400) * 1000;
  const [extend, days] = useState(
    Math.max(1, Math.min(30, Math.floor((cap - g.end) / unit))),
  );
  const ph = live.state.cfg?.phase;
  const spendOpen = !ph || (ph.spend && (holding || g.spend !== false));
  const splitOpen = !ph || ph.split;
  const jump = (s) => {
    set(s);
    warn("");
  };
  // the card fee and whether the conversion waits in the queue, from the card quote (Backend 9)
  useEffect(() => {
    if (step !== "Spend" && step !== "Split") return;
    const amt = step === "Spend" ? round(balance * 0.95) : +card;
    if (!(amt > 0)) return;
    const t = setTimeout(() => {
      live
        .cardQuote(amt)
        .then(quoted)
        .catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [step, card, balance]);
  // a guarded gift: the code goes to the recipient's email when the claim screen opens (Backend 3.3)
  const claiming = ["Keep", "Spend", "Split"].includes(step);
  useEffect(() => {
    if (!guard || !receiver || !claiming) return;
    live.guardStart(g.giftId).catch((e) => warn(live.words(e)));
  }, [guard, receiver, claiming, g.giftId]);
  async function act(f) {
    if (busy) return;
    wait(true);
    try {
      await f();
      await reload?.();
      jump("");
    } catch (e) {
      warn(live.words(e));
    }
    wait(false);
  }
  const cancel = () => act(() => live.cancelGift(g));
  const updateLink = () => act(() => live.extendGift(g, extend));
  async function claim(own) {
    if (!holding && !available(g))
      return warn("This gift is no longer available.");
    if (guard && !/^\d{6}$/.test(pin.trim()))
      return warn("Enter the six-digit code from your email.");
    if (!holding && !agreed) return warn(live.PLACE_WARN);
    if (step !== "Keep" && !balance)
      return warn("Choose at least one Stock Token.");
    if (step === "Split" && chosen.length !== 1)
      return warn("Choose one Stock Token for a split.");
    if (invalidSplit) return warn("Enter a valid card amount.");
    if (step !== "Keep" && (!/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(email) || !holder.trim()))
      return warn("Enter the email and the cardholder name for the card.");
    // before a queued conversion the account gets a backup owner first (Backend 4)
    if (step !== "Keep" && quoteNow?.queued && !own && !asked && !d.account?.backup && d.mode !== "wallet")
      return needBackup(true);
    if (busy) return;
    wait(true);
    try {
      const o = {
        method: step,
        which,
        card: step === "Split" ? +card : 0,
        email: email.trim(),
        name: holder.trim(),
        code: pin.trim(),
        own,
      };
      if (holding)
        await live.spendHolding(g.legs[0][0], {
          ...o,
          raw: d.raw[g.legs[0][0]],
        });
      else await live.claimGift(g, o);
      await reload?.();
      finish({
        value: round(total - result.sold),
        order: { amount: result.net, ready: quoteNow?.queued ? 1 : 0 },
      });
    } catch (e) {
      warn(live.words(e));
    }
    wait(false);
  }
  if (backup)
    return (
      <Backup
        d={d}
        reason="queued"
        done={() => {
          needBackup(false);
          skip(true);
          reload?.();
        }}
      />
    );
  if (report)
    return (
      <div className="d-preview">
        {report.order.amount > 0 ? (
          <MetalCard
            mode="prepaid-card"
            amount={money(report.order.amount, true)}
            state={report.order.ready ? "On hold" : "Saved"}
          />
        ) : (
          <GiftReveal />
        )}
        <h3>{holding ? "Card saved" : "Gift claimed"}</h3>
        <p>
          {report.value > 0 ? money(report.value) + " in Stock Tokens. " : ""}
          {report.order.amount > 0
            ? money(report.order.amount) + " on a prepaid card."
            : ""}
        </p>
        {report.order.ready > 0 && (
          <p>Your order is on hold. You can cancel in Wallet during the hold.</p>
        )}
        <button className="primary" onClick={() => go(4)}>
          View wallet <Icon name="wallet" />
        </button>
      </div>
    );
  return (
    <>
      {!holding && !["Spend", "Split"].includes(step) && (
        <div className="d-preview">
          <img src={"/boxes/" + g.style + ".webp"} alt="" />
          <small>
            {receiver ? "From " + g.from : "For " + g.to} · {status(g)}
          </small>
          <h3>
            {money(total)} · {title(g)}
          </h3>
          <p>{g.note}</p>
        </div>
      )}
      {holding && (
        <h3>
          {title(g)} · {money(total)}
        </h3>
      )}
      {!step && (
        <>
          <Totals
            rows={[
              ...g.legs.map((leg) => [
                assets[leg[0]][0],
                units(leg) + " units · " + money(leg[1]),
              ]),
              ["Format", g.format],
              ["Opens", date(g.start)],
              [
                pending(g) ? "Claim by" : "Updated",
                date(pending(g) ? g.end : g.updated),
              ],
            ]}
          />
          {receiver && available(g) && (
            <>
              <p>
                Keep the Stock Tokens, put the value on a prepaid card or do
                both.
              </p>
              <button className="primary" onClick={() => jump("Keep")}>
                Unwrap gift <Icon name="package-open" />
              </button>
            </>
          )}
          {status(g) === "Scheduled" && (
            <p>Come back on {date(g.start)} to open this gift.</p>
          )}
          {!receiver && pending(g) && g.pot && (
            <>
              <p>
                Share this chip-in link. Each person chips in from their own
                wallet. Pot so far {money(total)} · yours {money(g.mine || 0)}.
              </p>
              <input
                aria-label="Gift link"
                value={link}
                readOnly
                onClick={(e) => e.target.select()}
              />
              <div className="choice">
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(link);
                      copy(true);
                    } catch {
                      warn("Select the link above and copy it manually.");
                    }
                  }}
                >
                  <Icon name="copy" size={15} />
                  {copied ? "Copied" : "Copy link"}
                </button>
                {g.mine > 0 && (
                  <button
                    disabled={busy}
                    onClick={() => act(() => live.withdrawContribution(g.potId))}
                  >
                    Withdraw
                  </button>
                )}
              </div>
            </>
          )}
          {!receiver && pending(g) && !g.pot && (
            <>
              {link ? (
                <>
                  <p>
                    {guard
                      ? "Share the link and code separately."
                      : "Only send this link to the recipient. Anyone with it can claim."}
                  </p>
                  <input
                    aria-label="Gift link"
                    value={link}
                    readOnly
                    onClick={(e) => e.target.select()}
                  />
                  <div className="choice">
                    <button
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(link);
                          copy(true);
                        } catch {
                          warn("Select the link above and copy it manually.");
                        }
                      }}
                    >
                      <Icon name="copy" size={15} />
                      {copied ? "Copied" : "Copy link"}
                    </button>
                    <button aria-pressed={qr} onClick={() => show(!qr)}>
                      <Icon name="qr-code" size={16} />
                      QR code
                    </button>
                  </div>
                  {qr && (
                    <div className="qr">
                      <QRCodeSVG
                        size={278}
                        value={link}
                        level="L"
                        includeMargin
                      />
                    </div>
                  )}
                </>
              ) : (
                <p>The link is kept on the device that wrapped this gift.</p>
              )}
              {available(g) && link && !g.plan && (
                <button
                  className="secondary"
                  onClick={() =>
                    importGift(link).catch((e) => warn(live.words(e)))
                  }
                >
                  Open as recipient <Icon name="arrow-up-right" size={16} />
                </button>
              )}
              {!g.plan && (
                <div className="choice">
                  {cap - g.end >= unit && (
                    <button onClick={() => jump("extend")}>Extend expiry</button>
                  )}
                  <button onClick={() => jump("cancel")}>Cancel gift</button>
                </div>
              )}
            </>
          )}
          {plan && !plan.stopped && plan.index < plan.months && (
            <>
              <p>
                Month {plan.index} of {plan.months} · {money(total)} each month
              </p>
              <button className="secondary" onClick={() => jump("stop")}>
                Stop monthly gifts
              </button>
            </>
          )}
          {!pending(g) && (
            <button
              className="primary"
              onClick={() => go(1, { asset: g.legs[0][0], amount: total })}
            >
              Send another gift
            </button>
          )}
        </>
      )}
      {step === "cancel" && (
        <>
          <p>
            Return {money(total)} to your wallet as Stock Tokens? Creation fees
            are non-refundable.
          </p>
          <button className="primary" disabled={busy} onClick={cancel}>
            Confirm cancellation
          </button>
        </>
      )}
      {step === "stop" && (
        <>
          <p>Existing gifts will stay in place.</p>
          <button
            className="primary"
            disabled={busy}
            onClick={() => act(() => live.stopPlan(plan.planId))}
          >
            Confirm stop
          </button>
        </>
      )}
      {step === "extend" && (
        <>
          <label>
            Extra {unit >= day ? "days" : "minutes"}
            <input
              type="number"
              min={1}
              max={Math.floor((cap - g.end) / unit)}
              value={extend}
              onChange={(e) => days(+e.target.value)}
            />
          </label>
          <p>New expiry · {date(g.end + unit * extend)}. The link stays the same.</p>
          <button
            className="primary"
            disabled={
              busy ||
              !Number.isInteger(extend) ||
              extend < 1 ||
              extend * unit > cap - g.end
            }
            onClick={updateLink}
          >
            Save expiry
          </button>
        </>
      )}
      {["Keep", "Spend", "Split"].includes(step) && (
        <>
          <div className="choice">
            {(holding ? ["Spend", "Split"] : ["Keep", "Spend", "Split"]).map(
              (t) => (
                <button
                  key={t}
                  aria-pressed={t === step}
                  disabled={
                    (t === "Spend" && !spendOpen) ||
                    (t === "Split" && (!splitOpen || !spendOpen))
                  }
                  onClick={() => jump(t)}
                >
                  {t}
                </button>
              ),
            )}
          </div>
          {step !== "Keep" && g.legs.length > 1 && (
            <>
              <p>Choose the tokens to convert. You keep the rest.</p>
              {g.legs.map(([i, v], j) => (
                <label className="boxLine" key={i}>
                  <input
                    type="checkbox"
                    checked={which[j]}
                    onChange={() =>
                      choose(which.map((a, k) => (j === k ? !a : a)))
                    }
                  />
                  {assets[i][0]} · {money(v)}
                </label>
              ))}
            </>
          )}
          {step === "Split" && (
            <label>
              Amount on card ($)
              <input
                type="number"
                step=".01"
                value={card}
                min=".01"
                onChange={(e) => setCard(e.target.value)}
              />
            </label>
          )}
          {step !== "Keep" && balance > 0 && !invalidSplit && (
            <MetalCard
              mode="preview"
              state="Preview"
              amount={money(result.net, true)}
            />
          )}
          {invalidSplit ? (
            <p role="alert">
              Enter a dollar amount with up to two decimal places. Leave some
              stock or choose Spend.
            </p>
          ) : (
            <Totals
              rows={[
                ["Stock Tokens kept", money(round(total - result.sold), true)],
                [
                  "Card fee · " + Math.round(rate * 1000) / 10 + "%",
                  money(result.fee, true),
                ],
                ["Prepaid card", money(result.net, true)],
              ]}
            />
          )}
          <p>
            {step === "Keep"
              ? "Keep your tokens in your wallet at no cost. Their value can rise or fall."
              : "The card details are emailed to the address below once the card is issued."}
          </p>
          {step !== "Keep" && quoteNow?.queued && (
            <p>A hold applies before the card is ordered. Cancel in Wallet during the hold.</p>
          )}
          {step !== "Keep" && (
            <div className="inlineFields">
              <label>
                Email for the card
                <input
                  type="email"
                  maxLength={320}
                  value={email}
                  onChange={(e) => mail(e.target.value)}
                />
              </label>
              <label>
                Cardholder name
                <input
                  maxLength={120}
                  value={holder}
                  onChange={(e) => name(e.target.value)}
                />
              </label>
            </div>
          )}
          {guard && (
            <label>
              Gift code
              <input
                inputMode="numeric"
                maxLength={6}
                placeholder="Six digits from your email"
                value={pin}
                onChange={(e) => code(e.target.value)}
              />
            </label>
          )}
          {!holding && (
            <label className="boxLine">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => agree(e.target.checked)}
              />
              {live.PLACE_RECIPIENT}
            </label>
          )}
          <button
            className="primary"
            disabled={busy || invalidSplit || (!balance && step !== "Keep")}
            onClick={() => claim(holding ? d.mode === "wallet" : false)}
          >
            {holding ? "Save card" : "Claim gift"}
            <Icon name="check" />
          </button>
          {!holding && (
            <button
              className="secondary"
              disabled={busy || invalidSplit || (!balance && step !== "Keep")}
              onClick={() => claim(true)}
            >
              Use my own wallet <Icon name="wallet" />
            </button>
          )}
        </>
      )}
      {step && !holding && (
        <button className="d-link" onClick={() => jump("")}>
          Go back
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
