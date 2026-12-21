export interface TitleNote {
  text: string;
  row: "above" | "below";
  side: "left" | "right";
  align: "inner" | "outer";
}
export interface FlavourTitle {
  left: string;
  right: string;
  through?: string;
  notes: readonly TitleNote[];
}
export interface Flavour {
  id: string;
  name: string;
  lines: readonly [string, string];
  color: string;
  title: FlavourTitle;
  accent: string;
  short?: string;
  oneLine?: string;
  light?: string;
  mood: string;
  blurb: string;
}

const note = (
  text: string,
  row: TitleNote["row"],
  side: TitleNote["side"],
  align: TitleNote["align"] = "inner",
): TitleNote => ({ text, row, side, align });
const titles: FlavourTitle[] = [
  {
    left: "GI",
    right: "FTS",
    notes: [note("STOCK", "above", "left"), note("TOKEN", "above", "right")],
  },
  {
    left: "NO",
    right: "TE",
    notes: [
      note("JUST", "below", "left", "outer"),
      note("FOR THEM", "below", "right"),
    ],
  },
  {
    left: "LI",
    right: "NK",
    notes: [note("ONE", "above", "left"), note("PRIVATE", "above", "right")],
  },
  {
    left: "KE",
    right: "EP",
    notes: [
      note("THEIR", "above", "left", "outer"),
      note("TOKENS", "below", "right", "outer"),
    ],
  },
  {
    left: "CA",
    right: "RD",
    notes: [note("PREPAID", "below", "right", "outer")],
  },
  {
    left: "SP",
    right: "LIT",
    notes: [note("KEEP", "above", "left"), note("SPEND", "above", "right")],
  },
  {
    left: "CH",
    right: "IP",
    notes: [note("IN TOGETHER", "below", "right", "outer")],
  },
  {
    left: "EA",
    right: "CH",
    notes: [note("MONTH", "below", "right", "outer")],
  },
];
const lighting = [
  "#d38c51",
  "#bb4c42",
  "#ce965f",
  "#547183",
  "#b03148",
  "#cf7b47",
  "#755557",
  "#9b6549",
];
export const FLAVOURS: readonly Flavour[] = [
  [
    "wrap",
    "Stock",
    "Gifts",
    "Wrap",
    "#973242",
    "#ffd99d",
    "Tap the gift to explore. Send a Stock Token they can keep, spend or split.",
    "Choose a Stock Token and an amount from $10. Pay with USDG or use tokens you already hold.",
  ],
  [
    "note",
    "Your",
    "Note",
    "Note",
    "#155271",
    "#ffe6c5",
    "Write something only the person with your link can read.",
    "Your message is encrypted on your device. The key travels with the link, separate from the stored note.",
  ],
  [
    "link",
    "One",
    "Link",
    "Send",
    "#ce8244",
    "#ffe1b0",
    "Send a private link in a message, or tuck a QR code inside a card.",
    "A smart contract holds the gift until it’s claimed. You can schedule it, add an email guard or cancel before the claim.",
  ],
  [
    "keep",
    "Hold",
    "On",
    "Keep",
    "#3e4651",
    "#ffebd1",
    "Keep the Stock Token in a wallet you control with a passkey.",
    "A passkey creates a personal smart account. Giftavo covers the network fee to claim. The value can rise or fall.",
  ],
  [
    "zero",
    "Card",
    "Gifts",
    "Spend",
    "#af2f43",
    "#ffd097",
    "Turn the gift into a prepaid card delivered by email.",
    "Check the quote before converting. The card provider issues the prepaid card, subject to its terms and availability.",
  ],
  [
    "split",
    "Both",
    "Ways",
    "Split",
    "#bd7944",
    "#ffda94",
    "Pick a card amount and keep the rest as a Stock Token.",
    "Only the portion needed for the card and conversion fee is sold. You keep the remaining units in your account.",
  ],
  [
    "group",
    "Chip",
    "In",
    "Group",
    "#513143",
    "#ffd3b6",
    "Bring friends together for one Stock Token gift.",
    "In a group gift, contributions stay in USDG until the organiser closes the pot. Contributors can withdraw before it closes.",
  ],
  [
    "monthly",
    "Each",
    "Month",
    "Repeat",
    "#ad5947",
    "#ffd7ab",
    "Choose a monthly gift, a spending limit and an end date.",
    "The first gift arrives by link. Once claimed, later gifts go to the same account. Either person can stop the plan.",
  ],
].map(([id, a, b, mood, color, accent, short, blurb], index) => ({
  id,
  name: a + " " + b,
  lines: [a, b] as const,
  mood,
  color,
  accent,
  short,
  blurb,
  oneLine: short,
  title: titles[index],
  light: lighting[index],
}));
export const ZERO_INDEX = 4;
export type IngredientKind = "citrus" | "leaf" | "berry" | "dry";
export interface Ingredient {
  kind: IngredientKind;
  asset: string;
  share: number;
  size: number;
}
export const INGREDIENTS: Readonly<Record<string, readonly Ingredient[]>> =
  Object.fromEntries(
    FLAVOURS.map((f, i) => [
      f.id,
      [
        { kind: "berry", asset: "coin" + i, share: 0.46, size: 0.175 },
        { kind: "citrus", asset: "star" + i, share: 0.54, size: 0.15 },
      ],
    ]),
  );
