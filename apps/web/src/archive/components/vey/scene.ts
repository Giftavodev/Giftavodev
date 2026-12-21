import * as THREE from "three";
import { pixelRatio } from "@/lib/scene/pixel-budget";
import { Spring, clamp } from "../../lib/motion";
import { PHOTOS, SHAPE_ASPECT, type Tile } from "./photos";

/**
 * Vey: a cloud of photographs the camera flies through. Units are "design px": the view is laid out as if it
 * were 900 px tall with a 670 px perspective, so the field of view is fixed (≈ 67.8°) and the scene
 * scales with the section. The cloud is a loop of depth PERIOD: tiles that pass the lens wrap round to the far end,
 * where the fog (the page colour) hides the jump.
 */
export const DESIGN_H = 900;
export const FOV = (2 * Math.atan(450 / 670) * 180) / Math.PI;
export const PERIOD = 8000;
export const FAR = -7800;
const FOG: [number, number] = [2400, 7300];
/** tiles fade out just before they reach the lens (z, design px) */
const NEAR_FADE: [number, number] = [-520, -190];
/** forward speeds, design px / s */
const SPEED = { base: 95, dive: 2600, tau: 0.42, surge: 1100, surgeTau: 0.55 };
/** pointer tilt of the whole cloud (degrees) and a small sideways drift */
const TILT = { y: 8, x: 6.4, shift: 46, stiffness: 26, damping: 9 };
/** loading flip-book, then the burst into the cloud (s) */
const INTRO = {
  minStack: 1.35,
  flip: 0.085,
  burst: 1.25,
  stagger: 0.6,
  stackZ: -1050,
  stackSize: 330,
};
/** a focused tile fills this share of the view height */
const FOCUS = { fill: 0.62, stiffness: 120, damping: 19, dim: 0.14 };

const ease = (t: number) => 1 - Math.pow(1 - clamp(t), 4);

interface TileView {
  spec: Tile;
  mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  aspect: number;
  /** 0 = in the cloud, 1 = brought forward */
  focus: Spring;
  hover: Spring;
  jitter: number;
  dim: Spring;
}

export interface VeyEvents {
  onProgress: (loaded: number, total: number) => void;
  onHover: (tile: number | null) => void;
  onFocusRect: (
    r: { x: number; y: number; w: number; h: number } | null,
  ) => void;
  onStats: (passed: number, speed: number) => void;
  onIntroDone: () => void;
}

