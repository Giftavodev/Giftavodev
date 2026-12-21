import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/vendor/Icon";
import {
  assets,
  styles,
  styleNames,
  money,
  quote,
  today,
  day,
  round,
  date,
} from "./lib/ledger";
import * as live from "./lib/live";
import { disclosure } from "@/data/kova";
export function Totals({ rows }) {
  return (
    <div className="bill">
      {rows.map(([a, b]) => (
        <div key={a}>
          <span>{a}</span>
          <b>{b}</b>
        </div>
      ))}
    </div>
  );
}
const formats = ["Single", "Bundle", "Monthly", "Chip-in"];
const hints = [
  "Choose a Stock Token and wrap it in a personal link.",
  "Choose up to five Stock Tokens. Set each amount below.",
  "One gift each month from your wallet. Stop it at any time. It also stops if two months in a row cannot be paid.",
  "Start a pot and chip in. Others chip in from their own wallets, at least $5 each. When the pot closes it becomes one gift link.",
];
const formatOpen = (i) => {
  const f = live.state.cfg?.phase?.formats;
  return !f || f[["single", "bundle", "monthly", "chipin"][i]];
};
// the claim window's unit on this chain: days on mainnet, minutes on the manual testnet preset
const windowUnit = () =>
  (live.state.limits?.unit ?? 86400) >= 86400 ? "days" : "minutes";
