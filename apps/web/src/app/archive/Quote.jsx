"use client";
import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/vendor/Icon";
import { quote, round, money } from "@/dashboard/lib/ledger";
export default function Quote() {
  const [amount, update] = useState(50),
    [held, set] = useState(false),
    [pct, change] = useState(100),
    [rate, tier] = useState(5);
  const { spread, fee, total } = quote(amount, held);
  const sold = round((amount * pct) / 100);
  return (
    <div className="calculator">
      <label>
        Gift amount <b>{money(amount)}</b>
        <input
          type="range"
          min="10"
          max="1000"
          value={amount}
          onChange={(e) => update(+e.target.value)}
        />
      </label>
      <div>
        {["Pay in USDG", "Use my tokens"].map((n, i) => (
          <button key={n} aria-pressed={held === !!i} onClick={() => set(!!i)}>
            {n}
          </button>
        ))}
      </div>
      <label>
        Convert to card <b>{pct}%</b>
        <input
          type="range"
          min="0"
          max="100"
          value={pct}
          onChange={(e) => change(+e.target.value)}
        />
      </label>
      <label>
        Card fee tier
        <select value={rate} onChange={(e) => tier(+e.target.value)}>
          {[4, 5, 6, 7].map((r) => (
            <option key={r} value={r}>
              {r}%
            </option>
          ))}
        </select>
      </label>
      {[
        ["Gift fee + spread", money(fee + spread, true)],
        [
          "You give",
          held
            ? money(amount) + " in tokens + " + money(fee, true)
            : money(total, true) + " USDG",
        ],
        ["They keep", money(amount - sold, true) + " in tokens"],
        ["Their card", money(round((sold * (100 - rate)) / 100), true)],
      ].map(([l, v]) => (
        <div key={l}>
          {l}
          <b>{v}</b>
        </div>
      ))}
      <Link
        className="t-pill"
        href={"/dashboard/?new=wrap&amount=" + amount + (held ? "&held=1" : "")}
      >
        Create a gift <Icon name="arrow-right" />
      </Link>
    </div>
  );
}
