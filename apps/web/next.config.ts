import type { NextConfig } from "next";
// The site setting (SPEC_NOTES N-032): GIFTAVO_SITE=testnet or mainnet, required for a build. A mainnet build has no
// testnet line, no testnet code paths and no testnet words; scripts/prod/site-check.ts proves it before any deploy.
const site = process.env.GIFTAVO_SITE;
if (process.argv.includes("build") && site !== "testnet" && site !== "mainnet") {
  throw new Error("set GIFTAVO_SITE=testnet or GIFTAVO_SITE=mainnet for a build");
}
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_GIFTAVO_SITE: site ?? "testnet" },
  // GIFTAVO_DIST: the mainnet bundle step builds into out-mainnet, leaving the committed testnet export alone
  ...(process.env.GIFTAVO_DIST ? { distDir: process.env.GIFTAVO_DIST } : {}),
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  devIndicators: false,
  turbopack: { root: process.cwd() },
};
export default nextConfig;
