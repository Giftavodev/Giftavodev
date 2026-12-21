// 📖 Docs: obsidian/frontend/can-scene.md → "The title"

import * as THREE from "three";

import type { FlavourTitle, TitleNote } from "@/data/kova";

import { beforeGrade } from "./post";

/**
 * The flavour's name, set huge *inside* the scene: it stands between the hero
 * can and its neighbours, so the can covers it and it covers them.
 *
 * Every letter is its own quad, cut from one glyph atlas. On a step the two
 * names turn over like a split-flap board: a front runs across the screen the
 * way the cans travel, and where it passes, the old letter swings round its
 * own axis, is gone edge-on, and the new one comes round in its place (the
 * small words roll over the other axis, a beat later). The two names share one
 * number, the carousel's position, so a step can be stopped, reversed or
 * repeated at any point and nothing has to be restarted.
 *
 * The opened can has a title of its own (`follow`): the same letters, fixed to
 * the lens behind the can, with the tour's stops in place of the flavours.
 *
 * The DOM carries the same words for everyone else (`hero-overlay.tsx`).
 */

/** The frame the title is composed in: px of a 900 px tall screen, centre 0, y up. */
const FRAME_H = 900;
/** The big word at 1440 × 900 and its small words (px). */
const BIG = 230;
const SMALL = 65;
/** The air between the rows (px), and over and under them for the ingredients. */
const ROW = 20;
const CLEAR = 45;
/** The least margin to the screen's side (px; a share of half the width on a phone). */
const SIDE_MARGIN = [33, 0.085] as const;
/** How far the type leans (the tangent): the slant of the giant Zero type. */
const SLANT = 0.21;
/**
 * How far the hero can leans (the tangent). The small words beside it follow
 * the can, not the type's slant, or one stands nearer to it than the other.
 */
const CAN_LEAN = 0.04;
const TRACK_BIG = -0.02;
const TRACK_SMALL = -0.015;
/**
 * The small words' room (× `aside`) beside an opened can: where it leans over
 * them, and where it leans away. Both then stand equally far from it.
 */
const OVER = 2.4;
const AWAY = -0.3;

/** How much of a step is spent on the front crossing the screen (the rest is one letter's turn). */
const SPREAD = 0.52;

/** Atlas: glyph size and cell (px, desktop). */
export const GLYPH = 352;
export const CELL_W = 440;
export const CELL_H = 320;
const COLS = 5;

interface Glyph {
  /** Cell centre is not the pivot: the ink's own middle is. */
  advance: number;
  left: number;
  right: number;
  uv: readonly [number, number, number, number];
}

interface Letter {
  char: string;
  x: number;
  y: number;
  size: number;
  note: 0 | 1;
}

/** One name the title can show. */
export interface TitleEntry {
  title: FlavourTitle;
  accent: string;
}

export interface TitleLayout {
  /** The hero's own camera at rest. */
  camera: THREE.PerspectiveCamera;
  /** World height the big word is centred on. */
  y: number;
  /** World depth of the plane. */
  z: number;
  /** Half the gap the can stands in (world: it is the can's own width plus air). */
  gap: number;
}

/** Where a title fixed to the lens stands. */
export interface TitleHold {
  camera: THREE.PerspectiveCamera;
  /** Its distance down the lens's axis. */
  depth: number;
  /** Height of the big word's middle (NDC). */
  y: number;
}

export interface SceneTitle {
  group: THREE.Group;
  /** The same quads with a "this is sharp" material, for the CoC pass. */
  flats: readonly { src: THREE.Mesh; material: THREE.Material }[];
  /** Returns the strip of the screen the name takes (NDC y: bottom, top). */
  layout(next: TitleLayout): readonly [number, number];
  /**
   * @param ring The carousel's (unwrapped) position: 2.5 is between 2 and 3.
   * @param away 0 = standing, 1 = gone (turned out from the can outwards).
   */
  update(ring: number, away: number): void;
  /**
   * Sets the type for a lens it will be fixed to: `gap` in px of the 900 px
   * frame, `aside` how much further out the small words start.
   */
  set(aspect: number, gap: number, aside: number): void;
  /** Keeps the title fixed to the lens. */
  follow(hold: TitleHold): void;
  /** One name's phase (-1…1, 0 = it stands) and how far it is turned away. */
  show(index: number, phase: number, away: number): void;
  /** Gives one name's small words another colour. */
  tint(index: number, accent: string): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  attribute vec2 aHome;
  attribute float aAcross;
  attribute float aNote;
  uniform float uPhase;
  uniform float uAway;
  varying vec2 vUv;
  varying float vFacing;
  varying float vNote;
  const float SLANT = ${SLANT.toFixed(3)};
  const float SPREAD = ${SPREAD.toFixed(3)};

