// 📖 Docs: obsidian/frontend/can-scene.md → "The switches"

import * as THREE from "three";

import { REFLECT_LAYER } from "./reflect";
import { Spring, type SpringConfig } from "./spring";
import { calm } from "./studio";

/**
 * The carousel's ‹ › as two real objects over the floor: small siblings of the
 * pedestal, hung just over it either side. A lacquered drum, a
 * chrome rim, a ring of light in the flavour's colour, a dark dish and a solid
 * arrow in it. Under the pointer a switch turns its face to it and its ring
 * brightens; pressed, it is knocked back on its axis and springs out again.
 */

/**
 * Their size, how they face the lens, and how high they hang (`air`: their
 * middle over the floor, in their own radii; the low, tipped back edge of the
 * drum has to clear it too).
 */
const PLACE = { air: 1.42, z: 0.15, scale: 0.097, yaw: 0.5, pitch: -0.14 } as const;
/** How far a press knocks one back (in its own radii). */
const DIP = 0.42;
const PRESS: SpringConfig = { stiffness: 260, damping: 13 };
const HOVER: SpringConfig = { stiffness: 170, damping: 18 };
/** The ring's flash after a press dies at this rate (1/s). */
const FLASH_FADE = 3.6;
/** Pointer target: this much larger than the face. */
const HIT = 1.6;

type Profile = readonly (readonly [number, number])[];

const BODY: Profile = [
  [0, -0.62], [0.9, -0.62], [0.965, -0.595], [0.99, -0.53], [0.99, -0.36], [0.975, -0.345],
  [0.975, -0.315], [0.99, -0.3], [1, -0.1], [0.985, -0.03], [0.94, 0.03],
];
const BAND: Profile = [[0.976, -0.35], [0.992, -0.345], [0.992, -0.315], [0.976, -0.31]];
const RIM: Profile = [[0.93, 0.02], [0.94, 0.07], [0.9, 0.105], [0.84, 0.105], [0.8, 0.08], [0.79, 0.03]];
const RING: Profile = [[0.79, 0.045], [0.782, 0.058], [0.77, 0.058], [0.762, 0.045]];
const DISH: Profile = [[0.762, 0.05], [0.6, 0.02], [0.3, 0], [0, -0.006]];

/** A lathe whose axis looks at +z. */
const turned = (profile: Profile, segments: number): THREE.LatheGeometry => {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  g.rotateX(Math.PI / 2);
  return g;
};

/** A chevron pointing +x: two arms of half-width `t`, round ends, a round nose. */
const chevron = (): THREE.Shape => {
  const t = 0.105;
  const top: readonly [number, number] = [-0.27, 0.4];
  const nose = 0.25;
  const lean = Math.atan2(top[1], nose - top[0]);
  const n: readonly [number, number] = [Math.sin(lean) * t, Math.cos(lean) * t];
  const s = new THREE.Shape();
  const arc = (cx: number, cy: number, from: number, sweep: number, steps: number): void => {
    for (let i = 1; i <= steps; i += 1) {
      const a = from + (sweep * i) / steps;
      s.lineTo(cx + Math.cos(a) * t, cy + Math.sin(a) * t);
    }
  };
  const up = Math.atan2(n[1], n[0]);
  s.moveTo(top[0] + n[0], top[1] + n[1]);
  s.lineTo(nose + n[0], n[1]);
  arc(nose, 0, up, -2 * up, 12);
  s.lineTo(top[0] + n[0], -top[1] - n[1]);
  arc(top[0], -top[1], -up, -Math.PI, 10);
  s.lineTo(nose - t / Math.sin(lean), 0);
  s.lineTo(top[0] - n[0], top[1] - n[1]);
  arc(top[0], top[1], up + Math.PI, -Math.PI, 10);
  return s;
};

export interface SceneSwitches {
  group: THREE.Group;
  /** How far from the middle they stand (world). */
  place(x: number): void;
  /** Knock one back: -1 the left, 1 the right. */
  press(dir: -1 | 1): void;
  /**
   * @param lift  The pedestal's drop below its place (they ride the same lift).
   * @param glow  The rig's light, 0–1.
   * @param hover The switch under the pointer or the focus: -1, 1, or 0.
   */
  update(
    dt: number,
    lift: number,
    glow: number,
    tint: THREE.Color,
    hover: -1 | 0 | 1,
    look: { readonly x: number; readonly y: number },
    still: boolean,
  ): void;
  /** The switch under a canvas point (CSS px), or 0. */
  pick(x: number, y: number, width: number, height: number, camera: THREE.Camera): -1 | 0 | 1;
  dispose(): void;
}

