# Giftavo developer handoff

The ZIP contains the editable Next.js app and the exact static site from the local preview. Start in the folder containing `package.json`. No accounts, credentials, external data services or private browser records are included.

## Get a reference copy running

1. Extract the ZIP. Before installing or building anything, run `node scripts/verify-export.mjs --snapshot` from the extracted Giftavo folder. This compares the delivered files with their SHA-256 hashes. The manifest excludes itself.
2. Run `node scripts/preview.mjs 4175` and open [the reference build](http://127.0.0.1:4175/). The port is optional and defaults to 4174. The preview binds only to the local computer. No install is needed for this step.
3. Copy the **contents** of the extracted directory, including dotfiles, to an empty repository or a dedicated frontend directory. Use this directory as the app root in CI. Keep a copy of the original ZIP. Git ignores the reference export, snapshot manifest, generated Next declarations, installed dependencies and caches. To retain the exact static snapshot in version control as well, explicitly stage `out/` and the manifest with `git add -f out HANDOFF-MANIFEST.json next-env.d.ts` in that copy.
4. Use Node 24.12.0 and Yarn Classic 1.22.22 for parity. With Yarn Classic available, run the following in the repo. The code and all static artwork are included. The first dependency install uses the package registry or a populated Yarn cache.

```sh
yarn install --frozen-lockfile
yarn build
yarn validate
yarn verify:export
yarn start
```

Use `yarn dev` for hot reload. A production build replaces `out/` and can generate a new Next build ID, so use the flag-free export check after rebuilding. The original snapshot check is for a fresh extraction. The tests cover the ledger, gift links, schedules, asset sets, chapter content and favicon. TypeScript checks the typed files. ESLint currently reports warnings on native image tags for local artwork. The export uses pre-sized assets without an image service.

## Deploy and route

Publish the **contents of `out/`** at the origin root of an HTTPS host. Preserve filename case, `_next/`, directory indexes, the Next text payloads, fonts and images. Resolve trailing slashes to the corresponding directory index. Use `404.html` for missing paths. Serve `/chapters.html` on the same origin as `/archive/` and allow it in a same-origin frame. Keep the HTML and `books.json` fresh when rolling out hashed assets. A path prefix requires updating the root-relative asset and navigation URLs.

| Entry | Behavior to preserve |
| --- | --- |
| `/` | Eight parcel designs, interactive tour, scroll scenes, personalisation, dashboard handoff and footer |
| `/archive/` | Select a photograph to open a related book. Scroll from the photo gallery to the shelf. |
| `/archive/#chapters` | Twelve books in four topics. Chapter 2 launches gift formats. Chapter 12 includes the fee calculator. |
| `/archive/?book=12#chapters` | Direct reader entry. Book numbers are one-based. |
| `/technology/` | Compatibility redirect to the chapter shelf |
| `/dashboard/` | Local profile, gift creation, sent and received gifts, holdings, activity, cards, settings and CSV export |

## Connect the backend

The current dashboard is browser-local. The chapter text describes the intended product. Live quotes, authentication, identity checks, funding, settlement, delivery, email, card issuance and shared redemption still require services. Sample balances and reference prices come from the frontend. Browser storage and gift links must never authorize a real transaction.

Keep the current static export and route `/api/*` to a backend through the host, or switch Next to a server runtime before implementing request-time Next routes. The current `next.config.ts` sets `output: "export"`. The existing, unused `apiFetch<T>` helper in `src/lib/api-client.ts` accepts same-origin paths, unwraps `{data: ...}` and throws on `{error: {code, message, issues?}}`. Endpoints below are **suggested contracts**. None are deployed.

| Replace or connect | Current location | Suggested interface |
| --- | --- | --- |
| Browser profile, account state and activity | `src/dashboard/App.jsx`, `Panels.jsx`, `lib/ledger.js` under the dashboard | `GET /api/me`, `GET /api/portfolio`, `GET /api/gifts`, `GET /api/activity` |
| Asset catalogue and gift preview | `src/dashboard/lib/ledger.js`, `src/app/archive/Quote.jsx`, `src/dashboard/Wrap.jsx` | `GET /api/assets`, `POST /api/quotes`. Return quote ID, currency, expiry, asset quantities, fees and total. |
| Single, bundle, monthly and chip-in gifts | `src/dashboard/Wrap.jsx` and the plan refresh in `lib/ledger.js` | `POST /api/gifts`, `POST /api/plans`, `POST /api/contributions`. Confirm funding and return server IDs and current state. |
| Link import, QR, claim, cancellation and extension | `src/dashboard/App.jsx` and `Details.jsx` | Resolve a private invitation in a POST body. Use authenticated commands on `/api/gifts/{id}/claim`, `/cancel` and `/extend`. Return the updated gift and holdings. |
| Holding sales and prepaid orders | `src/dashboard/Details.jsx`, `Panels.jsx`, `MetalCard.jsx` | Quote first. Submit the sale or order and reconcile provider events before updating the balance. Keep the engraved card component presentational. |
| Profile changes and announcements | `src/dashboard/Panels.jsx`, `src/components/Social.tsx` | Persist preferences by user. Replace the three coming-soon actions once profile URLs are confirmed. |

### Current data and navigation

- `App.jsx` reads and writes `giftavo.local.v1` in local storage, listens for changes from other tabs and refreshes every 30 seconds. `read()` initializes a missing profile with `seed()`. The record contains `name`, `usd`, `holdings`, `gifts`, `cards`, `plans` and `hide`. Replace the read/save boundary with an authenticated query and explicit commands. Retain pending and retry states in the UI. Separate devices and origins currently have independent records.
- `/dashboard/?new=wrap&amount=50` starts a single gift. Other format values are `bundle`, `monthly` and `group`. The design keys `note`, `link`, `keep`, `zero` and `split` select other wraps. `held=1` preselects using holdings. The homepage passes the recipient via one-time session storage at `giftavo.recipient`. The dashboard consumes the URL and clears it from the address bar.
- Gift legs currently pair an asset array index with a dollar amount. Holdings use the same ordering. Map these indexes to stable asset IDs before accepting stored records. Prices are fixed references. Use server quantities with explicit precision, integer money units and authoritative timestamps for any real balance.
- Current examples show $10 to $1,000, a $0.50 fee below $25 or $1 otherwise, and 0.5% on new purchases. Dashboard conversion uses 5%. The calculator compares 4% through 7%. Review pricing and product copy together before enabling transactions.
- The link and QR contain a local snapshot and its key in the `#gift=` fragment. Anyone holding a copy can read it. The optional six-digit code is local. Do not log links or import client-supplied amounts as real value. Replace with short-lived server-issued invitations, recipient verification and single-use redemption. The original link cannot reflect cancellation, extension or redemption in a separate browser.
- Use atomic state transitions and an idempotency key for each money-changing operation. Check authorization, quote validity, balance, eligibility, claim window and current status on the server. Reconcile provider events, duplicate requests and competing claim/cancel requests before showing completion. Move expiry, refunds, recurring payments and card holds to server jobs. Keep secrets outside the client and avoid storing raw payment details.
- `public/books.json` is read by the embedded shelf and bundled into the reader. Rebuild when editing it. Preserve chapter order or update the photo mapping in `Journey.jsx`, book links, calculator placement and tests together. See `README.md` for the scene, asset and attribution map.

## Acceptance checks

The responsive pass used an in-app browser with the following CSS viewport sizes. These are browser measurements, not a physical device lab.

| Layout | Width × height |
| --- | --- |
| Phones | 320×568, 360×640, 375×812, 390×844, 414×896, 430×932 |
| Short landscape | 568×320, 640×360, 667×375, 844×390, 932×430 |
| Tablets and compact windows | 600×960, 641×1000, 768×1024, 820×1180, 991×636, 1024×768 |
| Desktop and large displays | 1280×720, 1366×768, 1440×900, 1536×864, 1920×1080, 2560×1080, 2560×1440, 3440×1440, 3840×2160 |

Before release, compare the preview and the integration build at the same width, with equivalent browser state. Check the homepage carousel, tour, menu, gift form through rotation, footer and short-height social popup. Test a photo, each topic and all twelve books, then verify the calculator handoff. In a disposable browser profile, create a gift, open it as a recipient, check all three claim choices on separate gifts and compare wallet and activity after reload. Include real iOS Safari and Android Chrome checks for keyboards, safe areas, touch gestures, WebGL and clipboard permissions. Recheck the transaction flows with shared test accounts after connecting services.
