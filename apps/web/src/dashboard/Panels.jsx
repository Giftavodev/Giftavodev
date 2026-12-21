import MetalCard from "./MetalCard";
import { useRef, useLayoutEffect, useState } from "react";
import { Icon } from "@/vendor/Icon";
import {
  assets,
  money,
  units,
  status,
  pending,
  date,
  value,
  title,
} from "./lib/ledger";
import * as live from "./lib/live";
import Wrap, { PotJoin } from "./Wrap";
import Details from "./Details";
import Backup from "./Backup";
import { Row } from "./App";

function History({ d, panel, cat, go, open, show, importGift }) {
  const inbox = panel.index === 2,
    sent = panel.index === 3;
  const [term, find] = useState(""),
    [filter, choose] = useState(panel.filter || "All");
  const [link, change] = useState(""),
    [invalid, warn] = useState(panel.invalid);
  const month = cat[panel.month];
  const list = (month ? month.rows : d.gifts)
    .filter(
      (g) =>
        (!inbox || g.incoming) &&
        (!sent || !g.incoming) &&
        [g.to, g.from, title(g), status(g), g.format]
          .join(" ")
          .toLowerCase()
          .includes(term.trim().toLowerCase()) &&
        (filter === "All" ||
          (filter === "Pending"
            ? pending(g)
            : filter === "Returned"
              ? ["Cancelled", "Expired"].includes(status(g))
              : status(g) === filter)),
    )
    .sort((a, b) => b.updated - a.updated);
  function download() {
    const escape = (s) =>
      '"' +
      String(s)
        .replace(/^[\t\r\n =+@-]/, "'$&")
        .replaceAll('"', '""') +
      '"';
    const lines = [
      ["Updated", "From", "To", "Gift", "Amount USD", "Status"],
      ...list.map((g) => [
        new Date(g.updated).toISOString(),
        g.from,
        g.to,
        title(g),
        value(g),
        status(g),
      ]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([lines.map((row) => row.map(escape).join(",")).join("\r\n")], {
        type: "text/csv",
      }),
    );
    a.download = "Giftavo-activity.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  return (
    <>
      {inbox && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            importGift(link.trim()).catch(() => warn(true));
          }}
        >
          <label>
            Open a gift link
            <span className="linkOpen">
              <input
                required
                placeholder="Paste your private link"
                value={link}
                onChange={(e) => change(e.target.value)}
              />
              <button type="submit" aria-label="Open link">
                <Icon name="arrow-right" />
              </button>
            </span>
          </label>
          {invalid && (
            <p role="alert">
              Check that you copied the entire gift link, including the part
              after #.
            </p>
          )}
          {panel.planWaiting && (
            <p role="alert">
              The first monthly gift is on its way. Open the link again soon.
            </p>
          )}
        </form>
      )}
      {month && (
        <button className="d-link" onClick={() => go(5)}>
          {month.label} · {show(month.total)} sent ×
        </button>
      )}
      <div className="inlineFields">
        <input
          aria-label="Search gifts"
          placeholder="Search gifts"
          value={term}
          onChange={(e) => find(e.target.value)}
        />
        <select
          aria-label="Gift status"
          value={filter}
          onChange={(e) => choose(e.target.value)}
        >
          {[
            "All",
            "Pending",
            "Claimed",
            "Returned",
            "Scheduled",
            "Opened",
            "Waiting",
            "Cancelled",
            "Expired",
          ].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </div>
      {list.map((g) => (
        <Row key={g.id} g={g} open={open} hide={d.hide} />
      ))}
      {!list.length && <p>No gifts match this view.</p>}
      {panel.index === 5 && !!list.length && (
        <button className="secondary" onClick={download}>
          <Icon name="download" />
          Export activity
        </button>
      )}
      {sent && (
        <button className="primary" onClick={() => go(1)}>
          Create a gift <Icon name="plus" />
        </button>
      )}
    </>
  );
}
function Wallet({ d, go, show, reload }) {
  const [card, cancel] = useState(""),
    [error, warn] = useState(""),
    [later, dismiss] = useState(false),
    [asked, ask] = useState(false); // the Wallet button opens the form at any balance (G6)
  const stock = d.holdings.reduce((sum, v) => sum + v, 0);
  // the backup prompt: a passkey account holding more than $100 (Backend 4)
  if (d.mode === "passkey" && d.account && !d.account.backup && (asked || (stock > 100 && !later)))
    return (
      <Backup
        d={d}
        reason={asked ? "asked" : undefined}
        done={() => {
          ask(false);
          dismiss(true);
        }}
      />
    );
  return (
    <>
      <MetalCard owner={d.name} amount={show(d.usd)} />
      {d.cards.map((c) => (
        <section key={c.id} className="prepaid">
          <MetalCard
            mode="prepaid-card"
            state={c.ready ? "On hold" : "Saved"}
            amount={show(c.amount)}
          />
          <p>
            {c.ready
              ? "Available " + new Date(c.ready).toLocaleString()
              : date(c.created)}
          </p>
          {c.ready > 0 && c.queueId && (
            <button
              className="secondary"
              onClick={() => {
                if (card === c.id) {
                  live
                    .cancelCard(c)
                    .then(() => reload?.())
                    .catch((e) => warn(live.words(e)));
                } else cancel(c.id);
              }}
            >
              {card === c.id ? "Confirm return to wallet" : "Cancel card order"}
            </button>
          )}
        </section>
      ))}
      <p>Stock Tokens · {show(d.holdings.reduce((sum, v) => sum + v, 0))}</p>
      {d.holdings.map(
        (v, i) =>
          v > 0 && (
            <button
              key={i}
              className="d-row"
              onClick={() => go(4, { asset: i })}
            >
              <i style={{ background: assets[i][2] }}>{assets[i][0][0]}</i>
              <span>
                <b>{assets[i][0]}</b>
                <small>{d.hide ? "••••" : units([i, v]) + " units"}</small>
              </span>
              <b>{show(v)}</b>
              <Icon name="chevron-right" size={16} />
            </button>
          ),
      )}
      {error && <p role="alert">{error}</p>}
      <p>
        {d.address || d.account
          ? "Balances are read from Robinhood Chain. Values use live reference prices and can fall."
          : "Connect a wallet to see your balances."}
      </p>
      {d.account && (
        <>
          {d.mode === "passkey" && !d.account.backup && (
            <button className="secondary" onClick={() => ask(true)}>
              Add a backup owner <Icon name="plus" />
            </button>
          )}
          <a className="d-link" href="/exit/">
            Exit kit · move everything out ↗
          </a>
        </>
      )}
      <button className="primary" onClick={() => go(1)}>
        Send a gift <Icon name="send" />
      </button>
    </>
  );
}
function Settings({ d, save, go, reload }) {
  const [name, edit] = useState(d.name),
    [hide, toggle] = useState(d.hide),
    [reset, confirm] = useState(false),
    [error, warn] = useState("");
  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) {
            save({ ...d, name: name.trim(), hide });
            go(0);
          }
        }}
      >
        <label>
          Your name
          <input
            required
            maxLength="42"
            value={name}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <label className="boxLine">
          <input
            type="checkbox"
            checked={hide}
            onChange={(e) => toggle(e.target.checked)}
          />
          Hide amounts on the overview
        </label>
        <button className="primary" disabled={!name.trim()}>
          Save changes
        </button>
      </form>
      <h3>Wallet</h3>
      <p>
        {d.address
          ? "Connected · " + d.address
          : d.account
            ? "Passkey account · " + d.account.address
            : "No wallet connected."}
      </p>
      <button
        className="secondary"
        onClick={() => {
          if (d.address) {
            live.disconnect();
            reload?.();
          } else
            live
              .connect()
              .then(() => reload?.())
              .catch((e) => warn(live.words(e)));
        }}
      >
        {d.address ? "Disconnect wallet" : "Connect wallet"}
      </button>
      {error && <p role="alert">{error}</p>}
      <h3>Device storage</h3>
      <p>
        Gifts, claims and balances are on Robinhood Chain. Your name, and the
        links and notes of gifts you wrap, are saved in this browser only.
      </p>
      <p>
        Use a nickname. Do not enter sensitive information. Only share a private
        link with its recipient.
      </p>
      <a className="d-link" href="/archive/#chapters">
        Read the gift archive ↗
      </a>
      <button
        className="secondary"
        onClick={() => {
          if (!reset) confirm(true);
          else {
            live.keep({ links: {}, opened: {}, plans: {}, pots: {}, name: "" });
            save({ ...d, name: "", gifts: [] });
            reload?.();
            go(0);
          }
        }}
      >
        {reset ? "Confirm reset of all local data" : "Reset dashboard"}
      </button>
      {reset && (
        <p role="alert">
          This removes the links and names saved in this browser. Gifts on the
          chain stay as they are.
        </p>
      )}
    </>
  );
}
export default function Panels(props) {
  const { d, go, panel, names } = props;
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const gift = d.gifts.find((g) => g.id === panel.gift),
    asset = panel.asset;
  let heading = names[panel.index],
    view;
  if (gift) {
    heading =
      panel.fresh && gift.status === "Waiting"
        ? "Gift link ready"
        : panel.recipient
          ? "Your gift"
          : "Gift details";
    view = <Details {...props} g={gift} />;
  } else if (panel.index === 1 && panel.pot) {
    heading = "Chip in";
    view = <PotJoin {...props} />;
  } else if (panel.index === 1) view = <Wrap {...props} />;
  else if (panel.index === 4 && asset !== undefined) {
    const v = d.holdings[asset];
    if (panel.convert) {
      heading = "Spend as card";
      view = <Details {...props} g={{ legs: [[asset, v]] }} holding />;
    } else {
      heading = assets[asset][0];
      view = (
        <>
          <h3>{money(v)}</h3>
          <p>
            {units([asset, v])} Stock Token units · {money(assets[asset][1])}{" "}
            per unit
            {live.state.tokens[asset]
              ? " · " +
                (live.state.tokens[asset].regime === "LIVE"
                  ? "Market open"
                  : live.state.tokens[asset].regime === "HELD"
                    ? "Market closed"
                    : "Trading paused. Keep is still available.")
              : ""}
          </p>
          {v >= 10 && d.mode === "wallet" && (
            <button
              className="primary"
              onClick={() =>
                go(1, { asset, held: true, amount: Math.min(v, 50) })
              }
            >
              Send as a gift <Icon name="gift" />
            </button>
          )}
          <button
            className="secondary"
            onClick={() => go(4, { asset, convert: true })}
          >
            Spend as card <Icon name="credit-card" />
          </button>
        </>
      );
    }
  } else if (panel.index === 4) view = <Wallet {...props} />;
  else if (panel.index === 6) view = <Settings {...props} />;
  else view = <History {...props} />;
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={heading}
      onCancel={() => go(0)}
      onClick={(e) => {
        if (e.target === e.currentTarget) go(0);
      }}
    >
      <div className="sheet-inner">
        <div className="sheet-head">
          {(gift || (panel.index === 4 && asset !== undefined)) && (
            <button aria-label="Back" onClick={() => go(panel.index)}>
              <Icon name="arrow-left" />
            </button>
          )}
          <h2>{heading}</h2>
          <button aria-label="Close" onClick={() => go(0)}>
            <Icon name="x" />
          </button>
        </div>
        {view}
      </div>
    </dialog>
  );
}
