// 📖 Docs: obsidian/frontend/can-scene.md → "The can and its label"

import * as THREE from "three";

import { FEATURES } from "@/data/kova";

/**
 * The label: one finished print per flavour (`public/assets/labels/<id>.webp`,
 * 2048 wide; `-1k` on phones), the unrolled body of the can. Type, fruit and
 * the back plate are all in the picture; it is typeset by
 * `blender/labels/build.mjs` (outside this repo), so nothing is composited
 * at load.
 *
 * Layout: u wraps the can (0.5 = front, facing the camera at rest; the seam
 * and the back plate at u = 0), the picture's top edge is the lid seam.
 * Positions below are millimetres on that print.
 */
export const PRINT = { width: 194.78, height: 154.61 } as const;
/** The first block's heading (its baseline), and the step to the next. */
const BLOCK = { first: 45.5, step: 19.4, above: 4.9, below: 13.6 } as const;
/** Where the flat colour is read off the print: clear of any art. */
const FIELD_AT = { x: PRINT.width / 2, y: 4 } as const;

/** The middle of each feature block's height, 0 = the can's foot, 1 = the lid seam. */
export const FEATURE_AT: readonly number[] = FEATURES.map(
  (_, k) => 1 - (BLOCK.first + k * BLOCK.step + (BLOCK.below - BLOCK.above) / 2) / PRINT.height,
);

export const labelUrl = (id: string, size: number): string =>
  `/assets/labels/${id}${size <= 1024 ? "-1k" : ""}.webp`;

/** Decode an image off the main thread where the browser allows it. */
export const loadImage = async (url: string): Promise<ImageBitmap | null> => {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
};

/** Average colour of a small patch of the print (linear). */
const samplePatch = (
  ctx: CanvasRenderingContext2D,
  image: ImageBitmap,
  at: { x: number; y: number },
): THREE.Color => {
  const size = 4;
  const x = Math.round((at.x / PRINT.width) * image.width) - size / 2;
  const y = Math.round((at.y / PRINT.height) * image.height) - size / 2;
  // One pixel of canvas: the browser averages the patch.
  ctx.drawImage(image, x, y, size, size, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
};

export interface Label {
  texture: THREE.Texture;
  /** The print's flat field colour (linear). */
  field: THREE.Color;
}

/** The print as a texture. Without a picture the can is a flat `fallback` colour. */
export const buildLabel = (
  image: ImageBitmap | null,
  fallback: string,
  maxAniso: number,
): Label => {
  const flat = new THREE.Color(fallback);
  if (!image) {
    const c = flat.clone().convertLinearToSRGB();
    const texture = new THREE.DataTexture(
      new Uint8Array([c.r * 255, c.g * 255, c.b * 255, 255]),
      1,
      1,
    );
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, field: flat };
  }
  const texture = new THREE.Texture(image);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = maxAniso;
  texture.needsUpdate = true;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return { texture, field: flat };
  return {
    texture,
    field: samplePatch(ctx, image, FIELD_AT),
  };
};
