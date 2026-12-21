import Link from "next/link";
import { useEffect, useState } from "react";
import { createPublicClient, encodeFunctionData, formatEther, getAddress, http } from "viem";
import { Icon } from "@/vendor/Icon";
import { abi } from "./lib/abi";
import * as P from "./lib/passkey";
import { Totals } from "./Wrap";

// The exit kit (Backend 4): builds the withdrawal for a passkey account and sends it through any bundler, paid by the
// account's own ETH. It needs no Giftavo service: the settings come from /config or the copy kept on this device, and
// every read goes to the chain's public RPC.
const CACHE = "giftavo.exit.config";
async function settings() {
  try {
    const c = await (await fetch("/config")).json();
    localStorage.setItem(CACHE, JSON.stringify(c));
    return c;
  } catch {
    const c = JSON.parse(localStorage.getItem(CACHE) || "null");
    if (!c) throw Error("Open this page once while Giftavo is reachable, or keep a saved copy.");
    return c;
  }
}
function account(cfg) {
  try {
    return JSON.parse(localStorage.getItem("giftavo.live." + cfg.chainId) || "{}").passkey || null;
  } catch {
    return null;
  }
}

export default function ExitKit() {
  const [cfg, setCfg] = useState(null),
    [pk, setPk] = useState(null),
    [info, setInfo] = useState(null),
    [to, dest] = useState(""),
    [bundler, setBundler] = useState("/bundler"),
    [error, warn] = useState(""),
    [done, finish] = useState(""),
    [busy, wait] = useState(false);
  const pub = cfg && createPublicClient({ transport: http(cfg.rpc) });
  async function read(c = cfg, a = pk) {
    const client = createPublicClient({ transport: http(c.rpc) });
    const list = [c.contracts.usdg, ...c.contracts.tokens];
    const names = ["USDG", ...c.contracts.tickers];
    const bals = await Promise.all(
      list.map((t) => client.readContract({ address: t, abi: abi.erc20, functionName: "balanceOf", args: [a.address] }).catch(() => 0n)),
    );
    const eth = await client.getBalance({ address: a.address });
    const calls = list.map((t, k) => [t, bals[k], names[k]]).filter(([, b]) => b > 0n);
    let need = 0n;
    if (calls.length) need = (await P.buildOp(client, c.aa, a, calls.map(([t]) => ({ to: t, data: "0x" })))).maxCost;
    setInfo({ eth, need, rows: calls.map(([, b, n]) => [n, b]) });
  }
  useEffect(() => {
    settings()
      .then((c) => {
        setCfg(c);
        if (c.aa?.bundler) setBundler(c.aa.bundler);
        const a = account(c);
        setPk(a);
        if (a) return read(c, a);
      })
      .catch((e) => warn(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  async function withdraw(e) {
    e.preventDefault();
    if (!/^0x[0-9a-fA-F]{40}$/.test(to.trim())) return warn("Enter the address to send everything to.");
    wait(true);
    warn("");
    try {
      const dst = getAddress(to.trim());
      const list = [cfg.contracts.usdg, ...cfg.contracts.tokens];
      const bals = await Promise.all(list.map((t) => pub.readContract({ address: t, abi: abi.erc20, functionName: "balanceOf", args: [pk.address] })));
      const calls = list
        .map((t, k) => [t, bals[k]])
        .filter(([, b]) => b > 0n)
        .map(([t, b]) => ({ to: t, data: encodeFunctionData({ abi: abi.erc20, functionName: "transfer", args: [dst, b] }) }));
      if (!calls.length) throw Error("This account holds nothing to move.");
      const { op, maxCost } = await P.buildOp(pub, cfg.aa, pk, calls);
      if ((await pub.getBalance({ address: pk.address })) < maxCost)
        throw Error("Send a little ETH to the account address above first.");
      const tx = await P.sendOp(pub, cfg.aa, pk, cfg.passkeyRpId, op, bundler.trim());
      finish(tx);
      await read();
    } catch (x) {
      warn(String(x?.message || x));
    }
    wait(false);
  }
  return (
    <main className="dash">
      <dialog className="sheet" open aria-label="Exit kit">
        <div className="sheet-inner">
          <div className="sheet-head">
            <Link href="/dashboard/" aria-label="Back">
              <Icon name="arrow-left" />
            </Link>
            <h2>Exit kit</h2>
          </div>
          <p>
            Move every Stock Token and all USDG out of your account to a wallet of your choice. This page works without
            Giftavo&apos;s servers: the account pays its own gas in ETH, through any bundler.
          </p>
          {!pk && cfg && <p role="alert">No account is saved on this device. Open the exit kit on the device that holds your passkey.</p>}
          {pk && (
            <>
              <Totals
                rows={[
                  ["Account", pk.address],
                  ...(info ? info.rows.map(([n, b]) => [n, String(b) + " raw"]) : []),
                  ["ETH in the account", info ? formatEther(info.eth) + " ETH" : "…"],
                  ["ETH needed at most", info ? formatEther(info.need) + " ETH" : "…"],
                ]}
              />
              {info && info.eth < info.need && (
                <p>Top up: send at least {formatEther(info.need - info.eth)} ETH to the account address above, then move everything out.</p>
              )}
              <form onSubmit={withdraw}>
                <label>
                  Send everything to
                  <input value={to} placeholder="0x…" maxLength={42} autoComplete="off" onChange={(e) => dest(e.target.value)} />
                </label>
                <label>
                  Bundler
                  <input value={bundler} onChange={(e) => setBundler(e.target.value)} />
                </label>
                {error && <p role="alert">{error}</p>}
                {done && <p>Done · {done}</p>}
                <button className="primary" disabled={busy}>
                  {busy ? "Sending…" : "Move everything out"}
                  <Icon name="arrow-right" />
                </button>
              </form>
            </>
          )}
          {!pk && error && <p role="alert">{error}</p>}
        </div>
      </dialog>
    </main>
  );
}
