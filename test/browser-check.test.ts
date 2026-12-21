import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
// @ts-expect-error plain .mjs script, no types
import { ENGINES, PAGES, SIZES, isProblemMessage, pageFailures } from "../scripts/prod/browser-check.mjs";

const ok = {
  home: { path: "/", problems: [], loaderDone: true, scene: "3D", moved: { carousel: true, tour: true }, text: "Stock Gifts", testnetLine: true },
  archive: { path: "/archive/", problems: [], loaderDone: true, text: "Giftavo holiday archive", testnetLine: true },
  dashboard: { path: "/dashboard/", problems: [], text: "Gift archive Wallet", testnetLine: true },
};

describe("public-URL browser check", () => {
  test("covers three engines, desktop and phone, and the three pages", () => {
    expect(ENGINES).toEqual(["chromium", "webkit", "firefox"]);
    expect(SIZES).toEqual(["desktop", "phone"]);
    expect(PAGES).toEqual(["/", "/archive/", "/dashboard/"]);
  });

  test("a clean testnet run passes", () => {
    for (const row of Object.values(ok)) expect(pageFailures(row, { mainnet: false })).toEqual([]);
  });

  test("a console error, a stuck loader or a still carousel fails", () => {
    expect(pageFailures({ ...ok.home, problems: ["console error: x"] }, { mainnet: false })).toEqual(["console error: x"]);
    expect(pageFailures({ ...ok.home, loaderDone: false }, { mainnet: false })).toContain("the loader never finished");
    expect(pageFailures({ ...ok.archive, loaderDone: false }, { mainnet: false })).toContain("the loader never finished");
    expect(pageFailures({ ...ok.home, moved: { carousel: false, tour: true } }, { mainnet: false })).toContain("the carousel did not move");
    expect(pageFailures({ ...ok.home, moved: { carousel: true, tour: false } }, { mainnet: false })).toContain("the tour did not move on scroll");
    expect(pageFailures({ ...ok.dashboard, text: "" }, { mainnet: false })).toContain("the dashboard did not show");
    expect(pageFailures({ ...ok.home, scene: "still" }, { mainnet: false })).toContain("the 3D scene did not appear (still)");
  });

  test("the testnet line must show on testnet and never on mainnet", () => {
    expect(pageFailures(ok.home, { mainnet: true })).toContain("the testnet line shows on the mainnet site");
    expect(pageFailures({ ...ok.home, testnetLine: false }, { mainnet: false })).toContain("the testnet line is missing on the testnet site");
    expect(pageFailures({ ...ok.home, testnetLine: false }, { mainnet: true })).toEqual([]);
  });

  test("console warnings count; only the listed GPU driver notes are ignored", () => {
    expect(isProblemMessage("warning", "Failed to decode downloaded font")).toBe(true);
    expect(isProblemMessage("error", "Refused to load the script")).toBe(true);
    expect(isProblemMessage("log", "anything")).toBe(false);
    expect(isProblemMessage("warning", "THREE.WebGLRenderer: KHR_parallel_shader_compile extension not supported.")).toBe(false);
    expect(isProblemMessage("warning", "THREE.WebGLProgram: Program Info Log: WARNING: Output of vertex shader 'webgl_37cc066937ccaa46' not read by fragment shader")).toBe(false);
    expect(isProblemMessage("error", "THREE.WebGLProgram: Shader Error 1282 - VALIDATE_STATUS false")).toBe(true);
    expect(isProblemMessage("warning", "THREE.WebGLProgram: Program Info Log: ERROR: 0:12: undeclared identifier")).toBe(true);
  });

  test("the go-live checklist and the launch-day site switch both run it", () => {
    for (const doc of ["docs/DEPLOY-PROD.md", "docs/LAUNCH-DAY.md"]) {
      expect(readFileSync(doc, "utf8")).toContain("node scripts/prod/browser-check.mjs https://giftavo.org --mainnet");
    }
  });
});
