import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./brand.css";
import TestnetLine from "../components/site/TestnetLine";
export const metadata: Metadata = {
  title: "Giftavo • Stock Token gifts by link",
  description:
    "Wrap a Stock Token in a personal link. The recipient can keep it, turn it into a prepaid card or split it between the two.",
  icons: {
    icon: [
      {
        url: "/favicon.ico",
        type: "image/x-icon",
        sizes: "16x16 32x32 48x48 64x64 128x128 256x256",
      },
      ...(["wine", "ivory"] as const).flatMap((ink) =>
        [16, 32, 48, 64].map((size) => ({
          url: "/icons/ornament-" + ink + "-" + size + ".png",
          type: "image/png",
          sizes: size + "x" + size,
          media:
            "(prefers-color-scheme: " +
            (ink === "ivory" ? "dark" : "light") +
            ")",
        })),
      ),
    ],
    apple: {
      url: "/apple-touch-icon.png",
      type: "image/png",
      sizes: "180x180",
    },
  },
};
export const viewport: Viewport = { themeColor: "#171213" };
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        {children}
        <TestnetLine />
      </body>
    </html>
  );
}
