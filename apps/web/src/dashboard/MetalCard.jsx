import { memo, useId } from "react";

// A machined rosette built from a repeating closed curve. The layers meet at
// different angles, much like the line engraving along the edge of a medal.
const EngineTurn = memo(function EngineTurn() {
  const id = "rosette" + useId().replace(/[^a-z0-9]/gi, "");
  const curve =
    Array.from({ length: 721 }, (_, n) => {
      const a = (n * Math.PI) / 360;
      const r = 109 + 16 * Math.sin(18 * a);
      return (
        (n ? "L" : "M") +
        (r * Math.cos(a)).toFixed(2) +
        " " +
        (r * Math.sin(a)).toFixed(2)
      );
    }).join("") + "Z";
  return (
    <svg
      className="lathe"
      aria-hidden="true"
      viewBox="-143 -143 286 286"
      fill="none"
    >
      <defs>
        <path id={id} d={curve} />
      </defs>
      {Array.from({ length: 20 }, (_, i) => (
        <use
          key={i}
          href={"#" + id}
          stroke="currentColor"
          strokeWidth=".55"
          transform={
            "rotate(" + i * 0.83 + ") scale(" + (1.08 - i * 0.015) + ")"
          }
        />
      ))}
      {[63, 65, 69, 137, 139].map((r, i) => (
        <circle
          key={i}
          r={r}
          stroke="currentColor"
          strokeWidth={i === 2 ? 1.5 : 0.75}
        />
      ))}
      <circle
        r="59"
        stroke="currentColor"
        strokeDasharray=".6 3"
        strokeWidth="2.4"
      />
    </svg>
  );
});
export default function MetalCard({ amount, mode = "wallet", state, owner }) {
  const title = mode === "wallet" ? "Available · USDG" : "Prepaid card";
  const track = (e) => {
    if (e.pointerType !== "mouse") return;
    const node = e.currentTarget,
      rect = node.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    node.style.setProperty("--sx", Math.round(x * 100) + "%");
    node.style.setProperty("--tilt", ((x - 0.5) * 6).toFixed(2) + "deg");
  };
  return (
    <div className={"plate-holder " + mode}>
      <div
        className="metal-card"
        role="group"
        aria-label={title}
        onPointerMove={track}
        onPointerLeave={(e) => {
          e.currentTarget.style.removeProperty("--sx");
          e.currentTarget.style.removeProperty("--tilt");
        }}
      >
        <div className="etching" aria-hidden="true">
          <EngineTurn />
          <i />
        </div>
        <div aria-hidden="true" className="metal-wordmark" />
        <svg aria-hidden="true" className="metal-chip" viewBox="0 0 60 46">
          <rect
            x="1"
            y="1"
            width="58"
            height="44"
            rx="9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
          />
          <path
            d="M12 1l8 9v25l-8 10M48 1l-8 9v25l8 10M1 14h19m20 0h19M1 31h19m20 0h19M30 1v9H20m10 35V35H20m20-25H30m10 25H30"
            stroke="currentColor"
            strokeWidth="1.4"
            fill="none"
          />
        </svg>
        <div className="metal-details">
          <span>{title}</span>
          <strong>{amount}</strong>
        </div>
        <div className="metal-imprint">{state || owner}</div>
      </div>
    </div>
  );
}
