/**
 * The testnet line on every page (owner decision, SPEC_NOTES N-032). One build setting decides it: GIFTAVO_SITE.
 * In a mainnet build the condition is a constant, so the line and its words are not in the output at all.
 */
// the header pill's own ink, line and type (the design's tokens), inline so a mainnet build carries none of it
const STYLE = {
  position: "fixed",
  left: "50%",
  bottom: "max(8px, env(safe-area-inset-bottom))",
  transform: "translateX(-50%)",
  zIndex: 2147483000,
  margin: 0,
  padding: "0.3em 0.95em",
  border: "1px solid #ffefd423",
  borderRadius: 999,
  background: "#171213e6",
  color: "#f7c886",
  font: "550 12px/1.3 Inter, sans-serif",
  letterSpacing: "0.01em",
  whiteSpace: "nowrap",
  pointerEvents: "none",
} as const;

export default function TestnetLine() {
  if (process.env.NEXT_PUBLIC_GIFTAVO_SITE !== "testnet") return null;
  return (
    <p style={STYLE} role="note">
      Testnet: no real money
    </p>
  );
}
