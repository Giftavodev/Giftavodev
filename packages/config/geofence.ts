/**
 * Geofence (Overview 9; Backend 9; policy-svc): places from which gifts are neither created nor claimed, by network
 * location (ISO 3166-1 alpha-2). The issuer's list, with its fetch date; refresh with bun scripts/policy/fetch-lists.ts,
 * which fails if the issuer's wording changed.
 */
export const ISSUER_RESTRICTED = {
  url: "https://docs.robinhood.com/rhj/restricted-jurisdictions",
  title: "Restricted Jurisdictions – Robinhood RHJ",
  fetchedAt: "2026-12-13",
  /** "Prohibited Investors currently include investors in the following jurisdictions (which may be subject to change)" */
  prohibitedSentence:
    "Cuba, Belarus, Iran, North Korea, Russia, Syria, Ukraine, South Sudan, Sudan, Myanmar, and Venezuela",
  prohibited: { CU: "Cuba", BY: "Belarus", IR: "Iran", KP: "North Korea", RU: "Russia", SY: "Syria", UA: "Ukraine", SS: "South Sudan", SD: "Sudan", MM: "Myanmar", VE: "Venezuela" },
  /** "subject to restrictions in certain jurisdictions, including, without limitation, the U.S., Canada, the United Kingdom, and Switzerland" */
  restricted: { US: "United States", CA: "Canada", GB: "United Kingdom", CH: "Switzerland" },
  /** "in the United States" (Regulation S): its territories have their own country codes (SPEC_NOTES S-023) */
  usTerritories: { PR: "Puerto Rico", GU: "Guam", VI: "U.S. Virgin Islands", AS: "American Samoa", MP: "Northern Mariana Islands", UM: "U.S. Minor Outlying Islands" },
} as const;

/** Overview 9: a secondary source adds the UAE (degate.com/playbook/robinhood-stock-tokens, 31 Jul 2026). */
export const SECONDARY_RESTRICTED = { AE: "United Arab Emirates" } as const;

export const BLOCKED_COUNTRIES: ReadonlySet<string> = new Set([
  ...Object.keys(ISSUER_RESTRICTED.prohibited),
  ...Object.keys(ISSUER_RESTRICTED.restricted),
  ...Object.keys(ISSUER_RESTRICTED.usTerritories),
  ...Object.keys(SECONDARY_RESTRICTED),
]);