export const canMenu = (id: string) => ({
  src: "/assets/gifts/" + id + ".webp",
  width: 240,
  height: 420,
});
export const pieceImage = (asset: string) =>
  "/assets/pieces/" + asset + ".webp";
export interface Feature {
  id: string;
  label: string;
  title: string;
  split: FlavourTitle;
  body: string;
}
export const FEATURES: readonly Feature[] = [
  [
    "token",
    "Token",
    "Stock Token",
    "Only approved token contracts qualify. Giftavo accounts for splits and reinvested dividends when showing the value.",
  ],
  [
    "vault",
    "Escrow",
    "Gift Escrow",
    "The contract holds the token until a claim, cancellation or refund. No administrator can redirect your gift.",
  ],
  [
    "key",
    "Passkey",
    "Your Key",
    "Your phone’s passkey controls the receiving account. Giftavo sponsors the network fee for the claim.",
  ],
  [
    "card",
    "Card",
    "Card Choice",
    "Keep it, convert it to a prepaid card or split it. Review the conversion fee and the amount you’ll receive first.",
  ],
].map(([id, label, title, body]) => ({
  id,
  label,
  title,
  body,
  split: {
    left: title.split(" ")[0].toUpperCase(),
    right: title.split(" ")[1].toUpperCase(),
    notes: [],
  },
}));
export const MENU = [
  { label: "Gift archive", target: "archive", into: 0 },
  { label: "Gift options", target: "range", into: 0.5 },
  { label: "Prepaid cards", target: "zero", into: 0.65 },
  { label: "Create a gift", target: "order", into: 0 },
] as const;
export const brand = { name: "Giftavo", tagline: "Stock Token gifts by link" };
export const copy = {
  tour: "How it works",
  open: "Explore",
  back: "All gifts",
  prev: "Previous gift",
  next: "Next gift",
  menu: "Menu",
  shelf: "Explore Giftavo",
  close: "Close",
  cart: "Dashboard",
  add: "Create a gift",
  zeroGiant: ["Prepaid", "cards"] as const,
  zeroBody:
    "Turn all or part of a gift into a prepaid card. See the fee before you choose.",
  rangeTitle: "One gift, their choice",
  rangeFloor: ["Their", "choice"] as const,
  rangeLine: "Choose a gift to see how it works.",
  rangeBody: "One link. Three ways to use it.",
};
export const words = {
  sentence: "One link. Their choice. Keep it, spend it or split it.",
  facts: {
    caffeine: { value: "$10", note: "minimum gift amount" },
    salt: { value: "30 days", note: "standard claim window" },
    theanine: { value: "Passkey", note: "their phone is the key" },
  },
};
export const order = { eyebrow: "Make it personal" };
export const footer = {
  lead: "This Christmas",
  giant: ["Give", "More"],
  columns: [
    {
      links: [
        { label: "Back to top", href: "#top" },
        { label: "Gift archive", href: "/archive/" },
        { label: "Dashboard", href: "/dashboard/" },
      ],
    },
  ],
};
export const disclosure =
  "A Stock Token is a debt security that tracks the stock’s price. It is not a share and carries no shareholder rights. Not available in the US, UK, Canada, Switzerland and other restricted places.";