  float turn(float amount, float delay) {
    return clamp((amount - delay * SPREAD) / (1.0 - SPREAD), 0.0, 1.0);
  }

  void main() {
    vUv = uv;
    vNote = aNote;
    // The front: from the right when the cans come from the right, and back.
    float u = clamp(aAcross * 0.5 + 0.5, 0.0, 1.0);
    float order = u * 0.8 + 0.2 * (1.0 - aNote);
    float p = uPhase > 0.0 ? turn(uPhase, order) : -turn(-uPhase, 1.0 - order);
    // Opening the room or leaving: the letters beside the can go first.
    float side = aAcross < 0.0 ? -1.0 : 1.0;
    // (Only the ones that stand: added to a letter that is already turned
    // away the other way, it would bring that one back.)
    if (abs(p) < 0.5) p += side * turn(uAway, abs(aAcross) * 0.8 + 0.2 * aNote);
    float angle = p * 3.14159265;
    float c = cos(angle);
    float s = sin(angle);
    vFacing = c;
    vec2 q = position.xy;
    vec3 local = aNote > 0.5
      ? vec3(q.x + q.y * c * SLANT, q.y * c, q.y * s)
      : vec3(q.x * c + q.y * SLANT, q.y, -q.x * s);
    // It is carried along a little, and swings out toward the lens.
    local.x += p * (aNote > 0.5 ? 26.0 : 74.0);
    local.z += abs(s) * 46.0;
    // Past edge-on the other name has taken its place.
    if (abs(p) >= 0.5) local = vec3(0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(aHome, 0.0) + local, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uInk;
  uniform vec3 uAccent;
  varying vec2 vUv;
  varying float vFacing;
  varying float vNote;
  void main() {
    float a = texture2D(uMap, vUv).r;
    if (a < 0.004) discard;
    // Turning, the white catches the flavour's light. (No glint on top: anything
    // past the resting white blooms and fogs that side of the screen.)
    vec3 face = mix(uInk, uAccent, vNote);
    float lit = smoothstep(0.2, 0.94, vFacing);
    vec3 col = mix(uAccent * 0.75, face, lit);
    gl_FragColor = vec4(col, a);
  }
`;

const FLAT_FRAGMENT = /* glsl */ `
  uniform sampler2D uMap;
  varying vec2 vUv;
  void main() {
    if (texture2D(uMap, vUv).r < 0.5) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`;

/** Every letter the titles need, drawn once. */
export interface TitleAtlas {
  map: THREE.Texture;
  glyphs: ReadonlyMap<string, Glyph>;
  /** Kerned advance of a pair, in em. */
  pair: ReadonlyMap<string, number>;
  /** Cap height, in em. */
  cap: number;
}

export const buildTitleAtlas = (
  titles: readonly FlavourTitle[],
  /** Other words set from the same letters (`floor-type.ts`). */
  words: readonly string[],
  family: string,
  /** 1 on desktop, smaller for a lighter atlas. */
  quality: number,
): TitleAtlas => {
  const chars = Array.from(
    new Set(
      [
        ...titles.flatMap((t) => [t.left, t.right, ...t.notes.map((n) => n.text)]),
        ...words.map((w) => w.toUpperCase()),
      ].flatMap((w) => [...w]),
    ),
  );
  const rows = Math.ceil(chars.length / COLS);
  const canvas = document.createElement("canvas");
  const cellW = Math.round(CELL_W * quality);
  const cellH = Math.round(CELL_H * quality);
  const px = GLYPH * quality;
  canvas.width = cellW * COLS;
  canvas.height = cellH * rows;
  const ctx = canvas.getContext("2d");
  const glyphs = new Map<string, Glyph>();
  /** Cap height, in em. */
  let cap = 0.709;
  /** Kerned advance of `b` after `a`, in em. */
  const pair = new Map<string, number>();
  if (ctx) {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = `${px}px ${family}`;
    cap = ctx.measureText("H").actualBoundingBoxAscent / px;
    chars.forEach((ch, i) => {
      const m = ctx.measureText(ch);
      const left = -m.actualBoundingBoxLeft;
      const right = m.actualBoundingBoxRight;
      const cx = (i % COLS) * cellW + cellW / 2;
      const cy = Math.floor(i / COLS) * cellH + cellH / 2;
      // The ink's middle and the caps' middle sit on the cell's middle.
      ctx.fillText(ch, cx - (left + right) / 2, cy + (cap * px) / 2);
      glyphs.set(ch, {
        advance: m.width / px,
        left: left / px,
        right: right / px,
        uv: [
          (cx - cellW / 2) / canvas.width,
          (cx + cellW / 2) / canvas.width,
          1 - (cy + cellH / 2) / canvas.height,
          1 - (cy - cellH / 2) / canvas.height,
        ],
      });
      chars.forEach((b) => {
        pair.set(ch + b, (ctx.measureText(ch + b).width - ctx.measureText(b).width) / px);
      });
    });
  }
  const map = new THREE.CanvasTexture(canvas);
  map.format = THREE.RedFormat;
  map.colorSpace = THREE.NoColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  return { map, glyphs, pair, cap };
};

/** Letters of a word with the ink's left edge at 0, and the ink's width. */
export const setWord = (
  { glyphs, pair }: TitleAtlas,
  text: string,
  size: number,
  track: number,
): { at: { char: string; x: number }[]; width: number } => {
  const list = [...text];
  const first = glyphs.get(list[0]);
  let pen = -(first?.left ?? 0) * size;
  let width = 0;
  const at = list.map((ch, i) => {
    const g = glyphs.get(ch);
    const x = pen + (((g?.left ?? 0) + (g?.right ?? 0)) / 2) * size;
    width = pen + (g?.right ?? 0) * size;
    const next = list[i + 1];
    pen += ((next ? pair.get(ch + next) : g?.advance) ?? 0) * size + track * size;
    return { char: ch, x };
  });
  return { at, width };
};

export const buildTitle = (entries: readonly TitleEntry[], atlas: TitleAtlas): SceneTitle => {
  const group = new THREE.Group();
  const { map, glyphs, cap } = atlas;

  const widest = (words: readonly string[]): number =>
    Math.max(...words.map((w) => setWord(atlas, w, 1, TRACK_BIG).width), 1e-3);
  const widestHalf = widest(entries.flatMap((f) => [f.title.left, f.title.right]));

  const ink = beforeGrade("#fff1d9", 1.3);
  const titles = entries.map((f) => {
    const uniforms = {
      uMap: { value: map },
      uPhase: { value: 1 },
      uAway: { value: 0 },
      uInk: { value: ink },
      uAccent: { value: beforeGrade(f.accent, 1.6) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const flat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX,
      fragmentShader: FLAT_FRAGMENT,
      side: THREE.DoubleSide,
    });
    material.forceSinglePass = true;
    material.customProgramCacheKey = () => "kova-title-5";
    flat.customProgramCacheKey = () => "kova-title-flat-5";
    const geometry = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { entry: f, uniforms, material, flat, geometry, mesh };
  });

  /** One name's letters on the 900 px tall frame. */
  const compose = (f: TitleEntry, fit: number, gap: number, aside: number): Letter[] => {
    const out: Letter[] = [];
    const add = (
      text: string,
      size: number,
      note: 0 | 1,
      y: number,
      anchor: "left" | "right" | "centre",
      x: number,
      axis = SLANT,
    ): readonly [number, number] => {
      const { at, width } = setWord(atlas, text, size, note ? TRACK_SMALL : TRACK_BIG);
      const from = anchor === "left" ? x : anchor === "right" ? x - width : x - width / 2;
      // The rows sit on one slanted axis, so their edges run on from each other.
      at.forEach((l) => out.push({ char: l.char, x: from + l.x + y * axis, y, size, note }));
      return [from, from + width];
    };
    const { left, right, notes } = f.title;
    const size = BIG * fit;
    const small = SMALL * fit;
    const row = (cap * (size + small)) / 2 + ROW * fit;
    const [l] = add(left, size, 0, 0, "right", -gap);
    const [, r] = add(right, size, 0, 0, "left", gap);
    const place = (n: TitleNote): void => {
      const y = n.row === "above" ? row : -row;
      const left = n.side === "left";
      // An opened can leans to the right: it reaches further over these two corners.
      const near = gap + aside * ((n.row === "above") === left ? AWAY : OVER);
      if (n.align === "inner") {
        add(n.text, small, 1, y, left ? "right" : "left", left ? -near : near, aside > 0 ? SLANT : CAN_LEAN);
        return;
      }
      const over = aside > 0 ? setWord(atlas, n.text, small, TRACK_SMALL).width + near - (left ? -l : r) : 0;
      add(n.text, small, 1, y, n.side, (left ? l : r) + Math.max(0, over) * (left ? -1 : 1));
    };
    notes.forEach(place);
    return out;
  };

  const fill = (geometry: THREE.BufferGeometry, letters: readonly Letter[], halfW: number): void => {
    const position: number[] = [];
    const uv: number[] = [];
    const home: number[] = [];
    const across: number[] = [];
    const note: number[] = [];
    const index: number[] = [];
    letters.forEach((l, i) => {
      const g = glyphs.get(l.char);
      if (!g) return;
      const hw = ((CELL_W / GLYPH) * l.size) / 2;
      const hh = ((CELL_H / GLYPH) * l.size) / 2;
      const [u0, u1, v0, v1] = g.uv;
      position.push(-hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0);
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      for (let v = 0; v < 4; v += 1) {
        home.push(l.x, l.y);
        across.push(THREE.MathUtils.clamp(l.x / halfW, -1, 1));
        note.push(l.note);
      }
      const b = i * 4;
      index.push(b, b + 1, b + 2, b, b + 2, b + 3);
    });
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute("aHome", new THREE.Float32BufferAttribute(home, 2));
    geometry.setAttribute("aAcross", new THREE.Float32BufferAttribute(across, 1));
    geometry.setAttribute("aNote", new THREE.Float32BufferAttribute(note, 1));
    geometry.setIndex(index);
  };

  let was = "";
  /** Sets every name for half a frame of `halfW` px, the can's gap in px. */
  const setAll = (halfW: number, gap: number, aside: number): number => {
    // One size for every name: the widest half has to fit.
    const margin = Math.min(SIDE_MARGIN[0], halfW * SIDE_MARGIN[1]);
    const fit = Math.min(1, (halfW - gap - margin) / ((widestHalf + (cap * SLANT) / 2) * BIG));
    const id = `${halfW.toFixed(1)}/${fit.toFixed(4)}/${gap.toFixed(1)}`;
    if (id !== was) {
      was = id;
      titles.forEach((t) => fill(t.geometry, compose(t.entry, fit, gap, aside), halfW));
    }
    return fit;
  };
  /** World size of one px of the frame at `depth`. */
  const pxAt = (camera: THREE.PerspectiveCamera, depth: number): number =>
    (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / FRAME_H;
  const show = (i: number, phase: number, away: number): void => {
    const t = titles[i];
    t.uniforms.uPhase.value = THREE.MathUtils.clamp(phase, -1, 1);
    t.uniforms.uAway.value = THREE.MathUtils.clamp(away, 0, 1);
    t.mesh.visible = Math.abs(phase) < 0.999 && away < 0.999;
  };

  const n = entries.length;
  const forward = new THREE.Vector3();
  const at = new THREE.Vector3();

  return {
    group,
    flats: titles.map((t) => ({ src: t.mesh, material: t.flat })),
    layout({ camera, y, z, gap: room }) {
      // The plane faces the lens, so the type keeps its drawn shape.
      camera.updateMatrixWorld();
      camera.getWorldDirection(forward);
      at.set(0, y, z).sub(camera.position);
      const depth = at.dot(forward);
      const scale = pxAt(camera, depth);
      group.position.set(0, y, z);
      group.quaternion.copy(camera.quaternion);
      group.scale.setScalar(scale);
      group.updateMatrixWorld(true);
      const halfW = (camera.aspect * FRAME_H) / 2;
      // (The leaning letters reach over the gap by half their height.)
      const fit = setAll(halfW, room / scale + BIG * cap * SLANT * 0.25, 0);
      const middle = at.set(0, y, z).project(camera).y;
      const reach = (fit * (cap * (BIG / 2 + SMALL) + ROW) + CLEAR) / (FRAME_H / 2);
      return [middle - reach, middle + reach];
    },
    update(ring, away) {
      titles.forEach((_, i) => show(i, (((((i - ring + n / 2) % n) + n) % n) - n / 2), away));
    },
    set(aspect, gap, aside) {
      setAll((aspect * FRAME_H) / 2, gap, aside);
    },
    follow({ camera, depth, y }) {
      const scale = pxAt(camera, depth);
      group.quaternion.copy(camera.quaternion);
      group.position
        .set(0, (y * FRAME_H * scale) / 2, -depth)
        .applyQuaternion(camera.quaternion)
        .add(camera.position);
      group.scale.setScalar(scale);
      group.updateMatrixWorld(true);
    },
    show,
    tint(index, accent) {
      titles[index].uniforms.uAccent.value.copy(beforeGrade(accent, 1.6));
    },
    dispose() {
      titles.forEach((t) => {
        t.geometry.dispose();
        t.material.dispose();
        t.flat.dispose();
      });
    },
  };
};