export function PotJoin({ panel, go, reload }) {
  const [pot, set] = useState(null),
    [chip, add] = useState(20),
    [agreed, agree] = useState(false),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  useEffect(() => {
    live
      .potStatus(panel.pot)
      .then(set)
      .catch((e) => warn(live.words(e)));
  }, [panel.pot]);
  const min = live.state.limits?.minContribution ?? 5;
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!(+chip >= min) || round(+chip) !== +chip)
          return warn("Chip in at least " + money(min) + ".");
        if (!agreed) return warn(live.PLACE_WARN);
        wait(true);
        try {
          await live.contribute(panel.pot, +chip);
          await reload?.();
          go(0);
        } catch (x) {
          warn(live.words(x));
          wait(false);
        }
      }}
    >
      {pot && (
        <Totals
          rows={[
            ["Pot so far", money(Number(BigInt(pot.total) / 10000n) / 100, true)],
            ["Closes", date(Number(pot.closeAt) * 1000)],
          ]}
        />
      )}
      <p>{hints[3]}</p>
      <label>
        Contribution ($)
        <input
          value={chip}
          type="number"
          step=".01"
          min={min}
          onChange={(e) => add(e.target.value)}
        />
      </label>
      <label className="boxLine">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => agree(e.target.checked)}
        />
        {live.PLACE_SENDER}
      </label>
      {error && <p role="alert">{error}</p>}
      <button
        className="primary"
        disabled={busy || !pot || pot.state !== "OPEN"}
      >
        {busy ? "Wrapping…" : "Chip in"}
        <Icon name="arrow-right" />
      </button>
    </form>
  );
}
export default function Wrap({ d, panel, go, reload }) {
  const [now] = useState(() => Date.now());
  const [step, page] = useState(0),
    [style, choose] = useState(panel.style || "wrap");
  const [format, change] = useState(() => {
    const want = panel.bundle
      ? 1
      : panel.style === "group"
        ? 3
        : panel.style === "monthly"
          ? 2
          : 0;
    return formatOpen(want) ? want : 0;
  });
  const [to, name] = useState(panel.recipient || ""),
    [note, write] = useState(""),
    [own, setOwn] = useState(!!panel.held);
  const [hold, set] = useState([
    { i: panel.asset || 0, v: panel.amount || 50 },
  ]);
  const [agreed, agree] = useState(false); // Overview 9: the sender's plain statement
  const [days, expiry] = useState(30),
    [start, schedule] = useState(""),
    [code, protect] = useState(""),
    [guard, toggle] = useState(false),
    [atOpen, buyAt] = useState(false);
  const [months, length] = useState(3),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  const form = useRef(null);
  useLayoutEffect(() => {
    const dialog = form.current?.closest("dialog");
    if (!dialog) return;
    dialog.scrollTop = 0;
    if (dialog.open)
      form.current.querySelector(".steps")?.focus({ preventScroll: true });
  }, [step]);
  const shared = format === 3,
    monthly = format === 2;
  const legs = hold.map((o) => [o.i, round(+o.v)]);
  const amount = round(legs.reduce((total, [, v]) => total + v, 0));
  if (shared) legs[0][1] = amount;
  const fromHoldings = own && format < 2;
  const { total, fee, spread } = quote(amount, fromHoldings);
  const debit = fromHoldings ? fee : total;
  const guardOpen = live.state.cfg?.phase?.guard !== false;
  // a chip-in pot can end above $250, so it always carries the code (S-030)
  const mustGuard = amount > 250 || shared;
  const guarded = guardOpen && (guard || mustGuard);
  const limits = live.giftLimits();
  // the market is closed (Overview 5): buy now at the pool price, allowed only while the pool is near the last close
  // (the token can be bought), or buy at the open (G9)
  const closedNow = legs.some(([i]) => live.state.tokens[i]?.open === false);
  const noBuyNow = legs.some(([i]) => live.state.tokens[i] && !live.state.tokens[i].buy);
  const buyAtOpen = !fromHoldings && closedNow && (noBuyNow || atOpen);
  const period = (live.state.limits?.planPeriod ?? 28 * 86400) * 1000;
  const when = start ? +new Date(start + "T00:00") : now;
  const next = () => {
    warn("");
    page(step + 1);
  };
  async function submit(e) {
    e.preventDefault();
    if (step === 0) {
      if (!formatOpen(format)) return warn("This format is not open yet.");
      if (
        hold.some((o) => +o.v <= 0) ||
        amount < limits.min ||
        amount > limits.max ||
        !Number.isFinite(amount)
      )
        return warn(
          "Choose a gift between " +
            money(limits.min) +
            " and " +
            money(limits.max) +
            ".",
        );
      if (format === 1 && hold.length < 2)
        return warn("Add at least two Stock Tokens for a bundle.");
      if (shared && amount < (live.state.limits?.minContribution ?? 5))
        return warn("Chip in at least $5.");
      if (!live.state.address) {
        try {
          await live.connect();
        } catch (x) {
          return warn(live.words(x));
        }
        return warn("Wallet connected. Check the amount and continue.");
      }
      if (
        d.usd < debit ||
        (fromHoldings && legs.some(([i, v]) => d.holdings[i] < v))
      )
        return warn(
          "Your balance is too low. Reduce the amount or change the funding source.",
        );
      next();
      return;
    }
    if (!to.trim()) return warn("Enter the recipient’s name.");
    if (shared && !guardOpen) return warn("Chip-in is not open yet.");
    if (guarded && !/^[^\s@]{1,64}@[^\s@]{1,255}\.[A-Za-z]{2,}$/.test(code))
      return warn("Enter the recipient’s email to protect this gift.");
    if (step === 1) {
      next();
      return;
    }
    if (busy) return;
    if (!agreed) return warn(live.PLACE_WARN);
    if (
      d.usd < debit ||
      (fromHoldings && legs.some(([i, v]) => d.holdings[i] < v))
    )
      return warn("Check the available balance and try again.");
    wait(true);
    try {
      const giftId = await live.createGift({
        format,
        legs,
        own: fromHoldings,
        guardEmail: guarded ? code.trim() : "",
        when: start ? when : 0,
        days: +days,
        note: note.trim(),
        style,
        to: to.trim(),
        buyAtOpen,
        months,
      });
      await reload?.();
      go(3, { gift: giftId, fresh: true });
    } catch (x) {
      warn(live.words(x));
      wait(false);
    }
  }
  function update(k, change) {
    set(hold.map((o, j) => (k === j ? { ...o, ...change } : o)));
  }
  return (
    <form ref={form} onSubmit={submit}>
      <div
        className="steps"
        role="group"
        tabIndex={-1}
        aria-label={"Gift step " + (step + 1) + " of 3"}
      >
        {["Choose", "Personalise", "Review"].map((s, i) => (
          <button
            type="button"
            disabled={i >= step}
            aria-current={step === i ? "step" : undefined}
            className={step === i ? "picked" : ""}
            onClick={() => {
              warn("");
              page(i);
            }}
            key={s}
          >
            {i + 1}. {s}
          </button>
        ))}
      </div>
      {step === 0 ? (
        <>
          <div className="choice">
            {formats.map((n, i) => (
              <button
                type="button"
                key={n}
                aria-pressed={format === i}
                disabled={!formatOpen(i)}
                onClick={() => {
                  change(i);
                  set(hold.slice(0, 1));
                  warn("");
                }}
              >
                {n}
              </button>
            ))}
          </div>
          <p>{hints[format]}</p>
          {hold.map(({ i, v }, k) => (
            <div className="inlineFields" key={k}>
              <label>
                Stock Token
                <select
                  value={i}
                  onChange={(e) => update(k, { i: +e.target.value })}
                >
                  {assets.map(([n], j) => (
                    <option
                      key={n}
                      value={j}
                      disabled={
                        (j !== i && hold.some((o) => o.i === j)) ||
                        (live.state.cfg && !live.state.tokens[j])
                      }
                    >
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount ($)
                <input
                  type="number"
                  required
                  step=".01"
                  min=".01"
                  max="1000"
                  value={v}
                  onChange={(e) => update(k, { v: e.target.value })}
                />
              </label>
              {format === 1 && k > 0 && (
                <button
                  type="button"
                  className="smallBox"
                  aria-label="Remove token"
                  onClick={() => set(hold.filter((_, j) => j !== k))}
                >
                  <Icon name="minus" />
                </button>
              )}
            </div>
          ))}
          {format === 1 && hold.length < 5 && (
            <button
              type="button"
              className="d-link"
              onClick={() =>
                set([
                  ...hold,
                  {
                    i: assets.findIndex((_, i) => !hold.some((o) => o.i === i)),
                    v: 25,
                  },
                ])
              }
            >
              + Add Stock Token
            </button>
          )}
          {format !== 1 && (
            <div className="choice">
              {[10, 25, 50, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => update(0, { v: n })}
                  aria-pressed={+hold[0].v === n}
                >
                  {money(n)}
                </button>
              ))}
            </div>
          )}
          {monthly && (
            <label>
              Plan duration
              <select value={months} onChange={(e) => length(+e.target.value)}>
                {[2, 3, 6, 12].map((n) => (
                  <option key={n} value={n}>
                    {n} months
                  </option>
                ))}
              </select>
            </label>
          )}
          {shared && (
            <p>
              Your contribution opens the pot. Share the chip-in link after you
              wrap it.
            </p>
          )}
          {!fromHoldings && closedNow && (
            <div className="choice">
              {["Buy now", "Buy at open"].map((n, k) => (
                <button
                  key={n}
                  type="button"
                  disabled={noBuyNow && k === 0}
                  aria-pressed={k === 1 ? buyAtOpen : !buyAtOpen}
                  onClick={() => buyAt(k === 1)}
                >
                  {n}
                </button>
              ))}
            </div>
          )}
          <label>
            Pay with
            <select
              value={fromHoldings ? "stock" : "usd"}
              onChange={(e) => setOwn(e.target.value === "stock")}
            >
              <option value="usd">
                {d.address
                  ? "USDG · " + money(d.usd) + " available"
                  : "USDG · connect a wallet"}
              </option>
              {format < 2 && (
                <option value="stock">My Stock Tokens · fee in USDG</option>
              )}
            </select>
          </label>
          {!d.address && (
            <button
              type="button"
              className="d-link"
              onClick={() =>
                live
                  .connect()
                  .then(() => reload?.())
                  .catch((x) => warn(live.words(x)))
              }
            >
              Connect wallet
            </button>
          )}
          {fromHoldings && (
            <p>
              {legs
                .map(([i]) => assets[i][0] + " · " + money(d.holdings[i]))
                .join(" / ")}
            </p>
          )}
          <div className="summaryLine">
            Gift value <b>{money(amount)}</b>
          </div>
        </>
      ) : step === 1 ? (
        <>
          <label>
            Recipient name
            <input
              required
              maxLength={42}
              placeholder="Who is it for?"
              value={to}
              onChange={(e) => name(e.target.value)}
            />
          </label>
          <label>
            Personal note · {note.length}/240
            <textarea
              rows="2"
              value={note}
              maxLength="240"
              onChange={(e) => write(e.target.value)}
              placeholder="A few words just for them…"
            />
          </label>
          <p>Gift wrap · {styleNames[styles.indexOf(style)]}</p>
          <div className="wrapping">
            {styles.map((s, i) => (
              <button
                type="button"
                key={s}
                aria-label={styleNames[i]}
                aria-pressed={s === style}
                onClick={() => choose(s)}
              >
                <img src={"/boxes/" + s + ".webp"} alt="" />
              </button>
            ))}
          </div>
          <div className="inlineFields">
            <label>
              Open from
              <input
                type="date"
                min={today(now)}
                max={today(now + 90 * day)}
                value={start}
                onChange={(e) => schedule(e.target.value)}
              />
            </label>
            <label>
              Claim window ({windowUnit()})
              <input
                value={days}
                required
                type="number"
                min="7"
                max="90"
                onChange={(e) => expiry(e.target.value)}
              />
            </label>
          </div>
          <label className="boxLine">
            <input
              type="checkbox"
              checked={guarded}
              disabled={mustGuard || !guardOpen}
              onChange={(e) => toggle(e.target.checked)}
            />
            Protect with a code{" "}
            {amount > 250 ? "· required above $250" : shared ? "· required for Chip-in" : ""}
          </label>
          {guarded && (
            <>
              <label>
                Recipient’s email
                <input
                  type="email"
                  maxLength="320"
                  required
                  value={code}
                  autoComplete="off"
                  onChange={(e) => protect(e.target.value)}
                />
              </label>
              <p>
                When the gift is opened, a six-digit code goes to this email.
                The gift can only be claimed with that code.
              </p>
            </>
          )}
        </>
      ) : (
        <>
          <div className="d-preview">
            <img src={"/boxes/" + style + ".webp"} alt="" />
            <h3>For {to}</h3>
            <p>{note}</p>
          </div>
          <Totals
            rows={[
              ...legs.map(([i, v]) => [assets[i][0], money(v, true)]),
              ["Opens", date(when)],
              [
                "Claim by",
                date(when + days * (live.state.limits?.unit ?? 86400) * 1000),
              ],
              ["Gift fee", money(fee, true)],
              ["Swap spread", money(spread, true)],
              ...(monthly
                ? [
                    ["Monthly limit", money(total, true)],
                    ["Last instalment", date(when + (months - 1) * period)],
                    ["Total limit", money(round(months * total), true)],
                  ]
                : []),
              [
                "Pay today",
                fromHoldings
                  ? money(amount) + " in tokens + " + money(debit, true)
                  : money(debit, true) + " USDG",
              ],
            ]}
          />
          <p>
            {disclosure} Value can fall.{" "}
            {guarded
              ? "The recipient needs the code sent to their email."
              : "Anyone with the link can open and claim this gift."}
          </p>
          <p>
            {buyAtOpen
              ? "The market is closed. The Stock Token is bought at the next open. "
              : ""}
            Your wallet asks you to confirm the payment.
          </p>
          <label className="boxLine">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => agree(e.target.checked)}
            />
            {live.PLACE_SENDER}
          </label>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {step === 0
          ? "Continue"
          : step === 1
            ? "Review gift"
            : busy
              ? "Wrapping…"
              : shared
                ? "Open pot & wrap"
                : "Create gift link"}
        <Icon name="arrow-right" />
      </button>
    </form>
  );
}
