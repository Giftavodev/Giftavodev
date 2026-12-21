import Link from "next/link";
import {
  useEffectEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/vendor/Icon";
import { Social } from "@/components/Social";
import { useIntro } from "./hooks/useIntro";
import { useSmall } from "./hooks/useSmall";
import { DONUT, GAUGE_TICKS, setDonut, setGauge } from "./lib/charts";
import {
  read,
  portions,
  money,
  value,
  status,
  title,
  available,
  update,
  styles,
} from "./lib/ledger";
import * as live from "./lib/live";
import Rail from "./Rail";
import Panels from "./Panels";

const empty = () => {};
function makeRefs() {
  const handles = { lps: [], markers: [], arcs: [], ticks: [], barFills: [] };
  handles.setRail = (el) => {
    if (el) handles.rail = el;
  };
  handles.sync = (pct, n, counts) => {
    handles.rate = pct;
    handles.total = n;
    handles.portions = counts.map((x) => (100 * x) / (n || 1));
    setGauge(handles.ticks, pct);
    setDonut(handles.arcs, 1, handles.portions);
    handles.nD.textContent = n;
    handles.nG.textContent = pct;
  };
  return handles;
}
const bind = (o, k) => (el) => {
  if (el) o[k] = el;
};
function spark(data, key, dom, c) {
  const max = Math.max(...data, 1);
  const pts = data.map((v, i) => [
    (i * 182) / (data.length - 1),
    54 - (v * 46) / max,
  ]);
  let d = "M" + pts[0];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = pts[i - 1],
      [x, y] = pts[i];
    d +=
      " C" +
      (a + x) / 2 +
      "," +
      b +
      " " +
      (a + x) / 2 +
      "," +
      y +
      " " +
      x +
      "," +
      y;
  }
  return (
    <svg viewBox="0 0 182 60" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id={"fill" + key} x2="0" y2="1">
          <stop stopColor={c} stopOpacity=".36" />
          <stop offset="1" stopColor={c} stopOpacity="0" />
        </linearGradient>
        <clipPath id={key}>
          <rect ref={bind(dom, key)} width="0" height="64" />
        </clipPath>
      </defs>
      <g clipPath={"url(#" + key + ")"}>
        <path d={d + " L182,60 H0Z"} fill={"url(#fill" + key + ")"} />
        <path fill="none" d={d} strokeWidth="2.25" stroke={c} />
      </g>
    </svg>
  );
}
const names = [
  "Overview",
  "Create a gift",
  "Inbox",
  "Sent gifts",
  "Wallet",
  "Activity",
  "Settings",
];
const sum = (arr) => arr.reduce((n, g) => n + value(g), 0);
const who = (g) => (g.incoming ? g.from : g.to);
export function Row({ g, open, hide }) {
  return (
    <button className="d-row" onClick={() => open(g)}>
      <img width="48" height="48" alt="" src={"/boxes/" + g.style + ".webp"} />
      <span>
        <b>{who(g)}</b>
        <small>
          {g.incoming ? "From" : "To"} · {title(g)}
        </small>
      </span>
      <span>
        <b>{hide ? "••••" : money(value(g))}</b>
        <small className={"st-" + status(g)}>{status(g)}</small>
      </span>
      <Icon name="chevron-right" size={15} />
    </button>
  );
}
function monthly(gifts) {
  const t = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const dt = new Date(t.getFullYear(), t.getMonth() - 11 + i, 1);
    const end = +new Date(dt.getFullYear(), dt.getMonth() + 1, 1);
    const rows = gifts.filter((g) => g.created >= +dt && g.created < end);
    return {
      label: dt.toLocaleString("en", { month: "short" }),
      total: sum(rows),
      count: rows.length,
      rows,
    };
  });
}
function Overview({ dom, d, sent, pct, go, show }) {
  const vals = monthly(sent).map((m) => m.total);
  const counts = sent
    .filter((g) => !["Cancelled", "Expired"].includes(status(g)))
    .slice(0, 10)
    .reverse()
    .map(value);
  const balance = d.holdings.reduce((a, b) => a + b, 0);
  return (
    <section className="pane rv overview" ref={bind(dom, "ov")}>
      <h2>
        Gift overview
        <button className="see" onClick={() => go(5)}>
          Activity <Icon name="arrow-up-right" size={15} />
        </button>
      </h2>
      <div className="metrics">
        <button onClick={() => go(3)}>
          <span>Gifts sent · 12 mo</span>
          <strong>{show(vals.reduce((a, b) => a + b, 0))}</strong>
          {spark(vals, "cAr", dom, "#f7c37c")}
        </button>
        <button onClick={() => go(3)}>
          <span>In progress</span>
          <strong>
            {portions(sent)[1]} <small>gifts</small>
          </strong>
          <svg viewBox="0 0 182 54" aria-hidden>
            {counts.map((n, i) => {
              const h = (n / Math.max(...counts, 1)) * 40;
              return (
                <g
                  key={i}
                  ref={bind(dom.lps, i)}
                  style={{ transformOrigin: "bottom" }}
                  transform={"translate(0 0)"}
                >
                  <path
                    d={"M" + (i * 18.6 + 7) + " 53v-" + h}
                    stroke="#cab28e"
                    strokeWidth="2.4"
                  />
                  <circle cx={i * 18.6 + 7} cy={53 - h} r="4" fill="#edc393" />
                </g>
              );
            })}
          </svg>
        </button>
        <button onClick={() => go(4)}>
          <span>Stock holdings</span>
          <strong>{show(balance)}</strong>
          {spark(d.holdings, "cBr", dom, "#a9bfd3")}
        </button>
        <button
          onClick={() => go(3, { filter: "Claimed" })}
          aria-label={"Claim rate " + pct + "%"}
        >
          <span>Claim rate</span>
          <svg viewBox="0 0 182 90" className="gauge" aria-hidden>
            {GAUGE_TICKS.map((a, i) => (
              <line key={i} ref={bind(dom.ticks, i)} {...a} strokeWidth="4.7" />
            ))}
            <text
              x="91"
              y="83"
              textAnchor="middle"
              fontSize="34"
              fill="currentColor"
            >
              <tspan ref={bind(dom, "nG")}>0</tspan>%
            </text>
          </svg>
        </button>
      </div>
    </section>
  );
}
function Bars({ dom, catalog, go, show }) {
  const [focus, set] = useState(11);
  const [metric, change] = useState("total");
  const a = catalog[focus],
    max = Math.max(1, ...catalog.map((m) => m[metric]));
  return (
    <section ref={bind(dom, "bo")} className="pane bars rv">
      <h2>
        Gift history
        <button
          className="see"
          onClick={() => change(metric === "total" ? "count" : "total")}
        >
          {metric === "total" ? "Amount" : "Count"}{" "}
          <Icon name="refresh-ccw" size={13} />
        </button>
      </h2>
      <div ref={bind(dom, "tip")} className="barLabel">
        <b>{a.label}</b> {show(a.total)} · {a.count} gift
        {a.count === 1 ? "" : "s"}
      </div>
      <div className="histogram">
        {catalog.map((m, i) => (
          <button
            key={m.label}
            aria-label={m.label + " · " + show(m.total)}
            className={i === focus ? "high" : ""}
            onClick={() => go(5, { month: i })}
            onFocus={() => set(i)}
            onMouseEnter={() => set(i)}
          >
            <i
              style={{ height: Math.max(2, (m[metric] / max) * 100) + "%" }}
              ref={bind(dom.barFills, i)}
            />
            <span>{m.label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
export default function App() {
  const [d, setD] = useState(read);
  const [notice, warn] = useState("");
  // the screens change the profile (name, hide) through save; everything else is reloaded from the chain
  const save = (next) =>
    setD((prev) => {
      const v = typeof next === "function" ? next(prev) : next;
      if (v.name !== prev.name || v.hide !== prev.hide)
        live.setProfile({ name: v.name, hide: v.hide });
      return v;
    });
  const reload = async () => {
    try {
      const v = await live.load();
      setD((prev) => ({
        ...v,
        gifts: [
          ...v.gifts,
          ...prev.gifts.filter(
            (g) => g.incoming && !v.gifts.some((x) => x.id === g.id),
          ),
        ],
      }));
      warn("");
    } catch (e) {
      warn(live.words(e));
    }
  };
  const [panel, setPanel] = useState(null);
  const [labels, label] = useState(true);
  const [dom] = useState(makeRefs);
  const small = useSmall();
  const go = (index, opt = {}) => setPanel(index ? { index, ...opt } : null);
  const show = (v) => (d.hide ? "••••" : money(v));
  const gifts = d.gifts,
    sent = gifts.filter((g) => !g.incoming),
    incoming = gifts.filter((g) => g.incoming && available(g));
  const cat = monthly(sent);
  const counts = portions(sent),
    pct = Math.round((100 * counts[0]) / (sent.length || 1));
  const open = (g, recipient = g.incoming) => {
    if (available(g) && g.status === "Waiting" && recipient)
      save((prev) => update(prev, g, { status: "Opened" }));
    go(g.incoming ? 2 : 3, { gift: g.id, recipient });
  };
  useLayoutEffect(() => {
    dom.sync(pct, sent.length, counts);
  });
  useIntro(dom, empty, empty);
  const reloadEvent = useEffectEvent(reload);
  useEffect(() => {
    const first = setTimeout(() => reloadEvent(), 0);
    const interval = setInterval(() => {
      if (!document.hidden) reloadEvent();
    }, 30000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, []);
  const latest = useRef(d);
  useLayoutEffect(() => {
    latest.current = d;
  }, [d]);
  async function importGift(url) {
    const r = await live.openLink(url);
    if (r.pot) return go(1, { pot: r.pot });
    if (r.planWaiting) return go(2, { planWaiting: true });
    const gift = r.gift;
    const here = latest.current.gifts.find((x) => x.id === gift.id);
    if (!here) save((old) => ({ ...old, gifts: [gift, ...old.gifts] }));
    open(here || gift, true);
  }
  const fromURL = useEffectEvent(importGift);
  useEffect(() => {
    function page() {
      const params = new URLSearchParams(location.search),
        choice = params.get("new");
      if (location.pathname.startsWith("/g/")) {
        fromURL(location.href).catch(() => go(2, { invalid: true }));
      } else if (choice) {
        let recipient = "";
        try {
          recipient = sessionStorage.getItem("giftavo.recipient") || "";
          sessionStorage.removeItem("giftavo.recipient");
        } catch {}
        go(1, {
          recipient,
          bundle: choice === "bundle",
          held: params.get("held") === "1",
          style: styles.includes(choice) ? choice : "wrap",
          amount: Math.min(
            1000,
            Math.max(10, Number(params.get("amount")) || 50),
          ),
        });
      }
      if (location.pathname.startsWith("/g/"))
        history.replaceState(null, "", "/dashboard/");
      else if (location.hash || choice)
        history.replaceState(null, "", location.pathname);
    }
    page();
    addEventListener("hashchange", page);
    return () => removeEventListener("hashchange", page);
  }, []);
  // the initials button connects a wallet first (G4), then opens Settings
  const settings = () =>
    live.state.address || d.mode
      ? go(6)
      : live
          .connect()
          .then(reload)
          .catch((e) => warn(live.words(e)));
  const initials = (d.name || "")
    .split(/\s+/)
    .map((s) => s[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <main className="dash intro">
      <div className="desk">
        <img
          ref={bind(dom, "plate")}
          className="plate"
          src="/desk.webp"
          alt=""
        />
        <header>
          <Link
            href="/"
            aria-label="Giftavo home"
            className="rv"
            ref={bind(dom, "brand")}
          >
            <img src="/Wordmark.png" alt="Giftavo" width="155" />
          </Link>
          <div className="rv topTools" ref={bind(dom, "user")}>
            <a
              className="archiveLink"
              href="/archive/"
              aria-label="Gift archive"
            >
              <span>Gift archive</span> <Icon name="arrow-up-right" size={15} />
            </a>
            <Social />
            <button
              onClick={settings}
              aria-label={d.mode ? "Edit profile" : "Connect wallet"}
            >
              {initials ||
                (d.address ? (
                  d.address.slice(2, 4).toUpperCase()
                ) : (
                  <Icon name="wallet" size={16} />
                ))}
            </button>
          </div>
        </header>
        <div className="rv toggles" ref={bind(dom, "chips")}>
          <button onClick={() => save({ ...d, hide: !d.hide })}>
            <Icon name={d.hide ? "eye" : "eye-off"} size={16} />
            {d.hide ? "Show" : "Hide"} amounts
          </button>
          <button aria-pressed={labels} onClick={() => label(!labels)}>
            <Icon name="layers" size={16} />
            {labels ? "Hide" : "Show"} labels
          </button>
        </div>
        <div className="pins" hidden={!labels}>
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden>
            <path
              ref={bind(dom, "fieldLine")}
              pathLength="1"
              d="M457 508 Q535 570 615 379 T799 280"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {[
            [61.5, 37.9, "gift", "Wrap a gift", 1],
            [79.9, 28, "inbox", "Inbox · " + incoming.length, 2],
            [45.7, 50.8, "wallet", "Wallet", 4],
          ].map(([x, y, icon, t, i], k) => (
            <button
              className="pin rv"
              key={i}
              ref={bind(dom.markers, k)}
              style={{ left: x + "%", top: y + "%" }}
              onClick={() => go(i)}
            >
              <span>
                {icon === "gift" ? (
                  <img
                    className="gift-pin"
                    src="/boxes/wrap.webp"
                    width="21"
                    height="21"
                    alt=""
                  />
                ) : (
                  <Icon name={icon} size={15} />
                )}
                {t}
              </span>
            </button>
          ))}
        </div>
        <Rail
          small={small}
          dom={dom}
          active={panel?.index || 0}
          onSection={go}
          unread={incoming.length > 0}
        />
      </div>
      <div className="panels">
        <Overview {...{ dom, d, sent, pct, go, show }} />
        <section className="pane actions rv" ref={bind(dom, "wo")}>
          <h2>Quick actions</h2>
          <div>
            <button className="primary" onClick={() => go(1)}>
              <Icon name="plus" />
              Create a gift
            </button>
            <button onClick={() => go(2)}>
              <img
                className="gift-action"
                src="/boxes/monthly.webp"
                width="23"
                height="23"
                alt=""
              />
              Open a gift
            </button>
          </div>
        </section>
        <section className="pane recent rv" ref={bind(dom, "msgs")}>
          <h2>
            Recent gifts
            <button className="see" onClick={() => go(5)}>
              View all <Icon name="arrow-up-right" size={15} />
            </button>
          </h2>
          {[...gifts]
            .sort((a, b) => b.updated - a.updated)
            .slice(0, 3)
            .map((g) => (
              <Row key={g.id} g={g} open={open} hide={d.hide} />
            ))}
        </section>
        <section className="pane breakdown rv" ref={bind(dom, "var")}>
          <h2>
            Gift status
            <button
              className="see"
              onClick={() => go(3)}
              aria-label="All sent gifts"
            >
              <Icon name="arrow-up-right" />
            </button>
          </h2>
          <div>
            <svg viewBox="0 0 184 169" aria-hidden>
              {DONUT.map(({ d, color }, i) => (
                <g key={i} fill="none" strokeWidth="10" strokeLinecap="round">
                  <path d={d} stroke="#fff5dd18" />
                  <path
                    d={d}
                    stroke={color}
                    pathLength="100"
                    ref={bind(dom.arcs, i)}
                  />
                </g>
              ))}
              <text
                x="92"
                y="104"
                textAnchor="middle"
                fill="currentColor"
                fontSize="32"
                ref={bind(dom, "nD")}
              >
                0
              </text>
            </svg>
            <div>
              {["Claimed", "Pending", "Returned"].map((n, i) => (
                <button key={n} onClick={() => go(3, { filter: n })}>
                  <i style={{ background: DONUT[i].color }} />
                  {n} <b>{counts[i]}</b>
                </button>
              ))}
            </div>
          </div>
        </section>
        <Bars dom={dom} catalog={cat} go={go} show={show} />
      </div>
      {notice && <div role="alert">{notice}</div>}
      {panel && (
        <Panels
          key={JSON.stringify(panel)}
          {...{ d, save, panel, open, go, importGift, names, cat, show, reload }}
        />
      )}
    </main>
  );
}
