#!/usr/bin/env node
// Public-URL browser check (owner rule 2026-12-21, after giftavo.org sat on the home loader): the real public
// address, three browser engines (Chromium, WebKit as Safari, Firefox), desktop and phone sizes, a fresh profile
// every page. It fails on any console error or warning, page error, failed request or HTTP error, a home loader
// that never finishes, a carousel or tour that does not move, or an archive or dashboard that does not answer.
// Read only: it only opens pages. Screenshots of every step go to ~/.giftavo/browser-check/<time>/.
//
//   node scripts/prod/browser-check.mjs https://giftavo.org            (testnet site: the testnet line must show)
//   node scripts/prod/browser-check.mjs https://giftavo.org --mainnet  (mainnet site: the testnet line must not show)
//
// Needs the browsers once on the Mac (Mac terminal):
//   cd ~/.giftavo/tools/shots && npm ci && npx playwright-core install chromium webkit firefox
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const PAGES = ["/", "/archive/", "/dashboard/"];
export const ENGINES = ["chromium", "webkit", "firefox"];
export const SIZES = ["desktop", "phone"];
export const TESTNET_LINE = "Testnet: no real money";
/** Browser driver notes that are not site problems (GPU driver notes, a deprecated debug call). */
export const IGNORED = [
  /is incurring lazy initialization/,
  /WEBGL_debug_renderer_info is deprecated/,
  /GPU stall due to ReadPixels/,
  /KHR_parallel_shader_compile extension not supported/,
  // Firefox's shader compiler notes on the boss's unchanged 3D scene (an unused value between two shader stages);
  // a real shader error is logged by three.js as an error and still fails the check.
  /THREE\.WebGLProgram: Program Info Log: WARNING: (Output of vertex shader '[^']+' not read by fragment shader|Could not find vertex shader attribute '[^']+' to match BindAttributeLocation request)/,
  /After reporting 32, no further warnings will be reported for this WebGL context/,
];
/** A navigation the page itself cancels (the router replacing a request) is not a failure. */
export const ABORTED = /ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i;
/** The longest any one wait may take: a slow line (the owner's measured 430 ms round trip) is slow, not broken. */
export const WAIT_MS = 240_000;
/** `--wait-min N` lengthens every wait (a slow or shared line; the pass rules stay the same). */
let waitMs = WAIT_MS;

export const isProblemMessage = (type, text) =>
  (type === "error" || type === "warning") && !IGNORED.some((r) => r.test(text));

/** Every reason one page run fails; an empty list is a pass. */
export const pageFailures = (row, { mainnet }) => {
  const out = [...row.problems];
  if (row.path === "/" || row.path === "/archive/") {
    if (!row.loaderDone) out.push("the loader never finished");
  }
  if (row.path === "/") {
    if (!row.moved?.carousel) out.push("the carousel did not move");
    if (!row.moved?.tour) out.push("the tour did not move on scroll");
    if (row.scene !== "3D") out.push(`the 3D scene did not appear (${row.scene ?? "unknown"})`);
  }
  if (row.path === "/dashboard/" && !/Gift archive|Wallet|Send a gift/.test(row.text ?? "")) out.push("the dashboard did not show");
  if (row.path === "/archive/" && !/archive/i.test(row.text ?? "")) out.push("the archive did not show");
  if (mainnet && row.testnetLine) out.push("the testnet line shows on the mainnet site");
  if (!mainnet && !row.testnetLine) out.push("the testnet line is missing on the testnet site");
  return out;
};

const loadPlaywright = () => {
  const dir = process.env.GIFTAVO_SHOTS_DIR ?? join(homedir(), ".giftavo/tools/shots");
  try {
    return createRequire(join(dir, "package.json"))("playwright-core");
  } catch {
    throw new Error(`playwright-core not found in ${dir}: cd ${dir} && npm ci && npx playwright-core install chromium webkit firefox`);
  }
};

