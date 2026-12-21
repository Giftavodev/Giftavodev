import { useState } from "react";
import { Icon } from "@/vendor/Icon";
import * as live from "./lib/live";

// A second owner for the passkey account (Backend 4, "Backup"): asked for once the account holds more than $100 and
// before any queued conversion. Any wallet address the holder controls.
export default function Backup({ d, reason, done }) {
  const [owner, set] = useState(d.address || ""),
    [error, warn] = useState(""),
    [busy, wait] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (!/^0x[0-9a-fA-F]{40}$/.test(owner.trim()))
          return warn("Enter a wallet address that starts with 0x.");
        wait(true);
        try {
          await live.addBackup(owner.trim());
          done?.();
        } catch (x) {
          warn(live.words(x));
          wait(false);
        }
      }}
    >
      <h3>Add a backup owner</h3>
      <p>
        {reason === "queued"
          ? "Before this card order waits in the queue, add a second owner to your account."
          : reason === "asked"
            ? ""
            : "Your account holds more than $100."}{" "}
        Your passkey works only on this website. A wallet you control as a
        second owner keeps your Stock Tokens within reach if you lose your
        devices.
      </p>
      <label>
        Wallet address
        <input
          value={owner}
          maxLength={42}
          placeholder="0x…"
          autoComplete="off"
          onChange={(e) => set(e.target.value)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {busy ? "Adding…" : "Add backup owner"}
        <Icon name="check" />
      </button>
      {done && (
        <button type="button" className="d-link" onClick={done}>
          Not now
        </button>
      )}
    </form>
  );
}
