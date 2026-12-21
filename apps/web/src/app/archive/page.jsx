import Journey from "./Journey";
import "./archive.css";
export const metadata = {
  title: "Gift archive · Giftavo",
  description:
    "Travel through the holiday photo collection, then open twelve chapters on the technology behind a Giftavo gift.",
};
export default function Archive() {
  return (
    <main className="archive" id="gallery">
      <h1 className="sr-only">Giftavo holiday archive</h1>
      <Journey />
      <div id="chapters" aria-hidden="true" />
    </main>
  );
}
