// 📖 Docs: obsidian/frontend/words.md

import { words } from "@/data/kova";

/**
 * The words block (after the line-up), as one screen in design px
 * (1440 × 900). The screen stands still; the sentence runs along its track
 * as the page scrolls, first word first: in from the right edge, over the
 * crest, through the valley and off at the left, under a green field.
 */

/** The screen the layout is drawn for. */
export const SCREEN = { width: 1440, height: 900 } as const;

/** The band the sentence crosses on a tall screen (design y): prints stay out of it. */
export const TALL_BAND = { top: 330, bottom: 760 } as const;

/** The sentence: its size and tracking in design px. */
export const SENTENCE = { size: 148, tracking: "0.007em" } as const;

/**
 * The track, drawn left to right: from above the left edge, through a valley
 * and over a crest, then down past the right edge. The sentence runs it
 * backwards (in from the right).
 */
export const TRACK =
  "M-1200 -50L-1185.5 -43.2L-1171 -36.5L-1156.5 -29.7L-1142 -22.9L-1127.5 -16.2L-1113 -9.5L-1098.5 -2.7L-1084 4L-1069.4 10.7L-1054.9 17.4L-1040.4 24.2L-1025.9 30.9L-1011.3 37.6L-996.8 44.3L-982.3 51L-967.7 57.6L-953.2 64.3L-938.6 71L-924.1 77.7L-909.6 84.3L-895 91L-880.5 97.6L-865.9 104.3L-851.3 110.9L-836.8 117.5L-822.2 124.2L-807.6 130.8L-793.1 137.4L-778.5 144L-763.9 150.6L-749.3 157.2L-734.7 163.7L-720.2 170.3L-705.6 176.9L-691 183.4L-676.4 189.9L-661.8 196.5L-647.1 203L-632.5 209.5L-617.9 216L-603.3 222.5L-588.6 228.9L-574 235.4L-559.3 241.8L-544.7 248.2L-530 254.6L-515.4 261L-500.7 267.4L-486 273.7L-471.3 280L-456.6 286.3L-441.9 292.6L-427.1 298.8L-412.4 305L-397.6 311.2L-382.8 317.3L-368 323.4L-353.2 329.4L-338.3 335.3L-323.4 341.1L-308.5 346.8L-293.5 352.4L-278.4 357.7L-263.2 362.9L-248 367.7L-232.7 372.4L-217.3 376.8L-201.9 381.1L-186.4 385.2L-170.9 389.1L-155.4 393L-139.8 396.8L-124.3 400.6L-108.8 404.5L-93.3 408.5L-77.9 412.7L-62.5 417.3L-47.3 422.1L-32.1 427.3L-17.2 432.9L-2.4 439L12.3 445.5L26.7 452.5L40.9 459.8L54.9 467.6L68.7 475.6L82.4 483.8L96 492.2L109.6 500.8L123 509.5L136.4 518.2L149.9 526.9L163.3 535.5L176.8 544.1L190.4 552.5L204.2 560.7L218.1 568.7L232.1 576.3L246.4 583.6L260.9 590.4L275.4 596.9L290.1 603.5L304.7 609.9L319.4 616.3L334.1 622.6L348.9 628.6L363.8 634.5L378.7 640.1L393.8 645.5L409 650.5L424.4 655.1L439.8 659.2L455.4 662.9L471.1 666L486.9 668.5L502.8 670.3L518.7 671.4L534.7 672L550.7 672.1L566.7 671.6L582.7 670.7L598.6 669.4L614.5 667.6L630.4 665.4L646.2 662.9L661.9 659.9L677.6 656.7L693.2 653L708.7 649.1L724.1 644.8L739.4 640.2L754.5 635L769.4 629L783.9 622.4L798.3 615.3L812.4 607.7L826.3 599.8L840 591.7L853.7 583.4L867.4 575.1L881.1 566.8L894.9 558.7L908.9 550.9L923 543.4L937.4 536.4L951.7 529.3L966 522L980.2 514.8L994.5 507.6L1008.9 500.5L1023.4 493.7L1038 487.3L1052.9 481.4L1068 476.1L1083.4 471.6L1098.9 468L1114.7 465L1130.5 462.6L1146.4 460.8L1162.3 459.8L1178.3 459.5L1194.3 460.1L1210.2 461.6L1226 464.2L1241.6 467.9L1256.8 472.9L1271.6 478.9L1286.1 485.7L1300.3 493.1L1314.2 501L1327.8 509.3L1341.4 517.9L1354.8 526.6L1368.1 535.5L1380.8 545.2L1393.1 555.5L1405 566.2L1416.7 577L1428.4 587.9L1440.3 598.7L1452.4 609.1L1464.9 619.1L1477.8 628.5L1491.1 637.5L1504.5 646.3L1517.9 654.9L1531.5 663.3L1545.2 671.6L1559.1 679.6L1573 687.5L1587.1 695.1L1601.2 702.6L1615.5 709.9L1629.8 717L1644.2 724.1L1658.6 730.9L1673.1 737.7L1687.6 744.4L1702.2 751L1716.9 757.4L1731.6 763.7L1746.4 769.8L1761.2 775.9L1776 781.8L1790.9 787.7L1805.8 793.6L1820.7 799.4L1835.6 805.1L1850.6 810.8L1865.5 816.5L1880.5 822.1L1895.5 827.8L1910.5 833.4L1925.5 838.9L1940.5 844.5L1955.5 850L1970.5 855.5L1985.6 861L2000.6 866.5L2015.6 872L2030.7 877.4L2045.7 882.8L2060.8 888.3L2075.8 893.7L2090.9 899.1L2106 904.4L2121 909.8L2136.1 915.2L2151.2 920.5L2166.3 925.9L2181.4 931.2L2196.4 936.5L2211.5 941.8L2226.6 947.2L2241.7 952.5L2256.8 957.7L2271.9 963L2287 968.3L2302.1 973.6L2317.2 978.8L2332.4 984.1L2347.5 989.4L2362.6 994.6L2377.7 999.8L2392.8 1005.1L2407.9 1010.3L2423.1 1015.5L2438.2 1020.7L2453.3 1025.9L2468.5 1031.1L2483.6 1036.3L2498.7 1041.5L2513.9 1046.7L2529 1051.9L2544.1 1057.1L2559.3 1062.3L2574.4 1067.4L2589.6 1072.6L2604.7 1077.7L2619.9 1082.9L2635 1088L2650.2 1093.2L2665.3 1098.3L2680.5 1103.4L2695.6 1108.5";
