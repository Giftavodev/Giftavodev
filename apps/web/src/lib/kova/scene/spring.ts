// 📖 Docs: obsidian/frontend/can-scene.md → "Motion"

/**
 * A scalar spring for per-frame scene motion (the objects move, the camera
 * doesn't). Time in seconds, integrated in fixed sub-steps, so it runs the
 * same at 30, 60 and 120 Hz. `stiffness` / `damping` follow react-spring's
 * tension / friction (mass 1), so the DOM and the scene can share a feel.
 */
export interface SpringConfig {
  stiffness: number;
  damping: number;
}

export const SPRINGS = {
  /** A carousel step: ~0.3 s with a short settle. */
  step: { stiffness: 210, damping: 24 },
  /** Neighbours leaving / returning, the pedestal sinking. */
  exit: { stiffness: 120, damping: 20 },
  /** The hero can growing and tilting into the room. */
  grow: { stiffness: 90, damping: 17 },
  /** The feature turn: heavy, ~0.9 s. */
  turn: { stiffness: 60, damping: 14 },
  /** Scroll-driven poses (zero, range): follows the scroll closely. */
  scroll: { stiffness: 140, damping: 24 },
  /** Light and colour fades. */
  fade: { stiffness: 70, damping: 16 },
  /** The camera's push into the room: soft, a hint of overshoot (ζ ≈ 0.77). */
  push: { stiffness: 42, damping: 10 },
  /** A focus rack (autofocus on the subject): deliberate, no overshoot, ~0.6 s. */
  rack: { stiffness: 64, damping: 16 },
  /** A light sweep crossing a can: critically damped, ~1.1 s, slowing as it leaves. */
  sweep: { stiffness: 26, damping: 10.2 },
} as const satisfies Record<string, SpringConfig>;

const SUB = 1 / 240;

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  config: SpringConfig;

  constructor(value: number, config: SpringConfig) {
    this.value = value;
    this.target = value;
    this.config = config;
  }

  set(target: number, config?: SpringConfig): void {
    this.target = target;
    if (config) this.config = config;
  }

  snap(value: number): void {
    this.value = value;
    this.target = value;
    this.velocity = 0;
  }

  update(dt: number): number {
    let left = Math.min(dt, 0.1);
    const { stiffness, damping } = this.config;
    while (left > 1e-6) {
      const h = Math.min(SUB, left);
      const force =
        -stiffness * (this.value - this.target) - damping * this.velocity;
      this.velocity += force * h;
      this.value += this.velocity * h;
      left -= h;
    }
    if (
      Math.abs(this.velocity) < 1e-4 &&
      Math.abs(this.value - this.target) < 1e-4
    ) {
      this.value = this.target;
      this.velocity = 0;
    }
    return this.value;
  }

  get resting(): boolean {
    return this.velocity === 0 && this.value === this.target;
  }
}
