import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SceneTier } from "@/lib/kova/device";
export interface IngredientPack {
  geometries: ReadonlyMap<string, THREE.BufferGeometry>;
  atlas: THREE.Texture;
}
// Two solids per design, on the original velocity-aware instancing paths.
export async function loadIngredients(
  tier: SceneTier,
): Promise<IngredientPack> {
  const n = tier === "desktop" ? 512 : 256;
  const canvas = document.createElement("canvas");
  canvas.width = n * 2;
  canvas.height = n;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, n, n);
  ["#a97030", "#ffe094", "#b87629", "#fff3ba", "#d7a159"].forEach((c, i) =>
    grad.addColorStop(i / 4, c),
  );
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2 * n, n);
  ctx.drawImage(canvas, 0, 0, n, n, n, 0, n, n);
  const size = n * 0.5;
  ctx.save();
  ctx.translate(size, size);
  ctx.scale(size, size);
  ctx.fillStyle = "#78411b";
  ctx.beginPath();
  ctx.arc(0, 0, 0.847, 0, 2 * Math.PI);
  ctx.fill();
  ctx.lineWidth = 0.023;
  ctx.strokeStyle = "#ffd988";
  ctx.beginPath();
  ctx.arc(0, 0, 0.78, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
  const image = new Image();
  image.src = "/Ornament.png";
  await image.decode().catch(() => null);
  if (image.naturalWidth)
    ctx.drawImage(image, 0.29 * n, 0.225 * n, n * 0.42, n * 0.54);
  const atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  const geometries = new Map<string, THREE.BufferGeometry>();
  const shape = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const a = (i * Math.PI) / 5,
      r = i % 2 ? 0.238 : 0.473;
    shape[i === 0 ? "moveTo" : "lineTo"](Math.sin(a) * r, Math.cos(a) * r);
  }
  const star = new THREE.ExtrudeGeometry(shape, {
    depth: 0.088,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.027,
    bevelSegments: 2,
  }).translate(0, 0, -0.044);
  const disc = new THREE.CylinderGeometry(0.483, 0.483, 0.107, 36)
    .rotateX(Math.PI / 2)
    .toNonIndexed();
  const rings = [-0.05, 0.05].map((z) =>
    new THREE.TorusGeometry(0.459, 0.035, 6, 36)
      .translate(0, 0, z)
      .toNonIndexed(),
  );
  const coin = mergeGeometries([disc, ...rings], false)!;
  [star, coin].forEach((geo, index) => {
    const p = geo.getAttribute("position"),
      uv = geo.getAttribute("uv");
    for (let i = 0; i < p.count; i++)
      uv.setXY(
        i,
        ((index === 0 ? 1 : 0) + 0.5 + p.getX(i) * (p.getZ(i) < 0 ? -1 : 1)) *
          0.5,
        0.5 + p.getY(i),
      );
    geo.clearGroups();
    for (let i = 0; i < 8; i++)
      geometries.set((index === 0 ? "star" : "coin") + i, geo.clone());
  });
  [star, coin, disc, ...rings].forEach((g) => g.dispose());
  return { geometries, atlas };
}