export class VeyScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private group = new THREE.Group();
  private geo = new THREE.PlaneGeometry(1, 1);
  private tiles: TileView[] = [];
  private textures: THREE.Texture[] = [];
  private loaded = 0;
  private total = 0;
  private raf = 0;
  private last = 0;
  private visible = false;
  private disposed = false;
  private travel = 0;
  private nextScroll = 0;
  private offset = 0;
  setScroll(screens: number) {
    if (this.reduced) return;
    this.nextScroll = Math.min(3, Math.max(0, screens)) * 820;
    this.kick();
  }
  private speed = SPEED.base;
  private surgeV = 0;
  private dive = false;
  private tiltX = new Spring(0, TILT.stiffness, TILT.damping);
  private tiltY = new Spring(0, TILT.stiffness, TILT.damping);
  private ndc = new THREE.Vector2(9, 9);
  private ray = new THREE.Raycaster();
  private pointerDirty = false;
  private hovered: number | null = null;
  private focused: number | null = null;
  private w = 1;
  private h = 1;
  private xScale = 1;
  /** intro: 'wait' (stack, flipping) → 'burst' → 'fly' */
  private phase: "wait" | "burst" | "fly" = "wait";
  private phaseT = 0;
  private started = false;
  private statsT = 0;
  private tmpV = new THREE.Vector3();
  private tmpM = new THREE.Matrix4();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();

  constructor(
    readonly canvas: HTMLCanvasElement,
    tiles: Tile[],
    urls: string[],
    bg: string,
    private ev: VeyEvents,
    private reduced: boolean,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });
    this.renderer.setClearColor(bg, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.fog = new THREE.Fog(bg, FOG[0], FOG[1]);
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 4, 9000);
    this.scene.add(this.group);
    const grey = new THREE.Color("#d6d2ca");
    this.tiles = tiles.map((spec) => {
      const mat = new THREE.MeshBasicMaterial({
        color: grey,
        transparent: true,
        fog: true,
      });
      const mesh = new THREE.Mesh(this.geo, mat);
      this.group.add(mesh);
      return {
        spec,
        mesh,
        aspect: SHAPE_ASPECT[PHOTOS[spec.photo].shape],
        focus: new Spring(0, FOCUS.stiffness, FOCUS.damping),
        hover: new Spring(0, 260, 24),
        jitter: (Math.random() * 2 - 1) * 0.07,
        dim: new Spring(1, 90, 18),
      };
    });
    if (reduced) {
      this.phase = "fly";
      this.speed = 0;
    }
    // photos: one texture each, cloned per tile (clones share the GPU upload)
    this.total = urls.length;
    const loader = new THREE.TextureLoader();
    urls.forEach((url, p) => {
      loader.load(
        url,
        (tex) => {
          if (this.disposed) return tex.dispose();
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = Math.min(
            8,
            this.renderer.capabilities.getMaxAnisotropy(),
          );
          this.textures[p] = tex;
          const img = tex.image as HTMLImageElement;
          const ia = img.width / img.height;
          for (const t of this.tiles) {
            if (t.spec.photo !== p) continue;
            t.aspect = ia;
            const c = tex.clone();
            c.needsUpdate = true;
            t.mesh.material.map = c;
            t.mesh.material.color.set("#ffffff");
            t.mesh.material.needsUpdate = true;
          }
          this.loaded++;
          this.ev.onProgress(this.loaded, urls.length);
          this.kick();
        },
        undefined,
        () => {
          this.loaded++;
          this.ev.onProgress(this.loaded, urls.length);
        },
      );
    });
  }

  // ── inputs ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** pointer in -1..1 (x right, y down) */
  pointer(nx: number, ny: number) {
    if (!this.reduced) {
      this.tiltY.target = -nx * TILT.y;
      this.tiltX.target = -ny * TILT.x;
    }
    this.ndc.set(nx, -ny);
    this.pointerDirty = true;
    this.kick();
  }
  pointerLeave() {
    this.tiltX.target = 0;
    this.tiltY.target = 0;
    this.ndc.set(9, 9);
    this.pointerDirty = true;
    this.kick();
  }
  setDive(on: boolean) {
    if (this.reduced || this.focused !== null) return;
    this.dive = on;
    this.kick();
  }
  surge() {
    if (this.reduced || this.focused !== null) return;
    this.surgeV = Math.min(SPEED.surge * 1.6, this.surgeV + SPEED.surge);
    this.kick();
  }
  get hover() {
    return this.hovered;
  }
  /** the photo under a point (-1..1, y down) right now; taps have no hover before them */
  pickAt(nx: number, ny: number): number | null {
    if (this.phase !== "fly") return null;
    this.ray.setFromCamera(new THREE.Vector2(nx, -ny), this.camera);
    const hits = this.ray.intersectObjects(
      this.tiles
        .filter(
          (t) =>
            t.mesh.visible &&
            t.mesh.material.opacity > 0.35 &&
            t.mesh.position.z > -5000,
        )
        .map((t) => t.mesh),
      false,
    );
    return hits.length
      ? this.tiles.findIndex((t) => t.mesh === hits[0].object)
      : null;
  }
  get focus() {
    return this.focused;
  }
  setFocus(i: number | null) {
    if (this.phase !== "fly") return;
    this.focused = i;
    this.dive = false;
    this.tiles.forEach((t, k) => {
      t.focus.target = k === i ? 1 : 0;
      t.dim.target = i === null || k === i ? 1 : FOCUS.dim;
    });
    if (i === null) this.ev.onFocusRect(null);
    this.kick();
  }
  /** the intro waits for this (the section is on screen and the photos are in) */
  start() {
    if (this.started) return;
    this.started = true;
    if (this.phase === "wait") this.phaseT = 0;
    this.kick();
  }

  setVisible(v: boolean) {
    this.visible = v;
    if (v) this.kick();
    else {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  resize(w: number, h: number, dpr: number) {
    this.w = w;
    this.h = h;
    this.renderer.setDrawingBufferSize(w, h, pixelRatio(w, h, Math.min(dpr, 2), 4_200_000));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // narrow views pull the cloud in sideways so it still surrounds you
    this.xScale = clamp(w / h / 1.6, 0.42, 1);
    this.kick();
  }

  private kick() {
    if (!this.raf && this.visible && !this.disposed) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  // ── the frame ─────────────────────────────────────────────────────────────────────────────────────────────────
  private frame = (now: number) => {
    this.raf = 0;
    if (!this.visible || this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.last) / 1000));
    this.last = now;

    // intro clock
    this.phaseT += dt;
    if (
      this.phase === "wait" &&
      this.started &&
      this.loaded >= this.total &&
      this.phaseT > INTRO.minStack
    ) {
      this.phase = "burst";
      this.phaseT = 0;
    }
    if (this.phase === "burst" && this.phaseT > INTRO.burst + INTRO.stagger) {
      this.phase = "fly";
      this.ev.onIntroDone();
    }

    // speed: base drift, dive, surge; nothing while a photo is held up
    const target =
      this.reduced || this.focused !== null
        ? 0
        : this.dive
          ? SPEED.dive
          : SPEED.base;
    this.speed += (target - this.speed) * (1 - Math.exp(-dt / SPEED.tau));
    this.surgeV *= Math.exp(-dt / SPEED.surgeTau);
    const v = this.phase === "wait" ? 0 : this.speed + this.surgeV;
    this.travel += v * dt;
    if (this.focused === null)
      this.offset += (this.nextScroll - this.offset) * (1 - Math.exp(-dt * 6));
    // the lens widens a little with speed
    const rush = clamp((v - SPEED.base) / (SPEED.dive - SPEED.base));
    const fov = FOV + rush * 11;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.tiltX.step(dt);
    this.tiltY.step(dt);
    const d2r = Math.PI / 180;
    this.group.rotation.set(this.tiltX.x * d2r, this.tiltY.x * d2r, 0);
    this.group.position.x = (this.tiltY.x / TILT.y) * TILT.shift;
    this.group.updateMatrixWorld(true);

    const inv = this.tmpM.copy(this.group.matrixWorld).invert();
    const groupQ = this.tmpQ
      .setFromRotationMatrix(
        this.tmpM.clone().extractRotation(this.group.matrixWorld),
      )
      .invert();
    let passed = 0;
    let moving = this.phase !== "fly" || v > 0.5 || this.surgeV > 1;
    const flip = Math.floor(this.phaseT / INTRO.flip);
    const halfH = Math.tan((this.camera.fov * d2r) / 2);

    this.tiles.forEach((t, i) => {
      const s = t.spec;
      const loopPos = s.z - FAR + this.travel + this.offset;
      passed += Math.floor(loopPos / PERIOD);
      const z = FAR + (((loopPos % PERIOD) + PERIOD) % PERIOD);
      const big = s.size;
      const tw = t.aspect >= 1 ? big : big * t.aspect;
      const th = t.aspect >= 1 ? big / t.aspect : big;
      let x = s.x * this.xScale;
      let y = s.y;
      let pz = z;
      let sw = tw;
      let sh = th;
      let rz = 0;
      let alpha = 1;

      // intro: a stack in the middle that flips through the photos, then bursts out to the cloud
      if (this.phase !== "fly") {
        const top = (flip + i) % this.tiles.length === 0;
        const stackA = t.aspect;
        const stW = stackA >= 1 ? INTRO.stackSize : INTRO.stackSize * stackA;
        const stH = stackA >= 1 ? INTRO.stackSize / stackA : INTRO.stackSize;
        const sx = 0;
        const sy = 0;
        const sz =
          INTRO.stackZ -
          (this.phase === "wait" ? (top ? 0 : 6 + (i % 7)) : i * 0.4);
        if (this.phase === "wait") {
          x = sx;
          y = sy;
          pz = sz;
          sw = stW;
          sh = stH;
          rz = t.jitter;
          alpha = top ? 1 : i % 9 === 0 ? 1 : 0;
        } else {
          const p = ease(
            (this.phaseT - (i / this.tiles.length) * INTRO.stagger) /
              INTRO.burst,
          );
          const arc = Math.sin(p * Math.PI) * 180;
          x = sx + (x - sx) * p;
          y = sy + (y - sy) * p - arc * Math.sign(s.y || 1) * 0.3;
          pz = sz + (z - sz) * p;
          sw = stW + (tw - stW) * p;
          sh = stH + (th - stH) * p;
          rz = t.jitter * (1 - p);
          alpha = 1;
        }
      }

      // fade in from the fog (handled by the fog), out before the lens
      alpha *= 1 - clamp((pz - NEAR_FADE[0]) / (NEAR_FADE[1] - NEAR_FADE[0]));

      // focus: lift the tile to the middle of the view, facing the lens, filling FOCUS.fill of the height
      moving =
        t.focus.step(dt) !== t.focus.target || Math.abs(t.focus.v) > 1e-3
          ? true
          : moving;
      if (
        Math.abs(t.focus.x - t.focus.target) < 1e-4 &&
        Math.abs(t.focus.v) < 1e-3
      )
        t.focus.x = t.focus.target;
      t.dim.step(dt);
      if (Math.abs(t.dim.x - t.dim.target) > 1e-3) moving = true;
      t.hover.target = this.hovered === i && this.focused === null ? 1 : 0;
      t.hover.step(dt);
      if (Math.abs(t.hover.x - t.hover.target) > 1e-3) moving = true;

      const m = t.mesh;
      const hs = 1 + t.hover.x * 0.06;
      if (t.focus.x > 1e-4) {
        const f = ease(t.focus.x);
        const fillH = 2 * halfH * FOCUS.fill;
        const dist = Math.max(th, tw / this.camera.aspect) / fillH;
        // a world point straight ahead, brought into the (tilted) group's space
        this.tmpV.set(0, 0, -dist).applyMatrix4(inv);
        m.position.set(
          x + (this.tmpV.x - x) * f,
          y + (this.tmpV.y - y) * f,
          pz + (this.tmpV.z - pz) * f,
        );
        m.quaternion.setFromEuler(this.tmpE.set(0, 0, rz)).slerp(groupQ, f);
        alpha = alpha + (1 - alpha) * f;
      } else {
        m.position.set(x, y, pz);
        m.rotation.set(0, 0, rz);
      }
      m.scale.set(sw * hs, sh * hs, 1);
      m.material.opacity = alpha * t.dim.x;
      m.visible = m.material.opacity > 0.004;
      m.renderOrder = t.focus.x > 0.01 ? 2 : 0;
    });

    // hover picking (only when the pointer moved or the cloud moved under it)
    if (
      (this.pointerDirty || moving) &&
      this.phase === "fly" &&
      this.ndc.x < 2
    ) {
      this.pointerDirty = false;
      this.ray.setFromCamera(this.ndc, this.camera);
      const hits = this.ray.intersectObjects(
        this.tiles
          .filter(
            (t) =>
              t.mesh.visible &&
              t.mesh.material.opacity > 0.35 &&
              t.mesh.position.z > -5000,
          )
          .map((t) => t.mesh),
        false,
      );
      const hit = hits.length
        ? this.tiles.findIndex((t) => t.mesh === hits[0].object)
        : -1;
      const next = hit >= 0 ? hit : null;
      if (next !== this.hovered) {
        this.hovered = next;
        this.ev.onHover(next);
        moving = true;
      }
    } else if (this.ndc.x >= 2 && this.hovered !== null) {
      this.hovered = null;
      this.ev.onHover(null);
    }

    // the focused photo's screen box (for its caption)
    if (this.focused !== null) {
      const t = this.tiles[this.focused];
      const box = new THREE.Box3().setFromObject(t.mesh);
      const a = box.min.clone().project(this.camera);
      const b = box.max.clone().project(this.camera);
      const x0 = ((Math.min(a.x, b.x) + 1) / 2) * this.w;
      const x1 = ((Math.max(a.x, b.x) + 1) / 2) * this.w;
      const y0 = ((1 - Math.max(a.y, b.y)) / 2) * this.h;
      const y1 = ((1 - Math.min(a.y, b.y)) / 2) * this.h;
      this.ev.onFocusRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }

    this.statsT += dt;
    if (this.statsT > 0.12) {
      this.statsT = 0;
      this.ev.onStats(Math.max(0, passed), v / SPEED.base);
    }

    this.renderer.render(this.scene, this.camera);
    const springs =
      Math.abs(this.tiltX.v) +
        Math.abs(this.tiltY.v) +
        Math.abs(this.tiltX.target - this.tiltX.x) +
        Math.abs(this.tiltY.target - this.tiltY.x) >
      1e-3;
    if (moving || springs || this.phase !== "fly")
      this.raf = requestAnimationFrame(this.frame);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const t of this.tiles) {
      t.mesh.material.map?.dispose();
      t.mesh.material.dispose();
    }
    for (const tex of this.textures) tex?.dispose();
    this.geo.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