/** Where the end of the sentence stops (design x): the last words stay. */
export const TAIL_AT = 1250;

/** The green field above the track, with its fruit print (one file). */
export const GROUND = {
  src: "/assets/words/ground.svg",
  x: -1300,
  y: -1000,
  width: 4100,
  height: 2200,
} as const;

type Placed = {
  /** Centre. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees. */
  rot: number;
  /** The corner it is laid down from (it unrolls to the opposite one). */
  from: "tl" | "tr" | "br" | "bl";
  /**
   * Where it sits on a tall screen (a phone), which shows the right part of
   * the screen larger and much more of it above and below: design x, and how
   * far (0 → 1) from the visible top or bottom edge toward the sentence's band
   * (`TALL_BAND`), so the prints fill the screen to both edges whatever its
   * height and never reach the sentence.
   */
  tall: { x: number; at: number; edge: "top" | "bottom" };
  /** Its foil: the pattern and the glint (each print its own). */
  foil: {
    pattern: "pearl" | "opal" | "aurora" | "disc";
    glint: "slash" | "spot";
  };
};
export type WordsItem =
  | (Placed & { kind: "photo" | "art"; src: string })
  | (Placed & { kind: "fact"; value: string; note: string });

/**
 * Campaign prints (white border), a few stickers and the facts, in the order
 * they stick on while the sentence travels. Later ones overlap earlier ones.
 */
export const ITEMS: readonly WordsItem[] = [
  {
    kind: "art",
    src: "/assets/words/seal.webp",
    tall: { x: 562, at: 0.3, edge: "top" },
    x: 230,
    y: 190,
    w: 170,
    h: 170,
    rot: 0,
    from: "bl",
    foil: { pattern: "disc", glint: "spot" },
  },
  {
    kind: "photo",
    src: "/assets/campaign/phone.webp",
    tall: { x: 677, at: 0.75, edge: "top" },
    x: 170,
    y: 740,
    w: 250,
    h: 250,
    rot: -7,
    from: "tl",
    foil: { pattern: "pearl", glint: "slash" },
  },
  {
    kind: "photo",
    src: "/assets/campaign/moment.webp",
    tall: { x: 1195, at: 0.37, edge: "top" },
    x: 640,
    y: 255,
    w: 210,
    h: 260,
    rot: 6,
    from: "tr",
    foil: { pattern: "aurora", glint: "spot" },
  },
  {
    kind: "fact",
    ...words.facts.caffeine,
    tall: { x: 1037, at: 0.22, edge: "bottom" },
    x: 520,
    y: 800,
    w: 330,
    h: 90,
    rot: -4,
    from: "bl",
    foil: { pattern: "opal", glint: "slash" },
  },
  {
    kind: "fact",
    ...words.facts.salt,
    tall: { x: 1080, at: 0.67, edge: "top" },
    x: 1000,
    y: 200,
    w: 330,
    h: 90,
    rot: -4,
    from: "tr",
    foil: { pattern: "aurora", glint: "spot" },
  },
  {
    kind: "art",
    src: "/assets/words/star.webp",
    tall: { x: 605, at: 0.41, edge: "bottom" },
    x: 820,
    y: 770,
    w: 150,
    h: 212,
    rot: -12,
    from: "br",
    foil: { pattern: "pearl", glint: "slash" },
  },
  {
    kind: "art",
    src: "/assets/words/bow.webp",
    tall: { x: 878, at: 0.38, edge: "top" },
    x: 1330,
    y: 170,
    w: 160,
    h: 160,
    rot: 0,
    from: "tl",
    foil: { pattern: "disc", glint: "slash" },
  },
  {
    kind: "fact",
    ...words.facts.theanine,
    tall: { x: 720, at: 0.84, edge: "bottom" },
    x: 1080,
    y: 640,
    w: 330,
    h: 90,
    rot: 6,
    from: "br",
    foil: { pattern: "pearl", glint: "spot" },
  },
  {
    kind: "photo",
    src: "/assets/campaign/ribbon.webp",
    tall: { x: 1224, at: 0.68, edge: "bottom" },
    x: 1300,
    y: 760,
    w: 220,
    h: 272,
    rot: 8,
    from: "bl",
    foil: { pattern: "opal", glint: "slash" },
  },
];