export const buildSwitches = (segments: number, floorY: number): SceneSwitches => {
  const home = floorY + PLACE.air * PLACE.scale;
  const clip = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -floorY)];
  const lacquer = new THREE.MeshPhysicalMaterial({
    color: 0x15161a,
    metalness: 0.88,
    roughness: 0.3,
    clearcoat: 0.7,
    clearcoatRoughness: 0.14,
    side: THREE.DoubleSide,
    clippingPlanes: clip,
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xd8d6d2,
    metalness: 1,
    roughness: 0.16,
    clippingPlanes: clip,
  });
  const dark = new THREE.MeshPhysicalMaterial({
    color: 0x08080a,
    metalness: 0.6,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    clippingPlanes: clip,
  });
  const white = new THREE.MeshPhysicalMaterial({
    color: 0xf4f2ee,
    metalness: 0.15,
    roughness: 0.32,
    clearcoat: 1,
    emissive: 0xffffff,
    emissiveIntensity: 0.22,
    clippingPlanes: clip,
  });
  calm(lacquer, "kova-switch-lacquer");
  calm(chrome, "kova-switch-chrome");
  calm(dark, "kova-switch-dark");
  calm(white, "kova-switch-white");
  const body = turned(BODY, segments);
  const band = turned(BAND, segments);
  const rim = turned(RIM, segments);
  const ring = turned(RING, segments);
  const dish = turned(DISH, segments);
  const arrow = new THREE.ExtrudeGeometry(chevron(), {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 6,
  });

  const group = new THREE.Group();
  let across = 0.76;
  const items = ([-1, 1] as const).map((dir) => {
    const root = new THREE.Group();
    // The face moves inside its place: a press slides it along its own axis.
    const face = new THREE.Group();
    const light = new THREE.MeshBasicMaterial({ toneMapped: false, clippingPlanes: clip });
    const drum = new THREE.Mesh(body, lacquer);
    // Only the drum is mirrored in the floor: the bright parts made it noisy.
    drum.layers.enable(REFLECT_LAYER);
    const mark = new THREE.Mesh(arrow, white);
    mark.position.z = 0.05;
    mark.scale.set(0.86, 0.86, 1);
    if (dir < 0) mark.rotation.z = Math.PI;
    face.add(
      drum,
      new THREE.Mesh(band, chrome),
      new THREE.Mesh(rim, chrome),
      new THREE.Mesh(ring, light),
      new THREE.Mesh(dish, dark),
      mark,
    );
    root.add(face);
    root.scale.setScalar(PLACE.scale);
    group.add(root);
    return {
      dir,
      root,
      face,
      light,
      press: new Spring(0, PRESS),
      hover: new Spring(0, HOVER),
      flash: 0,
    };
  });

  const centre = new THREE.Vector3();
  const edge = new THREE.Vector3();
  const WHITE = new THREE.Color(1, 1, 1);

  return {
    group,
    place(x) {
      across = x;
    },
    press(dir) {
      const item = items[dir < 0 ? 0 : 1];
      item.press.velocity = 15;
      item.flash = 1;
    },
    update(dt, lift, glow, tint, hover, look, still) {
      group.visible = home + lift + PLACE.scale > floorY && glow > 0.004;
      for (const item of items) {
        item.hover.set(item.dir === hover ? 1 : 0);
        if (still) {
          item.press.snap(0);
          item.hover.snap(item.hover.target);
          item.flash = 0;
        } else {
          item.press.update(dt);
          item.hover.update(dt);
          item.flash *= Math.exp(-FLASH_FADE * dt);
        }
        const over = item.hover.value;
        item.root.position.set(item.dir * across, home + lift, PLACE.z);
        item.root.rotation.set(
          PLACE.pitch - look.y * (0.1 + 0.1 * over),
          -item.dir * PLACE.yaw * (1 - 0.35 * over) + look.x * (0.12 + 0.1 * over),
          0,
        );
        item.root.scale.setScalar(PLACE.scale * (1 + 0.07 * over));
        item.face.position.z = -DIP * item.press.value;
        // A push off centre tips it a little, toward the way it points.
        item.face.rotation.y = item.dir * 0.3 * item.press.value;
        item.light.color
          .copy(tint)
          .lerp(WHITE, 0.12 + 0.45 * Math.max(over, item.flash))
          .multiplyScalar((0.85 + 0.5 * over + 1.4 * item.flash) * glow);
      }
    },
    pick(x, y, width, height, camera) {
      for (const item of items) {
        centre.copy(item.root.position).project(camera);
        edge.copy(item.root.position);
        edge.y += PLACE.scale;
        edge.project(camera);
        const cx = (centre.x * 0.5 + 0.5) * width;
        const cy = (0.5 - centre.y * 0.5) * height;
        const r = Math.max(22, Math.abs(edge.y - centre.y) * 0.5 * height * HIT);
        if (Math.hypot(x - cx, y - cy) <= r) return item.dir;
      }
      return 0;
    },
    dispose() {
      [body, band, rim, ring, dish, arrow].forEach((g) => g.dispose());
      [lacquer, chrome, dark, white].forEach((m) => m.dispose());
      items.forEach((i) => i.light.dispose());
    },
  };
};
