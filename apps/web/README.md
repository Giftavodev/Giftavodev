# Giftavo

The website includes a production export and the editable Next.js source. No environment variables, credentials or external API keys are needed.

Start with the [backend handoff guide](BACKEND-HANDOFF.md) for repository setup, snapshot verification, API integration points and the responsive test matrix.

## Open the included build

From the Giftavo directory, run the following in a terminal.

```sh
node scripts/preview.mjs
```

Open [the landing page](http://127.0.0.1:4174/). To deploy the static version, serve all of `out/` from the root of an HTTPS domain. Keep the underscore directories, .txt files, .html files and trailing-slash directory indexes. The gallery and the chapter shelf must share an origin. Opening the HTML directly from disk will break root-relative asset URLs. Use localhost or HTTPS for the browser’s Web Crypto and clipboard APIs.

| Route | What to try |
| --- | --- |
| [Home](http://127.0.0.1:4174/) | Drag the parcels or use the arrows. Select a parcel for a four-part tour. Scroll through the collection, personalise the gift and continue to the dashboard. |
| [Chapter shelf](http://127.0.0.1:4174/archive/#chapters) | Click any cover or spine to read a chapter. Drag the books, select a topic or use the arrows. Chapter 2 links to all four gift formats. Chapter 12 includes the fee calculator. |
| [Gift archive](http://127.0.0.1:4174/archive/) | Select a photograph to read the related chapter, or hold to travel through the images. Scroll or select Explore 12 chapters to reach the shelf. Use the arrow keys inside a chapter to change books. Escape returns to the gallery or shelf. |
| [Dashboard](http://127.0.0.1:4174/dashboard/) | Create a gift and select Open as recipient. Keep, spend or split the gift. Check Wallet and Activity. Try an expiry extension, a monthly plan, the CSV export or a code-protected link. Settings can reset the profile. |

## Work on the source

Tested with Node 24.12.0 and Yarn Classic 1.22.22. The dependency lockfile is included.

```sh
yarn install --frozen-lockfile
yarn dev
```

After making changes, run the tests and rebuild the export.

```sh
yarn build
yarn validate
yarn verify:export
yarn start
```

If port 4174 is occupied, use `node scripts/preview.mjs 4175`. The packed export is included for immediate hosting. Git ignores generated output so a clean repository can use the build command to recreate it. The script for local preview is intended for loopback use only.

## Where to edit

- `src/data/kova.ts` contains the landing copy, collection, menu, lighting and colour choices. The Kova motion engine retains its original internal object names. `src/lib/kova/scene/can.ts` now constructs a rounded 3D parcel, lid, bands and ribbon loops. The original timing, scene transitions, camera work and section order underpin the new layout. Parcel clearances and title spacing were adjusted to suit the new shape.
- `public/books.json` supplies the shelf and reader with all twelve chapters, including the product notes, gift formats and technical FAQ. Edit the chapter text there and rebuild. Keep the chapter order in sync with the photo mapping and calculator. `src/app/archive/Reader.jsx` displays each book and `Quote.jsx` calculates the proposed fees. The old /technology/ path redirects to the shelf.
- `src/archive/components/vey/` contains the supplied photo scene and its catalogue. `src/app/archive/Journey.jsx` coordinates the two scenes. The adapted Vasari shelf, its styles and its pointer, touch and keyboard controls live in `public/chapters.html`. `PHOTOGRAPHY.md` records the source images.
- `src/dashboard/` contains the Vineyard-based layout, chart motion, rail and interaction panels. `lib/ledger.js` holds the browser data model and gift arithmetic. `MetalCard.jsx` renders the engraved wallet and prepaid card views. The eight gift box designs live in `public/boxes/`. The test suite is in `tests/`.
- `src/components/Social.tsx` contains the X, GitHub and Telegram announcements. Replace the button actions when official profiles are ready.
- `public/` includes the brand artwork, fonts, holiday desk, campaign images, gallery and chapter covers. The dashboard background and campaign stills are purpose-made holiday imagery. The archive uses sourced stock photography.

The favicon is exported from the transparent ornament. Run `node scripts/icons.mjs` after changing the source artwork, then rebuild. The HTML supplies burgundy and cream variants for light and dark tabs, with a bronze ICO fallback.

## Scope and integration

The dashboard runs entirely in the browser. A new profile has illustrative reference prices, holdings and transactions. All state is local to this origin and browser profile. Different ports, devices and browsers have separate records. A standard gift starts at $10 and the maximum is $1,000. The dashboard uses the 5% conversion example from the product notes. The Gift fees calculator allows comparison across 4% to 7%.

A link or QR contains a snapshot of a gift, with its payload and key in the fragment. Treat the whole URL as private. The six-digit code is a local interaction only. A local URL points back to the same device. Separate browsers can read a hosted link but cannot reconcile claims, cancellations, changes or expiry extensions. Chip-in contributors use the same local wallet. Schedules advance when the dashboard opens and during periodic refresh while open. Do not enter real payment data or confidential information.

The archive chapters describe the intended product architecture. Real funding, identity and eligibility checks, passkeys, token settlement, email, live pricing, provider orders and shared single-use claims require connected services. No money moves and no prepaid card is issued. Connect and verify these services and review the public product claims before a financial launch.

## Attribution

The original Kova license is retained in `LICENSE.md`. The other supplied templates, branding, photographs and fonts retain their respective terms. Lucide and QR code notices are in `src/vendor/`. Font notices are in `public/fonts/`. See `PHOTOGRAPHY.md` for the archive image sources.

