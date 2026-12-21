/** Local archive photography. Source details in PHOTOGRAPHY.md. */
export interface Photo {
  slot: string;
  title: string;
  year: number;
  /** p 2:3 portrait, l 3:2 landscape, s square: the slot's shape (tiles take the real image's shape once loaded) */
  shape: "p" | "l" | "s";
  film: string;
}

export const PHOTOS: Photo[] = [
  {
    slot: "photo0",
    title: "A gift in hand",
    film: "A personal link",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo1",
    title: "On the way home",
    film: "Scheduled delivery",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo2",
    title: "A little care",
    film: "Personal notes",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo3",
    title: "Sealed with ribbon",
    film: "Link protection",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo4",
    title: "After dark",
    film: "Market hours",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo5",
    title: "A light left on",
    film: "Expiry reminders",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo6",
    title: "Unwrapped",
    film: "Claiming a gift",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo7",
    title: "Across town",
    film: "Delivery by link",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo8",
    title: "On the tree",
    film: "A gift for later",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo9",
    title: "One quiet moment",
    film: "A second passkey",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo10",
    title: "In your pocket",
    film: "Prepaid cards",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo11",
    title: "Market lights",
    film: "Guarded prices",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo12",
    title: "Through the window",
    film: "The claim window",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo13",
    title: "The red ornament",
    film: "Card designs",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo14",
    title: "Holiday evenings",
    film: "A monthly gift",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo15",
    title: "One more surprise",
    film: "Open by QR",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo16",
    title: "The finishing touch",
    film: "Personalisation",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo17",
    title: "A set of gifts",
    film: "The bundle",
    year: 2026,
    shape: "p",
  },
  {
    slot: "photo18",
    title: "From everyone",
    film: "Group gifts",
    year: 2026,
    shape: "l",
  },
  {
    slot: "photo19",
    title: "A message arrives",
    film: "The recipient",
    year: 2026,
    shape: "p",
  },
];

export const SHAPE_ASPECT = { p: 2 / 3, l: 3 / 2, s: 1 } as const;

export interface Tile {
  photo: number;
  /** design px (the scene is laid out for a 900 px tall view): x, y and z at travel 0 */
  x: number;
  y: number;
  z: number;
  /** longest side, design px */
  size: number;
  /** crop offset 0..1 (where in the photo a cropped tile looks) */
  crop: number;
}

function mulberry32(a: number) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 100 tiles spread through a tunnel of depth `period`: every photo five times, at evenly spaced depths (with jitter)
 * so the stream never bunches; x and y avoid a small hole in the middle so nothing flies straight into the lens.
 */
export function layoutTiles(
  n: number,
  period: number,
  far: number,
  seed = 7,
): Tile[] {
  const rnd = mulberry32(seed);
  const tiles: Tile[] = [];
  for (let i = 0; i < n; i++) {
    let x = 0;
    let y = 0;
    for (let k = 0; k < 20; k++) {
      x = (rnd() * 2 - 1) * 1500;
      y = (rnd() * 2 - 1) * 1050;
      if (Math.abs(x) > 260 || Math.abs(y) > 190) break;
    }
    tiles.push({
      photo: (i * 7) % PHOTOS.length,
      x,
      y,
      z: far + ((i + rnd() * 0.8) / n) * period,
      size: 210 + rnd() * 170,
      crop: rnd(),
    });
  }
  return tiles;
}