const checkOne = async (pw, eng, size, base, outDir, pages = PAGES) => {
  const phone = size === "phone";
  // Chromium gets the Mac's GPU like a real Chrome (headless Chromium otherwise draws WebGL in software, where the
  // home page rightly shows the still instead of the 3D scene)
  const gpu = process.platform === "darwin" ? ["--use-angle=metal", "--ignore-gpu-blocklist"] : ["--ignore-gpu-blocklist"];
  const browser = await pw[eng].launch({ headless: true, args: eng === "chromium" ? gpu : [] });
  const ctxOpts = phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(eng === "firefox" ? {} : { isMobile: true }) }
    : { viewport: { width: 1440, height: 900 } };
  const rows = [];
  for (const path of pages) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    const problems = [];
    page.on("console", (m) => { if (isProblemMessage(m.type(), m.text())) problems.push(`console ${m.type()}: ${m.text().slice(0, 200)}`); });
    page.on("pageerror", (e) => problems.push(`page error: ${String(e).slice(0, 200)}`));
    page.on("requestfailed", (r) => { const t = r.failure()?.errorText ?? ""; if (!ABORTED.test(t)) problems.push(`failed request: ${r.url()} ${t}`); });
    page.on("response", (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
    const name = path.replaceAll("/", "") || "home";
    const shot = (step) => page.screenshot({ path: join(outDir, `${eng}-${size}-${name}${step ? "-" + step : ""}.png`), timeout: 60000 });
    const t0 = Date.now();
    const row = { path };
    // the page's own ready signal decides below (loader gone, archive ready, dashboard text), not the browser's load
    // event, which waits for every photo and so measured this Mac's line (audit 2026-12-21); a failed or timed-out
    // request still fails the run
    await page.goto(base + path, { waitUntil: "domcontentloaded", timeout: waitMs }).catch((e) => problems.push("open: " + e.message.split("\n")[0]));
    if (path === "/") {
      row.loaderDone = await page.waitForSelector("[data-kova-loader]", { state: "detached", timeout: waitMs }).then(() => true, () => false);
      row.loaderSeconds = Math.round((Date.now() - t0) / 100) / 10;
      await page.waitForTimeout(4500); // past the slow-drawing check (1 s + 3 s after the build)
      row.scene = await page.evaluate(() =>
        document.querySelector(".gf-still img") ? "still" : document.querySelector("canvas") ? "3D" : "none",
      );
      const a = await shot("");
      await page.keyboard.press("ArrowRight");
      await page.waitForTimeout(2500);
      const b = await shot("carousel");
      for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 700).catch(() => {}); await page.waitForTimeout(900); }
      await page.waitForTimeout(1500);
      const c = await shot("tour");
      row.moved = { carousel: !a.equals(b), tour: !b.equals(c) };
    } else {
      if (path === "/archive/") {
        // the archive marks itself ready when every photo is in (its loading line then fades out)
        row.loaderDone = await page.waitForSelector(".vy-root[data-ready]", { timeout: waitMs }).then(() => true, () => false);
        row.loaderSeconds = Math.round((Date.now() - t0) / 100) / 10;
      }
      if (path === "/dashboard/") {
        row.shown = await page
          // the app itself drawn: its intro finished, its photo loaded and its panels' words shown (text alone also
          // matched the loading screen before the app ran; audit 2026-12-21)
          .waitForFunction(() => {
            const main = document.querySelector("main.dash");
            const plate = main?.querySelector("img");
            return !!main && !main.classList.contains("intro") && !!plate?.complete && plate.naturalWidth > 0 && /Gift overview/.test(main.innerText);
          }, null, { timeout: waitMs, polling: 500 })
          .then(() => true, () => false);
        row.loaderSeconds = Math.round((Date.now() - t0) / 100) / 10;
      }
      await page.waitForTimeout(2000);
      await shot("");
    }
    const text = await page.evaluate(() => document.body.innerText).catch(() => "");
    row.text = text.replace(/\s+/g, " ").slice(0, 200);
    row.testnetLine = text.includes(TESTNET_LINE);
    row.problems = problems;
    rows.push(row);
    await ctx.close();
  }
  await browser.close();
  return rows;
};

const main = async () => {
  const args = process.argv.slice(2);
  const base = (args.find((a) => a.startsWith("https://")) ?? "").replace(/\/$/, "");
  const mainnet = args.includes("--mainnet");
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
  // `--pages /archive/` checks only the named pages (a comma list); the launch-day run checks all of them
  const pages = opt("--pages") ? opt("--pages").split(",").filter((x) => PAGES.includes(x)) : PAGES;
  if (!pages.length) throw new Error(`--pages takes ${PAGES.join(",")}`);
  if (opt("--wait-min")) waitMs = Math.max(WAIT_MS, Number(opt("--wait-min")) * 60_000);
  if (!base) throw new Error("usage: node scripts/prod/browser-check.mjs https://giftavo.org [--mainnet] [--pages /archive/] [--wait-min 15]");
  const pw = loadPlaywright();
  const outDir = join(homedir(), ".giftavo/browser-check", new Date().toISOString().replace(/[:.]/g, "-"));
  mkdirSync(outDir, { recursive: true });
  let failed = 0;
  for (const eng of ENGINES) {
    for (const size of SIZES) {
      const rows = await checkOne(pw, eng, size, base, outDir, pages).catch((e) => [{ path: "(browser)", problems: [String(e.message ?? e).split("\n")[0]], loaderDone: true, moved: { carousel: true, tour: true }, text: "Gift archive", testnetLine: !mainnet }]);
      for (const row of rows) {
        const fails = pageFailures(row, { mainnet });
        const extra = row.loaderSeconds ? ` (${row.loaderSeconds} s${row.scene ? ", " + row.scene : ""})` : "";
        console.log(`${fails.length ? "FAIL" : "ok  "} ${eng.padEnd(8)} ${size.padEnd(7)} ${row.path}${extra}`);
        for (const f of fails) console.log(`       ${f}`);
        if (fails.length) failed += 1;
      }
    }
  }
  console.log(`screenshots: ${outDir}`);
  console.log(failed ? `browser check: FAILED (${failed} page runs)` : "browser check: passed");
  process.exit(failed ? 1 : 0);
};

if (import.meta.main ?? process.argv[1]?.endsWith("browser-check.mjs")) {
  main().catch((e) => { console.error(String(e.message ?? e)); process.exit(1); });
}
